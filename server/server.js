import fsSync from "node:fs";
import { restoreFromSupabase, syncFileToSupabase, deleteFileFromSupabase } from "./supabaseSync.js";
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { createRecorder } from './recorder.js';
import { setupAuth } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
const engineEntry = path.join(root, 'vendor', 'haxball-replay-analyzer', 'packages', 'replay-core', 'src', 'index.js');
const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_FILE = 20 * 1024 * 1024;
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
// Detrás de un proxy HTTPS (Render, Railway, Nginx...) la IP real y el protocolo llegan en X-Forwarded-*.
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
      // En local se sirve por HTTP; en producción el proxy ya ofrece HTTPS.
      'upgrade-insecure-requests': isProduction ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '16kb' }));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(publicDir, { extensions: ['html'] }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE, files: 1 },
  fileFilter(_req, file, cb) {
    if (!/\.hbr2$/i.test(file.originalname)) return cb(new Error('Este motor procesa archivos .hbr2. Los .hbr antiguos de Flash no son compatibles.'));
    cb(null, true);
  }
});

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

function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
}
const MAX_TEAM_NAME = 28;
const MAX_LOGO_BYTES = 160 * 1024;
const MAX_LOGO_CHARS = Math.ceil(MAX_LOGO_BYTES * 4 / 3) + 80;
const DEFAULT_TEAM_NAMES = { red: 'EQUIPO ROJO', blue: 'EQUIPO AZUL' };

function cleanTeamName(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(normalized).slice(0, MAX_TEAM_NAME).join('').trim();
}

function cleanTeamLogo(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const compact = value.trim();
  if (!compact) return '';
  if (compact.length > MAX_LOGO_CHARS) return null;
  const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(compact);
  if (!match) return null;
  let bytes;
  try { bytes = Buffer.from(match[2], 'base64'); } catch { return null; }
  if (!bytes.length || bytes.length > MAX_LOGO_BYTES) return null;
  const isPng = bytes.length > 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes.length > 3
    && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes.length > 12
    && bytes.subarray(0, 4).toString('ascii') === 'RIFF'
    && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  const type = isPng ? 'png' : isJpeg ? 'jpeg' : isWebp ? 'webp' : '';
  if (!type) return null;
  return `data:image/${type};base64,${bytes.toString('base64')}`;
}

function readTeamIdentity(body = {}) {
  const redName = cleanTeamName(body.redName);
  const blueName = cleanTeamName(body.blueName);
  const redLogo = cleanTeamLogo(body.redLogo);
  const blueLogo = cleanTeamLogo(body.blueLogo);
  return {
    redName,
    blueName,
    redLogo,
    blueLogo,
    customRedName: Boolean(redName),
    customBlueName: Boolean(blueName),
    invalidLogo: redLogo === null || blueLogo === null
  };
}

function applyTeamIdentity(report, identity) {
  if (!report?.match) return report;
  report.match.redName = identity.redName || DEFAULT_TEAM_NAMES.red;
  report.match.blueName = identity.blueName || DEFAULT_TEAM_NAMES.blue;
  report.match.customRedName = identity.customRedName;
  report.match.customBlueName = identity.customBlueName;
  report.match.redLogo = identity.redLogo || '';
  report.match.blueLogo = identity.blueLogo || '';
  return report;
}
function percent(a, b) { const total = Number(a || 0) + Number(b || 0); return total ? Math.round(Number(a || 0) / total * 100) : 0; }
function shotConversion(goals, shots) {
  const total = Number(shots || 0);
  return total > 0 ? Math.round(Math.max(0, Number(goals || 0)) / total * 100) : 0;
}
function countByNick(list, nick) {
  if (!Array.isArray(list)) return 0;
  let total = 0;
  for (const item of list) {
    const who = item && typeof item === 'object' ? item.player : item;
    if (who === nick) total += 1;
  }
  return total;
}
const OWN_GOAL_SUFFIX = ' (own goal)';
function analyzeMvpScore(player) {
  // Índice VIVET propio: pondera goles, asistencias, tiro, pases y participación.
  const contribution = player.goals * 2.8 + player.assists * 1.8 + player.shots * 0.5 + player.passes * 0.1 + player.kicks * 0.012 - player.ownGoals * 1.5;
  return { raw: contribution, rating: Math.min(10, Math.round((6 + contribution * 0.3) * 10) / 10) };
}
function teamDisplayName(team) {
  return team === 'Red' ? 'Rojo' : team === 'Blue' ? 'Azul' : 'Equipo';
}
function normalizeMatch(match, index, analysis, filename) {
  const redNames = new Set(match.redTeam || []);
  const blueNames = new Set(match.blueTeam || []);
  const shots = Array.isArray(match.shots) ? match.shots : [];
  const passes = Array.isArray(match.passes) ? match.passes : [];
  const timeByNick = new Map();
  for (const item of match.playerTime || []) {
    if (!item?.nick) continue;
    timeByNick.set(item.nick, (timeByNick.get(item.nick) || 0) + Math.max(0, Number(item.ticks || 0)));
  }
  const ownByNick = new Map();
  for (const goal of match.goals || []) {
    const Scorer = typeof goal?.scorer === 'string' ? goal.scorer : '';
    if (Scorer.endsWith(OWN_GOAL_SUFFIX)) {
      const who = Scorer.slice(0, -OWN_GOAL_SUFFIX.length);
      ownByNick.set(who, (ownByNick.get(who) || 0) + 1);
    }
  }
  let players = (match.player || []).map(p => {
    const rawNick = typeof p.nick === 'string' ? p.nick : '';
    const nick = safeText(rawNick, 'Jugador');
    const team = redNames.has(rawNick) ? 'Red' : blueNames.has(rawNick) ? 'Blue' : 'Unknown';
    const player = {
      nick,
      team,
      goals: Math.max(0, Number(p.goals || 0)),
      assists: Math.max(0, Number(p.assists || 0)),
      ownGoals: ownByNick.get(rawNick) || 0,
      shots: countByNick(shots, rawNick),
      passes: countByNick(passes, rawNick),
      kicks: Math.max(0, Number(p.kicks || 0)),
      minutes: Math.round((timeByNick.get(rawNick) || 0) / 36) / 100
    };
    const score = analyzeMvpScore(player);
    return { ...player, rating: score.rating, indexScore: score.raw };
  });
  // Los espectadores o jugadores sin equipo no ensucian el informe.
  const withTeam = players.filter(p => p.team !== 'Unknown');
  const active = withTeam.length ? withTeam : players;
  players = active.filter(p => p.minutes > 0 || p.goals + p.assists + p.shots + p.passes + p.kicks > 0);
  const ranked = [...players].sort((a, b) => b.indexScore - a.indexScore);
  const mvp = ranked[0] && (ranked[0].goals + ranked[0].assists + ranked[0].shots + ranked[0].kicks > 0)
    ? { ...ranked[0], name: ranked[0].nick, method: 'Índice VIVET: goles, asistencias, tiros, pases y participación en el juego' }
    : null;
  const redPoss = Number(match.possRed || 0), bluePoss = Number(match.possBlue || 0);
  const startScore = [Number(match.scoreAtStart?.[0] || 0), Number(match.scoreAtStart?.[1] || 0)];
  const replayRedScore = Number(match.scoreRed || 0), replayBlueScore = Number(match.scoreBlue || 0);
  const redScore = startScore[0] + replayRedScore;
  const blueScore = startScore[1] + replayBlueScore;
  const seconds = Math.max(0, Number(match.gameTicks || 0) / 60);
  const goals = (match.goals || []).map((g, i) => {
    const stamp = (analysis.goalTimes || []).find(t => t.match === index && t.goal === i);
    const rawScorer = typeof g.scorer === 'string' ? g.scorer : '';
    const ownGoal = rawScorer.endsWith(OWN_GOAL_SUFFIX);
    const scorer = safeText(ownGoal ? rawScorer.slice(0, -OWN_GOAL_SUFFIX.length) : rawScorer, 'Autor no identificado');
    const assistRaw = g.assist ? (typeof g.assist === 'string' ? g.assist : g.assist.player) : '';
    const assist = safeText(assistRaw, '') || null;
    const score = {
      red: startScore[0] + Number(g.currentScore?.[0] || 0),
      blue: startScore[1] + Number(g.currentScore?.[1] || 0)
    };
    return {
      time: stamp?.time || '--:--',
      type: 'GOL',
      player: scorer,
      assist,
      ownGoal,
      team: g.for || null,
      score,
      description: `${scorer}${ownGoal ? ' (en propia puerta)' : ''}${assist ? ' · asist. ' + assist : ''} · ${teamDisplayName(g.for)} · ${score.red}–${score.blue}`
    };
  });
  const teamStats = [
    { key: 'goals', label: 'Goles', red: redScore, blue: blueScore },
    { key: 'shots', label: 'Tiros al arco', red: Number(match.shotsRed || 0), blue: Number(match.shotsBlue || 0) },
    { key: 'passes', label: 'Pases', red: Number(match.passesRed || 0), blue: Number(match.passesBlue || 0) },
    { key: 'kicks', label: 'Toques', red: Number(match.kicksRed || 0), blue: Number(match.kicksBlue || 0) },
    { key: 'possession', label: 'Posesión', red: percent(redPoss, bluePoss), blue: percent(bluePoss, redPoss), suffix: '%' },
    { key: 'territory', label: 'Territorio ofensivo', red: percent(match.thirds?.[2], match.thirds?.[0]), blue: percent(match.thirds?.[0], match.thirds?.[2]), suffix: '%' },
    { key: 'conversion', label: 'Conversión de tiros', red: shotConversion(replayRedScore, match.shotsRed), blue: shotConversion(replayBlueScore, match.shotsBlue), suffix: '%' }
  ];
  const entryById = new Map((analysis.playerEntries || []).map(p => [p.id, p.name]));
  const teamByName = new Map();
  for (const n of redNames) teamByName.set(n, 'Red');
  for (const n of blueNames) teamByName.set(n, 'Blue');
  const frames = (analysis.positions || []).map(frame => ({
    tick: frame.tick,
    ball: Array.isArray(frame.ball) ? frame.ball : null,
    players: (frame.players || []).map(([id, x, y]) => {
      const name = entryById.get(id) || `Jugador ${id}`;
      return { name, x, y, team: teamByName.get(name) || 'Unknown' };
    })
  }));
  return {
    reportVersion: 2,
    match: {
      redName: 'EQUIPO ROJO', blueName: 'EQUIPO AZUL', redScore, blueScore,
      replayRedScore, replayBlueScore, startScore,
      duration: seconds, filename, part: index + 1,
      frames: analysis.header?.totalFrames || 0
    },
    mvp,
    players,
    teamStats,
    events: goals,
    replayFrames: frames,
    playerNames: analysis.playerList || [],
    engine: 'HaxBall Replay Analyzer / @hbra/replay-core',
    engineMeta: { statsVersion: analysis.statsVersion, simulateMs: Math.round(analysis.simulateMs || 0), sampledEveryTicks: 60 }
  };
}

const dataDir = process.env.VIVET_DATA_DIR ? path.resolve(process.env.VIVET_DATA_DIR) : path.join(root, 'data');
await restoreFromSupabase(dataDir);
fsSync.mkdirSync(dataDir, { recursive: true });
fsSync.watch(dataDir, { recursive: true }, (_event, filename) => {
  if (!filename || filename.endsWith(".tmp")) return;
  const fullPath = path.join(dataDir, filename);
  if (fsSync.existsSync(fullPath)) {
    syncFileToSupabase(dataDir, fullPath);
  } else {
    deleteFileFromSupabase(dataDir, fullPath);
  }
});
const accounts = await setupAuth(app, { dataDir });

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'VIVET Replay Engine', engineInstalled: existsSync(engineEntry) }));
app.post('/api/replays/analyze', (req, res) => {
  upload.single('file')(req, res, async error => {
    if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'upload_error', message: error.message });
    try {
      if (!req.file) return res.status(400).json({ error: 'missing_file', message: 'Selecciona un archivo .hbr2.' });
      const bytes = new Uint8Array(req.file.buffer);
      if (bytes.length < 12 || String.fromCharCode(...bytes.slice(0, 4)) !== 'HBR2') {
        return res.status(400).json({ error: 'invalid_header', message: 'La cabecera no corresponde a una repetición HBR2 válida.' });
      }
      const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, false);
      const teamIdentity = readTeamIdentity(req.body);
      if (teamIdentity.invalidLogo) {
        return res.status(400).json({ error: 'invalid_team_logo', message: 'La imagen de equipo no es válida. Usa PNG, JPG o WebP de menos de 160 KB.' });
      }
      if (!global.__vivetQueue) global.__vivetQueue = Promise.resolve();
   let releaseQueue;
   const prev = global.__vivetQueue;
   global.__vivetQueue = new Promise(r => { releaseQueue = r; });
   await prev;
   try {
   const { analyzeReplay } = await getEngine();
      const recorder = createRecorder();
      const result = analyzeReplay(bytes, {
        collectors: [recorder],
        positionsEvery: 60,
        collectPlayerPos: false,
        maxTicks: 2 * 60 * 60 * 60,
        maxInflatedBytes: 18 * 1024 * 1024
      });
      if (!Array.isArray(result.matches) || !result.matches.length) {
        return res.status(422).json({ error: 'no_matches', message: 'La repetición se pudo leer, pero no contiene partidos completos que el analizador reconozca.' });
      }
      const reports = result.matches.map((match, index) => normalizeMatch(match, index, result, req.file.originalname))
        .map(report => applyTeamIdentity(report, teamIdentity));
      const selected = reports.filter(r => r.match.duration > 0).at(-1) || reports.at(-1);
      const engineName = 'HaxBall Replay Analyzer / @hbra/replay-core';
      const fileInfo = { name: req.file.originalname, bytes: req.file.size, format: 'HBR2' };
      const analysisSummary = { statsVersion: result.statsVersion, ticks: result.ticks, simulateMs: Math.round(result.simulateMs || 0), eventCount: result.events };
      let matchSaved = false;
      try {
        matchSaved = await accounts.recordMatch(req, {
          filename: selected.match.filename,
          redName: selected.match.redName,
          blueName: selected.match.blueName,
          customRedName: selected.match.customRedName,
          customBlueName: selected.match.customBlueName,
          redLogo: selected.match.redLogo,
          blueLogo: selected.match.blueLogo,
          redScore: selected.match.redScore,
          blueScore: selected.match.blueScore,
          duration: selected.match.duration,
          part: selected.match.part,
          goals: (selected.events || []).length,
          mvpName: selected.mvp?.name,
          mvpRating: selected.mvp?.rating
        }, {
          report: selected,
          viewer: recorder.data,
          file: fileInfo,
          engine: engineName,
          engineVersion: version,
          analysis: analysisSummary,
          totalMatches: reports.length
        });
      } catch (saveError) {
        console.error('[VIVET Replay Engine] No se pudo guardar el partido:', saveError);
      }
      return res.json({
        ok: true,
        matchSaved,
        viewer: recorder.data,
        engine: engineName,
        engineVersion: version,
        file: fileInfo,
        report: selected,
        matches: reports,
        totalMatches: reports.length,
        analysis: analysisSummary
      });
    } finally { releaseQueue(); if (global.gc) global.gc(); }
    } catch (err) {
      console.error('[VIVET Replay Engine]', err);
      const messages = {
        unsupported_version: `Versión HBR2 ${err.version || ''} no compatible con este motor.`,
        corrupt_replay: 'El archivo está dañado o no se pudo reconstruir.',
        replay_too_long: 'La repetición supera el límite de duración configurado.',
        replay_too_large: 'El archivo se expande demasiado al analizarse y supera el límite de memoria.',
        not_a_replay: 'El archivo no es una repetición HBR2 válida.'
      };
      res.status(err.status || 422).json({ error: err.code || 'analysis_failed', message: messages[err.code] || err.message || 'No se pudo analizar la repetición.' });
    }
  });
});

// ---- Página pública de un replay compartido (/r/<token>) ----
// Discord y otras redes leen estas etiquetas al previsualizar el enlace.
const SHARE_ID_RE = /^[0-9a-f]{32}$/i;
const shareCardBase = (() => {
  try {
    return readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  } catch {
    return '<!doctype html><html><head></head><body></body></html>';
  }
})();

function escapeShareText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateShare(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  } catch {
    return '';
  }
}

app.get('/r/:shareId', (req, res) => {
  const shareId = String(req.params.shareId || '').toLowerCase();
  const found = SHARE_ID_RE.test(shareId) ? accounts.findSharedReplay(shareId) : null;
  if (!found) {
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>VIVET REPLAYS</title><p style="font-family:sans-serif;padding:40px">Este enlace de repetición no está disponible.</p>');
  }
  const entry = found.entry;
  const proto = req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  const base = `${proto}://${host}`;
  const title = `${entry.redName} ${entry.redScore}–${entry.blueScore} ${entry.blueName} · VIVET REPLAYS`;
  const description = `${entry.filename} · ${entry.goals} goles${entry.mvpName ? ` · MVP: ${entry.mvpName}` : ''}${entry.analyzedAt ? ` · ${formatDateShare(entry.analyzedAt)}` : ''}`;
  const url = `${base}/r/${shareId}`;
  const image = `${base}/assets/vivet-share-card.png`;

  let html = shareCardBase;
  html = html.replace('<title>VIVET REPLAYS | Inteligencia de repeticiones</title>', `<title>${escapeShareText(title)}</title>`);
  html = html.replace('<meta name="theme-color" content="#050d19">', '<meta name="theme-color" content="#e8bf6a">');
  const head = [
    '<meta property="og:title" content="' + escapeShareText(title) + '">',
    '<meta property="og:description" content="' + escapeShareText(description) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:url" content="' + escapeShareText(url) + '">',
    '<meta property="og:image" content="' + escapeShareText(image) + '">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:site_name" content="VIVET REPLAYS">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeShareText(title) + '">',
    '<meta name="twitter:description" content="' + escapeShareText(description) + '">',
    '<meta name="twitter:image" content="' + escapeShareText(image) + '">',
    '<meta name="vivet-share" content="' + escapeShareText(shareId) + '">'
  ].join('\n  ');
  html = html.replace('</head>', `  ${head}\n</head>`);
  html = html.replace('</body>', '<script src="/share-boot.js" defer></scr' + 'ipt>\n</body>');
  res.set('Cache-Control', 'no-store');
  res.type('html').send(html);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Ruta no encontrada.' });
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'payload_too_large', message: 'La petición es demasiado grande.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid_json', message: 'El cuerpo de la petición no es JSON válido.' });
  }
  console.error(err);
  res.status(500).json({ error: 'server_error', message: 'Error interno del servidor.' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`VIVET REPLAYS listo en http://localhost:${PORT}${isProduction ? ' (producción)' : ''}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
