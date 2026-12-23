import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { readLegacyHeader, readLegacyReplay } from './legacy.js';
import { analyzeHbr2Replay, codedError, gameClockSecondsFromTicks, normalizeMatch } from '../shared/hbr2-analysis.js';
import { applyTeamIdentity } from '../shared/team-identity.js';
export { readTeamIdentity } from '../shared/team-identity.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
export const engineEntry = path.join(root, 'vendor', 'haxball-replay-analyzer', 'packages', 'replay-core', 'src', 'index.js');

let enginePromise;
async function getEngine() {
  if (!existsSync(engineEntry)) {
    const error = new Error('El motor todavía no está instalado. En Terminal ejecuta: npm run setup:engine');
    error.status = 503;
    throw error;
  }
  enginePromise ||= import(pathToFileURL(engineEntry).href);
  return enginePromise;
}

function legacyTimeLabel(ticks) {
  // HaxBall muestra segundos completos: se trunca, no se redondea.
  const totalSeconds = Math.max(0, Math.floor((Number(ticks) || 0) / 60));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

// El lector nativo reconstruye posiciones, física, marcador y autores a partir
// de la simulación del replay. No inventamos tiros, pases o posesión que el
// formato no contiene; los goles y autogoles sí tienen autor y equipo exactos.
async function buildLegacyPayload({ filename, size, parsed, teamIdentity, simulateMs, leagueMode = '', pubMode = '' }) {
  const totalFrames = Math.max(0, Number(parsed.totalFrames) || 0);
  const initial = Array.isArray(parsed.initialScore) ? parsed.initialScore : [0, 0];
  const startScore = [Number(initial[0]) || 0, Number(initial[1]) || 0];
  let red = 0;
  let blue = 0;
  const matchGoals = (parsed.goals || []).map(goal => {
    if (goal.team === 'Red') red += 1;
    else blue += 1;
    const ownGoal = Boolean(goal.ownGoal);
    const rawScorer = typeof goal.scorer === 'string' ? goal.scorer.trim() : '';
    return {
      for: goal.team === 'Red' ? 'Red' : 'Blue',
      currentScore: [red, blue],
      scorer: rawScorer ? `${rawScorer}${ownGoal ? ' (own goal)' : ''}` : '',
      ownGoal,
      assist: null
    };
  });
  const redTeam = [];
  const blueTeam = [];
  for (const player of parsed.players || []) {
    if (!player?.name || !player.name.trim()) continue;
    if (player.team === 'Red') redTeam.push(player.name);
    else if (player.team === 'Blue') blueTeam.push(player.name);
  }
  const goalTimes = (parsed.goals || []).map((goal, index) => {
    const hasGameTicks = Number.isFinite(Number(goal.gameTicks));
    const gameTicks = hasGameTicks ? Number(goal.gameTicks) : Number(goal.frame);
    const gameClockSec = hasGameTicks ? gameClockSecondsFromTicks(gameTicks) : null;
    return {
      match: 0,
      goal: index,
      replayTick: goal.frame,
      gameTicks,
      ...(gameClockSec !== null ? { gameClockSec } : {}),
      time: legacyTimeLabel(gameTicks)
    };
  });
  const match = {
    redTeam,
    blueTeam,
    scoreAtStart: startScore,
    scoreRed: red,
    scoreBlue: blue,
    gameTicks: totalFrames,
    goals: matchGoals,
    // El autor de cada gol ya viene resuelto por el lector nativo; estas
    // entradas permiten que normalizeMatch aplique la misma atribución,
    // autogoles y separación por equipo instantáneo que en .hbr2.
    player: (parsed.players || [])
      .filter(player => player?.name)
      .map(player => ({ nick: player.name, goals: 0, assists: 0, kicks: 0 })),
    shots: [],
    passes: [],
    playerTime: []
  };
  const analysis = {
    header: { totalFrames },
    goalTimes,
    positions: [],
    playerEntries: [],
    playerList: [],
    statsVersion: 0,
    simulateMs
  };
  let report = normalizeMatch(match, 0, analysis, filename, { viewerNames: parsed.names || {} });
  report = applyTeamIdentity(report, teamIdentity);
  report.legacyFormat = true;
  report.legacyInfo = {
    format: 'HBR',
    version: parsed.version,
    roomName: parsed.roomName || '',
    initialScore: startScore,
    totalFrames,
    matchStarts: Array.isArray(parsed.matchStarts) ? parsed.matchStarts : []
  };
  report.mvp = null;
  // normalizeMatch ya construyó las filas individuales con goles, asistencias
  // y autogoles del lector nativo; no las descartamos al adaptar el informe.
  report.teamStats = [];
  report.goalkeepers = { red: { '1T': null, '2T': null }, blue: { '1T': null, '2T': null } };
  report.replayFrames = [];
  report.playerNames = [];
  report.match.duration = totalFrames / 60;
  report.match.frames = totalFrames;
  const isLeague = leagueMode === true || leagueMode === 1 || leagueMode === '1'
    || leagueMode === 'true' || leagueMode === 'liga' || leagueMode === 'league';
  const isPub = pubMode === true || pubMode === 1 || pubMode === '1'
    || pubMode === 'true' || pubMode === 'pub';
  report.match.mode = isPub ? 'pub' : (isLeague ? 'league' : 'normal');
  report.engine = 'HaxBall Flash Replay (.hbr) / hbr-reader';
  report.engineMeta = {
    statsVersion: 0,
    simulateMs: Math.round(simulateMs || 0),
    sampledEveryTicks: Math.max(1, Number(parsed.every) || 2)
  };
  const lastReport = report;
  // El lector nativo exporta el mismo `match_timer` que usa HaxBall para el
  // reloj. Lo traducimos al campo que consume el visor, sin tocar el tick real.
  const viewerFrames = (Array.isArray(parsed.frames) ? parsed.frames : []).map(frame => {
    const ticks = Number(frame?.gameClockTicks);
    if (!Number.isFinite(ticks)) return frame;
    const { gameClockTicks, ...viewerFrame } = frame;
    const gameClockSec = gameClockSecondsFromTicks(ticks);
    return gameClockSec !== null ? { ...viewerFrame, gameClockSec } : viewerFrame;
  });
  const viewer = {
    every: Math.max(1, Number(parsed.every) || 2),
    stadiums: Array.isArray(parsed.stadiums) ? parsed.stadiums : [],
    frames: viewerFrames,
    names: parsed.names || {},
    chat: Array.isArray(parsed.chat) ? parsed.chat : [],
    roomEvents: Array.isArray(parsed.roomEvents) ? parsed.roomEvents : [],
    sounds: (parsed.goals || []).map(goal => ({
      tick: goal.frame,
      type: 'goal',
      team: goal.team === 'Red' ? 'Red' : 'Blue'
    }))
  };
  const engineName = report.engine;
  const engineVersion = String(parsed.version || '');
  const fileInfo = { name: filename, bytes: size, format: 'HBR' };
  const analysisSummary = {
    statsVersion: 0,
    ticks: totalFrames,
    simulateMs: Math.round(simulateMs || 0),
    eventCount: (parsed.goals || []).length
  };
  return {
    ok: true,
    viewer,
    engine: engineName,
    engineVersion,
    file: fileInfo,
    report: lastReport,
    matches: [lastReport],
    totalMatches: 1,
    analysis: analysisSummary
  };
}

export async function analyzeReplayUpload({
  buffer,
  filename,
  size,
  teamIdentity,
  leagueMode: leagueModeInput = '',
  pubMode: pubModeInput = '',
  lagTest: lagTestInput = ''
}) {
  const bytes = new Uint8Array(buffer);
  const hbr2Header = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'HBR2';
  const legacyHeader = readLegacyHeader(bytes);
  if (!hbr2Header && !legacyHeader) {
    throw codedError('invalid_header', 'La cabecera no corresponde a una repetición HBR2 o HBR válida.', 400);
  }
  if (legacyHeader) {
    const started = Date.now();
    const parsed = await readLegacyReplay(bytes);
    return buildLegacyPayload({
      filename,
      size,
      parsed,
      teamIdentity,
      simulateMs: Date.now() - started,
      leagueMode: leagueModeInput,
      pubMode: pubModeInput
    });
  }

  const { analyzeReplay } = await getEngine();
  return analyzeHbr2Replay({
    bytes,
    analyzeReplay,
    filename,
    size,
    teamIdentity,
    leagueMode: leagueModeInput,
    pubMode: pubModeInput,
    lagTest: lagTestInput
  });
}
