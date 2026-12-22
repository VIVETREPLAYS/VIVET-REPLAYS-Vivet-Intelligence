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
import { buildCombinedLeagueMatch, collectLeagueInfo, createLeagueTracker, trimLeagueAnalysis } from './league.js';
import { readLegacyHeader, readLegacyReplay } from './legacy.js';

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
    if (!/\.(hbr2|hbr)$/i.test(file.originalname)) return cb(new Error('Selecciona una repetición .hbr2 o .hbr.'));
    cb(null, true);
  }
});

// Render dispone de 512 MB: un solo análisis a la vez evita que dos análisis
// simultáneos agoten la memoria. El slot se libera al terminar la respuesta.
let analysisInFlight = false;
function reserveAnalysisSlot(_req, res, next) {
  if (analysisInFlight) {
    return res.status(503).json({
      error: 'server_busy',
      message: 'Servidor ocupado analizando otro partido, intenta de nuevo en 5 segundos'
    });
  }
  analysisInFlight = true;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    analysisInFlight = false;
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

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
function readFieldInfo(stadium) {
  if (!stadium) return null;
  const paintedHalfWidth = Number(stadium.w) || Number(stadium.width) || 0;
  const paintedHalfHeight = Number(stadium.h) || Number(stadium.height) || 0;
  const halfWidth = Math.max(paintedHalfWidth, Number(stadium.width) || 0);
  const halfHeight = Math.max(paintedHalfHeight, Number(stadium.height) || 0);
  if (!halfWidth || !halfHeight) return null;
  return {
    halfWidth,
    halfHeight,
    paintedHalfWidth: paintedHalfWidth || halfWidth,
    paintedHalfHeight: paintedHalfHeight || halfHeight,
    background: stadium.bg?.type || 'grass',
    name: stadium.name || ''
  };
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
function normalizeMatch(match, index, analysis, filename, { teamOverride, viewerNames } = {}) {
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
    const team = teamOverride?.get?.(rawNick)
      || (redNames.has(rawNick) ? 'Red' : blueNames.has(rawNick) ? 'Blue' : 'Unknown');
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
  // El propio visor guarda el nombre de cada id mientras recorre la sala.
  // Es la fuente de respaldo fiable si el motor no expone playerEntries.
  const recordedNames = viewerNames && typeof viewerNames === 'object' ? viewerNames : {};
  const teamByName = new Map();
  for (const n of redNames) teamByName.set(n, 'Red');
  for (const n of blueNames) teamByName.set(n, 'Blue');
  if (teamOverride instanceof Map) {
    for (const [name, team] of teamOverride) teamByName.set(name, team);
  }
  const frames = (analysis.positions || []).map(frame => ({
    tick: frame.tick,
    ball: Array.isArray(frame.ball) ? frame.ball : null,
    players: (frame.players || []).map(([id, x, y]) => {
      const name = entryById.get(id) || recordedNames[id] || `Jugador ${id}`;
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
    engineMeta: { statsVersion: analysis.statsVersion, simulateMs: Math.round(analysis.simulateMs || 0), sampledEveryTicks: 30 }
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

function legacyTimeLabel(frame) {
  const totalSeconds = Math.round(Math.max(0, Number(frame) || 0) / 60);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

// Los .hbr de Flash no guardan autor de goles ni estadísticas individuales.
// Reconstruimos posiciones y marcador con el lector nativo, pero no inventamos
// tiros, pases, posesión o valoraciones que el formato no contiene.
async function buildLegacyResponse(req, parsed, teamIdentity, simulateMs) {
  const totalFrames = Math.max(0, Number(parsed.totalFrames) || 0);
  const initial = Array.isArray(parsed.initialScore) ? parsed.initialScore : [0, 0];
  const startScore = [Number(initial[0]) || 0, Number(initial[1]) || 0];
  let red = 0;
  let blue = 0;
  const matchGoals = (parsed.goals || []).map(goal => {
    if (goal.team === 'Red') red += 1;
    else blue += 1;
    return { for: goal.team === 'Red' ? 'Red' : 'Blue', currentScore: [red, blue] };
  });
  const redTeam = [];
  const blueTeam = [];
  for (const player of parsed.players || []) {
    if (!player?.name || !player.name.trim()) continue;
    if (player.team === 'Red') redTeam.push(player.name);
    else if (player.team === 'Blue') blueTeam.push(player.name);
  }
  const goalTimes = (parsed.goals || []).map((goal, index) => ({
    match: 0,
    goal: index,
    replayTick: goal.frame,
    gameTicks: goal.frame,
    time: legacyTimeLabel(goal.frame)
  }));
  const match = {
    redTeam,
    blueTeam,
    scoreAtStart: startScore,
    scoreRed: red,
    scoreBlue: blue,
    gameTicks: totalFrames,
    goals: matchGoals,
    player: [],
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
  const filename = req.file.originalname;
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
  report.players = [];
  report.teamStats = [];
  report.replayFrames = [];
  report.playerNames = [];
  report.match.duration = totalFrames / 60;
  report.match.frames = totalFrames;
  report.match.mode = 'normal';
  report.engine = 'HaxBall Flash Replay (.hbr) / hbr-reader';
  report.engineMeta = {
    statsVersion: 0,
    simulateMs: Math.round(simulateMs || 0),
    sampledEveryTicks: Math.max(1, Number(parsed.every) || 2)
  };
  const lastReport = report;
  const viewer = {
    every: Math.max(1, Number(parsed.every) || 2),
    stadiums: Array.isArray(parsed.stadiums) ? parsed.stadiums : [],
    frames: parsed.frames,
    names: parsed.names || {},
    chat: Array.isArray(parsed.chat) ? parsed.chat : [],
    sounds: (parsed.goals || []).map(goal => ({
      tick: goal.frame,
      type: 'goal',
      team: goal.team === 'Red' ? 'Red' : 'Blue'
    }))
  };
  const engineName = report.engine;
  const engineVersion = String(parsed.version || '');
  const fileInfo = { name: filename, bytes: req.file.size, format: 'HBR' };
  const analysisSummary = {
    statsVersion: 0,
    ticks: totalFrames,
    simulateMs: Math.round(simulateMs || 0),
    eventCount: (parsed.goals || []).length
  };
  let matchSaved = false;
  try {
    matchSaved = await accounts.recordMatch(req, {
      filename: lastReport.match.filename,
      redName: lastReport.match.redName,
      blueName: lastReport.match.blueName,
      customRedName: lastReport.match.customRedName,
      customBlueName: lastReport.match.customBlueName,
      redLogo: lastReport.match.redLogo,
      blueLogo: lastReport.match.blueLogo,
      redScore: lastReport.match.redScore,
      blueScore: lastReport.match.blueScore,
      duration: lastReport.match.duration,
      part: lastReport.match.part,
      goals: (lastReport.events || []).length,
      mvpName: undefined,
      mvpRating: undefined,
      leagueMode: false,
      leagueEvents: 0
    }, {
      report: lastReport,
      viewer,
      file: fileInfo,
      engine: engineName,
      engineVersion,
      analysis: analysisSummary,
      totalMatches: 1
    });
  } catch (saveError) {
    console.error('[VIVET Replay Engine] No se pudo guardar el partido .hbr:', saveError);
  }
  return {
    ok: true,
    matchSaved,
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


app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'VIVET Replay Engine', engineInstalled: existsSync(engineEntry) }));
app.post('/api/replays/analyze', reserveAnalysisSlot, (req, res) => {
  upload.single('file')(req, res, async error => {
    if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'upload_error', message: error.message });
    try {
      if (!req.file) return res.status(400).json({ error: 'missing_file', message: 'Selecciona un archivo .hbr2 o .hbr.' });
      const bytes = new Uint8Array(req.file.buffer);
      const hbr2Header = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'HBR2';
      const legacyHeader = readLegacyHeader(bytes);
      if (!hbr2Header && !legacyHeader) {
        return res.status(400).json({ error: 'invalid_header', message: 'La cabecera no corresponde a una repetición HBR2 o HBR válida.' });
      }
      const teamIdentity = readTeamIdentity(req.body);
      if (teamIdentity.invalidLogo) {
        return res.status(400).json({ error: 'invalid_team_logo', message: 'La imagen de equipo no es válida. Usa PNG, JPG o WebP de menos de 160 KB.' });
      }
      if (legacyHeader) {
        const started = Date.now();
        const parsed = await readLegacyReplay(bytes);
        const payload = await buildLegacyResponse(req, parsed, teamIdentity, Date.now() - started);
        return res.json(payload);
      }
      const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, false);
      const leagueMode = /^(1|true|liga|ligas|league)$/i.test(String(req.body?.leagueMode || '').trim());
      // Lag test de liga: por defecto se cuentan los goles de los primeros
      // 30 segundos. Solo cuando el usuario elige "No" se descarta ese tramo.
      const lagTestAnswer = String(req.body?.lagTest || '').trim().toLowerCase();
      const skipFirst30s = leagueMode && /^(no|0|false|skip)$/i.test(lagTestAnswer);
      const lagTestCutoffTick = skipFirst30s ? 30 * 60 : null;
      const { analyzeReplay } = await getEngine();
      const recorder = createRecorder();
      const leagueTracker = leagueMode ? await createLeagueTracker() : null;
      const collectors = leagueTracker ? [recorder, leagueTracker] : [recorder];
      const result = analyzeReplay(bytes, {
        collectors,
        positionsEvery: 30,
        collectPlayerPos: false,
        maxTicks: 12 * 60 * 60 * 60,
        maxInflatedBytes: 64 * 1024 * 1024,
        ...(lagTestCutoffTick ? { captureAtTick: lagTestCutoffTick } : {})
      });
      if (!Array.isArray(result.matches) || !result.matches.length) {
        return res.status(422).json({ error: 'no_matches', message: 'La repetición se pudo leer, pero no contiene partidos completos que el analizador reconozca.' });
      }
      const reports = result.matches.map((match, index) => normalizeMatch(match, index, result, req.file.originalname, {
        viewerNames: recorder.data.names
      })).map(report => applyTeamIdentity(report, teamIdentity));
      let selectedIndex = reports.length - 1;
      if (leagueTracker) {
        // En liga, un stop manual deja el partido terminado y el motor puede
        // empezar otro fragmento (a veces de apenas unos segundos) antes de
        // terminar la grabación. Ese fragmento no debe sustituir al partido
        // completo: el marcador parecería tener solo 1 gol.
        const leagueMeta = leagueTracker.result?.();
        const commands = leagueMeta?.commands || [];
        const lastStop = commands
          .filter(command => command.type === 'stop')
          .sort((a, b) => a.tick - b.tick)
          .at(-1);
        const trailing = reports[reports.length - 1];
        if (lastStop && lastStop.matchIndex >= 0 && lastStop.matchIndex < reports.length - 1
          && Number(trailing?.match?.duration || 0) < 90) {
          selectedIndex = lastStop.matchIndex;
        } else {
          for (let i = reports.length - 1; i >= 0; i -= 1) {
            if (reports[i].match.duration > 0) { selectedIndex = i; break; }
          }
        }
      } else {
        for (let i = reports.length - 1; i >= 0; i -= 1) {
          if (reports[i].match.duration > 0) { selectedIndex = i; break; }
        }
      }
      let selected = reports[selectedIndex];
      const fieldInfo = readFieldInfo(recorder.data.stadiums?.[0]);
      if (fieldInfo) reports.forEach(report => { report.field = fieldInfo; });
      if (leagueTracker) {
        const leagueInfo = collectLeagueInfo(leagueTracker, {
          selectedIndex,
          totalTicks: result.ticks,
          goalTimes: result.goalTimes || []
        });
        let initialReport = null;
        let finalReport = null;
        let rrResetReport = null;
        // El !rr que abre el grupo no ofrece reinicio si el lag test excluyó
        // justamente ese tramo inicial (no hay nada que reiniciar).
        const rrResetEligible = !leagueInfo.swaps.length
          && leagueInfo.openingReset?.type === 'rr'
          && leagueInfo.group.length > 1
          && !(lagTestCutoffTick && Number(leagueInfo.openingReset.tick || 0) < lagTestCutoffTick);
        try {
          // El mapa de equipos debe incluir también a quienes solo jugaron el
          // primer tiempo; los equipos del último tiempo mandan cuando existen.
          const finalTeamByName = new Map(leagueInfo.teamByName);
          for (let i = leagueInfo.group.length - 1; i >= 0; i -= 1) {
            const rawMatch = result.matches[leagueInfo.group[i]];
            for (const name of rawMatch?.redTeam || []) {
              if (!finalTeamByName.has(name)) finalTeamByName.set(name, 'Red');
            }
            for (const name of rawMatch?.blueTeam || []) {
              if (!finalTeamByName.has(name)) finalTeamByName.set(name, 'Blue');
            }
          }
          const matchEnds = leagueInfo.group.map((matchIndex, ordinal) => {
            const nextMatch = leagueInfo.group[ordinal + 1];
            if (nextMatch !== undefined) {
              return Math.max(0, Number(leagueInfo.matchStarts[nextMatch] ?? 0) - 1);
            }
            return leagueInfo.groupEnd;
          });
          const trimmedLeague = lagTestCutoffTick
            ? trimLeagueAnalysis({
              matches: result.matches,
              goalTimes: result.goalTimes || [],
              // Si la repetición dura menos de 30 s no hay snapshot final:
              // se descarta todo el material, que pertenece al lag test.
              snapshot: result.cutoffSnapshot || { matches: result.matches }
            })
            : { matches: result.matches, goalTimes: result.goalTimes || [] };
          const leaguePositions = (result.positions || []).filter(frame => (
            !lagTestCutoffTick || Number(frame.tick || 0) >= lagTestCutoffTick
          ));
          const buildCombinedReport = (targetParity, { group = leagueInfo.group, ends = matchEnds } = {}) => {
            const combined = buildCombinedLeagueMatch({
              matches: trimmedLeague.matches,
              group,
              goalTimes: trimmedLeague.goalTimes,
              swaps: leagueInfo.scoreSwaps,
              targetParity,
              matchEnds: ends,
              finalTeamByName
            });
            if (!combined) return null;
            const combinedAnalysis = {
              ...result,
              goalTimes: combined.goalTimes,
              positions: leaguePositions
            };
            const report = normalizeMatch(combined.match, selectedIndex, combinedAnalysis, req.file.originalname, {
              teamOverride: combined.teamByName,
              viewerNames: recorder.data.names
            });
            applyTeamIdentity(report, teamIdentity);
            report.match.mode = 'league';
            report.match.leagueCombined = group.length > 1;
            report.match.lagTest = skipFirst30s ? 'skipFirst30s' : 'countFirst30s';
            if (fieldInfo) report.field = fieldInfo;
            return report;
          };
          initialReport = buildCombinedReport(0);
          // La vista alternativa solo se construye si hay algún swap. El
          // informe principal siempre conserva el marcador original.
          finalReport = (leagueInfo.swaps.length || leagueInfo.scoreSwaps.length)
            ? buildCombinedReport(1)
            : null;
          // Si no hay swaps y el !rr abre el grupo, preparamos la vista que
          // reinicia el marcador. La decisión de mostrarla se toma fuera del try.
          if (rrResetEligible) {
            rrResetReport = buildCombinedReport(0, {
              group: [selectedIndex],
              ends: [leagueInfo.groupEnd]
            });
          }
        } catch (leagueError) {
          console.warn('[VIVET Replay Engine] No se pudo combinar el partido de liga:', leagueError.message);
        }
        if (initialReport) {
          reports[selectedIndex] = initialReport;
          selected = initialReport;
        }
        selected.league = {
          enabled: true,
          events: leagueInfo.events,
          commandCount: leagueInfo.events.length,
          matchIndex: selectedIndex,
          totalMatches: reports.length,
          lagTest: skipFirst30s ? 'skipFirst30s' : 'countFirst30s',
          group: leagueInfo.group,
          reset: null
        };
        const swap = leagueInfo.resetSwap;
        const resetMeta = {
          enabled: true,
          events: leagueInfo.events,
          commandCount: leagueInfo.events.length,
          matchIndex: selectedIndex,
          totalMatches: reports.length,
          lagTest: skipFirst30s ? 'skipFirst30s' : 'countFirst30s',
          group: leagueInfo.group,
          reset: null
        };
        const attachReset = (report, type, command, time) => {
          report.league = type === 'rr'
            ? { ...resetMeta, group: [selectedIndex], matchIndex: selectedIndex }
            : { ...resetMeta };
          report.leagueReset = {
            fromTick: command.tick,
            time: command.time || time || '',
            author: command.author,
            type,
            target: command.target || ''
          };
          selected.league.reset = {
            tick: command.tick,
            time: command.time || time || '',
            author: command.author,
            command: type === 'rr' ? '!rr' : (command.command || '!swap'),
            type,
            target: command.target || '',
            report
          };
        };
        if (swap?.snapshot && finalReport) {
          attachReset(finalReport, swap.type || 'swap', swap, swap.time);
        } else if (rrResetEligible) {
          // El !rr abre un fragmento nuevo: aceptar reinicia el marcador a 0-0
          // y muestra solo lo jugado desde ese reinicio. Si hay un !swap en el
          // mismo partido no se ofrece, para no tocar el cambio de marcadores.
          if (rrResetReport) attachReset(rrResetReport, 'rr', leagueInfo.openingReset);
        }
      }
      // El visor alinea los sonidos de gol con los eventos del informe. Si el
      // lag test descartó los primeros 30 s, también se descartan esos goles
      // para que el marcador del visor no empiece desfasado.
      if (skipFirst30s) {
        recorder.data.sounds = (recorder.data.sounds || []).filter(sound => (
          Number(sound?.tick || 0) >= lagTestCutoffTick
        ));
      }
      selected.match.mode = leagueMode ? 'league' : 'normal';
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
          mvpRating: selected.mvp?.rating,
          leagueMode,
          leagueEvents: selected.league?.commandCount || 0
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
    } catch (err) {
      console.error('[VIVET Replay Engine]', err);
      const messages = {
        unsupported_version: `Versión HBR2 ${err.version || ''} no compatible con este motor.`,
        corrupt_replay: 'El archivo está dañado o no se pudo reconstruir.',
        replay_too_long: 'La repetición supera el límite de duración configurado.',
        replay_too_large: 'El archivo se expande demasiado al analizarse y supera el límite de memoria.',
        legacy_engine_unavailable: 'El lector de replays .hbr no está compilado en este servidor. Ejecuta "npm run setup:engine" (necesita un compilador C y zlib) para habilitarlo.',
        legacy_timeout: 'El análisis del replay .hbr tardó demasiado. Prueba con un archivo más corto.',
        legacy_replay_too_large: 'El replay .hbr es demasiado largo para reconstruir el visor en una sola página.',
        not_a_replay: 'El archivo no es una repetición HBR2 o HBR válida.'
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
