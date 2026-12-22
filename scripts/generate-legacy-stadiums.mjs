// Genera server/legacy/hbr/default_stadiums.h a partir de la fábrica de
// estadios del motor HaxBall Replay Analyzer que ya viaja en vendor/.
// Los replays .hbr antiguos solo guardan el id del estadio (0..9): esta tabla
// reconstruye su geometría y física real para que el simulador pueda leerlos.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const enginePath = path.join(root, 'vendor', 'haxball-replay-analyzer', 'packages', 'replay-core', 'src', 'haxball.js');
const target = path.join(root, 'server', 'legacy', 'hbr', 'default_stadiums.h');

const BITS = {
  ball: 1, red: 2, blue: 4, redKO: 8, blueKO: 16,
  wall: 32, kick: 64, score: 128, all: 63
};
const BALL_DEFAULT = { radius: 10, bCoef: 0.5, invMass: 1, damping: 0.99, color: 0xffffff, cMask: 63, cGroup: 193 };
const PLAYER_PHYSICS = {
  bCoef: 0.5, invMass: 0.5, damping: 0.96, acceleration: 0.1,
  kickingAcceleration: 0.07, kickingDamping: 0.96, kickStrength: 5
};

const num = value => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'NAN';
  return Number(n.toPrecision(17)).toString();
};
const cString = value => `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ')}"`;
const color = (value, fallback) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value >>> 0;
  if (typeof value === 'string') {
    const raw = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{6}$/i.test(raw)) return parseInt(raw, 16) >>> 0;
  }
  return fallback;
};
const mask = (list, fallback) => {
  if (!Array.isArray(list)) return fallback;
  if (!list.length) return 0;
  let out = 0;
  for (const item of list) {
    const key = String(item);
    if (!(key in BITS)) throw new Error(`Máscara desconocida: ${key}`);
    out |= BITS[key];
  }
  return out >>> 0;
};
const bit = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const bgType = bg => bg?.type === 'grass' ? 1 : bg?.type === 'hockey' ? 2 : 0;
const team = value => String(value).toLowerCase() === 'red' ? 1 : 2;

const emitVertex = v => `{ ${num(v.x)}, ${num(v.y)}, ${num(v.bCoef ?? 1)}, ${mask(v.cMask, 0)}u, ${mask(v.cGroup, 32)}u }`;
const emitSegment = s => {
  const curved = Number.isFinite(Number(s.curveF));
  const curve = curved ? num(Number(s.curveF)) : 'NAN';
  const vis = s.vis === false ? 'false' : 'true';
  return `{ ${Number(s.v0)}, ${Number(s.v1)}, ${num(s.bCoef ?? 1)}, ${mask(s.cMask, 0)}u, ${mask(s.cGroup, 32)}u, ${curve}, ${vis}, ${color(s.color, 0xffffff)}u }`;
};
const emitPlane = p => `{ { ${num(p.normal?.[0])}, ${num(p.normal?.[1])} }, ${num(p.dist)}, ${num(p.bCoef ?? 1)}, ${mask(p.cMask, 63)}u, ${mask(p.cGroup, 32)}u }`;
const emitGoal = g => `{ { ${num(g.p0?.[0])}, ${num(g.p0?.[1])} }, { ${num(g.p1?.[0])}, ${num(g.p1?.[1])} }, ${team(g.team)} }`;
const emitSpawnDisc = d => `{ { ${num(d.pos?.[0])}, ${num(d.pos?.[1])} }, { 0, 0 }, ${num(d.radius ?? 8)}, ${num(d.bCoef ?? 0.5)}, ${num(d.invMass ?? 1)}, ${num(d.damping ?? 0.99)}, ${color(d.color, 0xffffff)}u, ${mask(d.cMask, 63)}u, ${mask(d.cGroup, 63)}u }`;

const source = await import(pathToFileURL(enginePath).href);
if (!source?.h?.Kh) throw new Error('No se encontró la fábrica de estadios en el motor vendorizado.');
const originalLog = console.log;
console.log = () => {};
let stadiums;
try {
  stadiums = source.h.Kh().map(stadium => stadium.Hr());
} finally {
  console.log = originalLog;
}
if (!Array.isArray(stadiums) || stadiums.length < 10) {
  throw new Error(`La fábrica devolvió ${stadiums?.length ?? 0} estadios; se esperaban al menos 10.`);
}

const rows = [];
stadiums.slice(0, 10).forEach((stadium, index) => {
  const bg = stadium.bg || {};
  const ball = stadium.discs?.[0] || {};
  const ballPhysics = {
    radius: ball.radius ?? BALL_DEFAULT.radius,
    bCoef: ball.bCoef ?? BALL_DEFAULT.bCoef,
    invMass: ball.invMass ?? BALL_DEFAULT.invMass,
    damping: ball.damping ?? BALL_DEFAULT.damping,
    color: color(ball.color, BALL_DEFAULT.color),
    cMask: mask(ball.cMask, BALL_DEFAULT.cMask),
    cGroup: mask(ball.cGroup, BALL_DEFAULT.cGroup)
  };
  const posts = (stadium.discs || []).slice(1);
  rows.push(`static const struct hbr_stadium hbr_default_stadium_${index} = {
  .name = ${cString(stadium.name)},
  .bg_type = ${bgType(bg)},
  .bg_width = ${num(bg.width ?? stadium.width)},
  .bg_height = ${num(bg.height ?? stadium.height)},
  .bg_kickoff_radius = ${num(bg.kickOffRadius ?? 0)},
  .bg_corner_radius = ${num(bg.cornerRadius ?? 0)},
  .bg_goal_line = ${num(bg.goalLine ?? 0)},
  .bg_color = ${color(bg.color, bg.type === 'hockey' ? 0x000000 : 0x718c5a)}u,
  .camera_width = ${num(stadium.width)},
  .camera_height = ${num(stadium.height)},
  .spawn_distance = ${num(stadium.spawnDistance ?? 0)},
  .vertexes = {
    ${(stadium.vertexes || []).map(emitVertex).join(',\n    ')}
  },
  .n_vertexes = ${(stadium.vertexes || []).length},
  .segments = {
    ${(stadium.segments || []).map(emitSegment).join(',\n    ')}
  },
  .n_segments = ${(stadium.segments || []).length},
  .planes = {
    ${(stadium.planes || []).map(emitPlane).join(',\n    ')}
  },
  .n_planes = ${(stadium.planes || []).length},
  .goals = {
    ${(stadium.goals || []).map(emitGoal).join(',\n    ')}
  },
  .n_goals = ${(stadium.goals || []).length},
  .discs = {
    ${posts.map(emitSpawnDisc).join(',\n    ')}
  },
  .n_discs = ${posts.length},
  .player_physics = {
    ${num(PLAYER_PHYSICS.bCoef)}, ${num(PLAYER_PHYSICS.invMass)}, ${num(PLAYER_PHYSICS.damping)},
    ${num(PLAYER_PHYSICS.acceleration)}, ${num(PLAYER_PHYSICS.kickingAcceleration)},
    ${num(PLAYER_PHYSICS.kickingDamping)}, ${num(PLAYER_PHYSICS.kickStrength)}
  },
  .ball_physics = { { 0, 0 }, { 0, 0 }, ${num(ballPhysics.radius)}, ${num(ballPhysics.bCoef)},
    ${num(ballPhysics.invMass)}, ${num(ballPhysics.damping)}, ${ballPhysics.color}u,
    ${ballPhysics.cMask}u, ${ballPhysics.cGroup}u },
  .default_id = ${index}
};`);
});

const header = `// Archivo generado por scripts/generate-legacy-stadiums.mjs. No editar a mano.
// Geometría y física de los 10 estadios integrados de HaxBall Flash, tomadas
// del motor vendorizado para poder simular replays .hbr que solo guardan su id.
#pragma once

#include "internal.h"

${rows.join('\n\n')}

static const struct hbr_stadium *const hbr_default_stadiums[] = {
  ${stadiums.slice(0, 10).map((_, index) => `&hbr_default_stadium_${index}`).join(',\n  ')}
};

static inline int hbr_load_default_stadium(int id, struct hbr_stadium *st)
{
  if (id < 0 || id >= (int)(sizeof(hbr_default_stadiums) / sizeof(hbr_default_stadiums[0])))
    return -1;
  *st = *hbr_default_stadiums[id];
  st->default_id = id;
  return 0;
}
`;

writeFileSync(target, header, 'utf8');
console.log(`Generados ${Math.min(stadiums.length, 10)} estadios integrados en ${path.relative(root, target)}.`);
