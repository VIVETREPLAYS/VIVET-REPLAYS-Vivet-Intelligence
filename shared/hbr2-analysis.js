// Núcleo de análisis HBR2 compartido entre el servidor y el Web Worker del
// navegador. No debe importar módulos de Node (fs, path, legacy, etc.).

import { createRecorder } from '../server/recorder.js';
import { buildCombinedLeagueMatch, collectLeagueInfo, createLeagueTracker, trimLeagueAnalysis } from '../server/league.js';
import { applyTeamIdentity } from './team-identity.js';

export function codedError(code, message, status = 422) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

async function replaySha256(bytes) {
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

export function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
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
const MAX_GAME_CLOCK_TICKS = 12 * 60 * 60 * 60;

// El reloj oficial de HaxBall es `game.Hc`: avanza solo mientras el partido
// está en juego (estado 1). Por eso queda quieto en el saque inicial, tras un
// gol y durante cualquier pausa de la sala. Lo guardamos en ticks enteros para
// no arrastrar el error de sumar 1/60 muchas veces.
function gameClockTicksFromHc(game) {
  const seconds = Number(game?.Hc);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.round(seconds * 60);
}

export function gameClockSecondsFromTicks(ticks) {
  const value = Number(ticks);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round((value / 60) * 10000) / 10000;
}

function formatGameClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function gameClockSecondsAt(analysis, tick) {
  const clock = analysis?.gameClockTicks;
  const index = Number(tick);
  if (!clock || !Number.isFinite(index) || index < 0 || index >= clock.length) return null;
  return gameClockSecondsFromTicks(clock[index]);
}

// Colector propio del reloj: no necesita cambiar el motor ni el grabador. Se
// adjunta a cada tick de la repetición y después se inyecta tanto en los
// fotogramas del visor como en las marcas de gol.
export function createGameClockCollector(totalFrames = 0) {
  const limit = Math.min(
    Math.max(0, Math.floor(Number(totalFrames) || 0)),
    MAX_GAME_CLOCK_TICKS
  );
  const ticks = new Uint32Array(limit + 1);
  return {
    ticks,
    onTick(tick, room) {
      const clockTicks = gameClockTicksFromHc(room?.K);
      if (clockTicks === null || tick < 0 || tick >= ticks.length) return;
      ticks[tick] = clockTicks;
    }
  };
}

function attachGameClock(result, recorder, clockTicks) {
  const resolve = tick => {
    const index = Number(tick);
    if (!Number.isFinite(index) || index < 0 || index >= clockTicks.length) return null;
    return gameClockSecondsFromTicks(clockTicks[index]);
  };
  for (const frame of recorder?.data?.frames || []) {
    const seconds = resolve(frame?.tick);
    if (seconds !== null) frame.gameClockSec = seconds;
  }
  for (const stamp of result.goalTimes || []) {
    const ticks = clockTicks[Number(stamp?.replayTick)];
    const seconds = gameClockSecondsFromTicks(ticks);
    if (seconds === null) continue;
    stamp.gameClockSec = seconds;
    stamp.time = formatGameClock(seconds);
  }
}

const oppositeSide = team => (team === 'Red' ? 'Blue' : team === 'Blue' ? 'Red' : team);

// El portero de cada tiempo es el jugador que más tiempo pasó dentro del área
// de su propia portería. Se usa la plantilla canónica (después de swaps) y la
// posición real que ocupaba en la cancha en cada fotograma, de modo que un
// cambio de lados no confunde al GK con un jugador rival.
function detectGoalkeepers({
  positions = [],
  analysis,
  group = [],
  matchStarts = [],
  matchEnds = [],
  swaps = [],
  targetParity = 0,
  teamByName = new Map(),
  field
} = {}) {
  const goalkeepers = {
    red: { '1T': null, '2T': null },
    blue: { '1T': null, '2T': null }
  };
  const halfWidth = Number(field?.halfWidth);
  const halfHeight = Number(field?.halfHeight);
  if (!halfWidth || !halfHeight || !positions.length || !teamByName.size) return goalkeepers;

  const nameById = new Map();
  for (const entry of analysis?.playerEntries || []) {
    if (entry?.id !== undefined && entry?.name) nameById.set(entry.id, entry.name);
  }
  const nameFor = (id, player) => {
    const indexed = player?.name || player?.nick;
    if (indexed) return indexed;
    if (nameById.has(id)) return nameById.get(id);
    return analysis?.playerList?.[Number(id)] || null;
  };
  const areaDepth = halfWidth * 0.30;
  const areaHalfHeight = halfHeight * 0.55;
  const sortedSwaps = [...swaps].sort((a, b) => Number(a.tick) - Number(b.tick));
  const frames = positions
    .filter(frame => Number.isFinite(Number(frame?.tick)) && Array.isArray(frame?.players))
    .sort((a, b) => Number(a.tick) - Number(b.tick));

  group.forEach((matchIndex, ordinal) => {
    const half = ordinal === 0 ? '1T' : ordinal === 1 ? '2T' : null;
    if (!half) return;
    const start = Number(matchStarts[matchIndex] ?? 0);
    const lastEnd = matchEnds[matchEnds.length - 1];
    const end = Number(matchEnds[ordinal] ?? lastEnd ?? Infinity);
    if (!Number.isFinite(start)) return;

    const stats = { red: new Map(), blue: new Map() };
    let swapCount = 0;
    for (const frame of frames) {
      const tick = Number(frame.tick);
      if (tick < start) continue;
      if (Number.isFinite(end) && tick > end) break;
      while (swapCount < sortedSwaps.length && Number(sortedSwaps[swapCount].tick) <= tick) swapCount += 1;
      const parity = swapCount % 2;
      for (const player of frame.players) {
        if (!Array.isArray(player) || player.length < 3) continue;
        const [id, rawX, rawY] = player;
        const name = nameFor(id, player);
        if (!name) continue;
        const reportTeam = teamByName.get(name);
        if (reportTeam !== 'Red' && reportTeam !== 'Blue') continue;
        const currentSide = parity === targetParity ? reportTeam : oppositeSide(reportTeam);
        const x = Number(rawX);
        const y = Number(rawY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const ownGoalX = currentSide === 'Red' ? -halfWidth : halfWidth;
        // Profundidad desde la línea de portería propia hacia el campo.
        const depth = currentSide === 'Red' ? x + halfWidth : halfWidth - x;
        const key = reportTeam.toLowerCase();
        if (!stats[key].has(name)) {
          stats[key].set(name, {
            name,
            samples: 0,
            areaSamples: 0,
            totalDepth: 0
          });
        }
        const entry = stats[key].get(name);
        entry.samples += 1;
        entry.totalDepth += Math.max(0, depth);
        if (depth >= -25 && depth <= areaDepth && Math.abs(y) <= areaHalfHeight) {
          entry.areaSamples += 1;
        }
      }
    }

    for (const team of ['red', 'blue']) {
      const candidates = [...stats[team].values()]
        .filter(candidate => candidate.areaSamples >= 3)
        .sort((a, b) => (
          b.areaSamples - a.areaSamples
          || (a.totalDepth / a.samples) - (b.totalDepth / b.samples)
          || b.samples - a.samples
          || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
        ));
      if (candidates[0]) goalkeepers[team][half] = candidates[0].name;
    }
  });
  return goalkeepers;
}

export function normalizeMatch(match, index, analysis, filename, { teamOverride, viewerNames } = {}) {
  const redNames = new Set(match.redTeam || []);
  const blueNames = new Set(match.blueTeam || []);
  const shots = Array.isArray(match.shots) ? match.shots : [];
  const passes = Array.isArray(match.passes) ? match.passes : [];
  const timeByNick = new Map();
  for (const item of match.playerTime || []) {
    if (!item?.nick) continue;
    timeByNick.set(item.nick, (timeByNick.get(item.nick) || 0) + Math.max(0, Number(item.ticks || 0)));
  }
  const oppositeTeam = team => (team === 'Red' ? 'Blue' : team === 'Blue' ? 'Red' : 'Unknown');
  const goalRows = (match.goals || []).map(g => {
    const rawScorer = typeof g.scorer === 'string' ? g.scorer : '';
    const ownGoal = rawScorer.endsWith(OWN_GOAL_SUFFIX);
    const scorer = safeText(ownGoal ? rawScorer.slice(0, -OWN_GOAL_SUFFIX.length) : rawScorer, 'Autor no identificado');
    const assistRaw = !ownGoal && g.assist
      ? (typeof g.assist === 'string' ? g.assist : g.assist.player)
      : '';
    // El equipo del autor en el instante del gol sale del beneficiario y de
    // si el motor lo marcó como autogol. Así /swap, cambios de lado y la
    // liga combinada no reatribuyen el tanto con la plantilla final.
    const playerTeam = ownGoal ? oppositeTeam(g.for) : (g.for || 'Unknown');
    return { rawScorer, ownGoal, scorer, assist: safeText(assistRaw, '') || null, team: g.for || null, playerTeam };
  });
  const playerTimeByNick = new Map();
  for (const item of match.playerTime || []) {
    if (!item?.nick) continue;
    if (!playerTimeByNick.has(item.nick)) playerTimeByNick.set(item.nick, new Map());
    const teams = playerTimeByNick.get(item.nick);
    teams.set(item.team, (teams.get(item.team) || 0) + Math.max(0, Number(item.ticks || 0)));
  }
  const eventTeamsByNick = new Map();
  const addEventTeam = (nick, team) => {
    if (!nick || (team !== 'Red' && team !== 'Blue')) return;
    if (!eventTeamsByNick.has(nick)) eventTeamsByNick.set(nick, new Set());
    eventTeamsByNick.get(nick).add(team);
  };
  for (const goal of goalRows) {
    if (goal.scorer !== 'Autor no identificado') addEventTeam(goal.rawScorer, goal.playerTeam);
    if (goal.assist) addEventTeam(goal.assist, goal.team);
  }
  const minutesFor = (ticks) => Math.round((ticks || 0) / 36) / 100;
  const countGoals = (nick, team, ownGoal) => goalRows.filter(goal =>
    goal.scorer === nick && goal.playerTeam === team && goal.ownGoal === ownGoal).length;
  const countAssists = (nick, team) => goalRows.filter(goal =>
    !goal.ownGoal && goal.assist === nick && goal.team === team).length;
  const teamOrder = team => (team === 'Red' ? 0 : team === 'Blue' ? 1 : 2);
  let players = [];
  for (const p of match.player || []) {
    const rawNick = typeof p.nick === 'string' ? p.nick : '';
    const nick = safeText(rawNick, 'Jugador');
    const timeTeams = playerTimeByNick.get(rawNick) || new Map();
    let primaryTeam = teamOverride?.get?.(rawNick)
      || (redNames.has(rawNick) ? 'Red' : blueNames.has(rawNick) ? 'Blue' : '');
    if (!primaryTeam && timeTeams.size) {
      primaryTeam = [...timeTeams.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    primaryTeam = primaryTeam === 'red' ? 'Red' : primaryTeam === 'blue' ? 'Blue' : (primaryTeam || 'Unknown');
    const eventTeams = [...(eventTeamsByNick.get(rawNick) || [])].sort((a, b) => teamOrder(a) - teamOrder(b));
    const rowTeams = eventTeams.length ? eventTeams : [primaryTeam];
    const primaryRow = rowTeams.includes(primaryTeam) ? primaryTeam : rowTeams[0];
    for (const team of rowTeams) {
      const isPrimary = team === primaryRow;
      const player = {
        nick,
        team,
        // Los goles y asistencias se recalculan con el equipo del instante
        // del tanto; un cambio de equipo puede producir una fila por lado.
        goals: countGoals(rawNick, team, false),
        assists: countAssists(rawNick, team),
        ownGoals: countGoals(rawNick, team, true),
        shots: isPrimary ? countByNick(shots, rawNick) : 0,
        passes: isPrimary ? countByNick(passes, rawNick) : 0,
        kicks: isPrimary ? Math.max(0, Number(p.kicks || 0)) : 0,
        minutes: minutesFor(timeTeams.get(team) || timeTeams.get(team === 'Red' ? 'red' : 'blue') || (isPrimary ? timeByNick.get(rawNick) || 0 : 0))
      };
      const score = analyzeMvpScore(player);
      players.push({ ...player, rating: score.rating, indexScore: score.raw });
    }
  }
  // Los espectadores o jugadores sin equipo no ensucian el informe.
  const withTeam = players.filter(p => p.team !== 'Unknown');
  const active = withTeam.length ? withTeam : players;
  players = active.filter(p => p.minutes > 0 || p.goals + p.assists + p.ownGoals + p.shots + p.passes + p.kicks > 0);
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
    const replayTick = Number(stamp?.replayTick);
    const gameTicks = Number(stamp?.gameTicks);
    const gameClockSec = Number(stamp?.gameClockSec);
    const row = goalRows[i] || { scorer: 'Autor no identificado', ownGoal: false, assist: null, team: g.for || null, playerTeam: 'Unknown' };
    const { scorer, ownGoal } = row;
    const assist = ownGoal ? null : row.assist;
    const score = {
      red: startScore[0] + Number(g.currentScore?.[0] || 0),
      blue: startScore[1] + Number(g.currentScore?.[1] || 0)
    };
    return {
      time: stamp?.time || '--:--',
      // Tick real de la repetición para saltar al fotograma exacto del gol.
      tick: Number.isFinite(replayTick) ? replayTick : null,
      // Reloj de juego de HaxBall: no avanza durante saques y pausas por gol.
      gameTicks: Number.isFinite(gameTicks) ? gameTicks : null,
      // Reloj oficial `game.Hc` en segundos, misma fuente que el HUD del visor.
      gameClockSec: Number.isFinite(gameClockSec) ? gameClockSec : null,
      type: 'GOL',
      player: scorer,
      playerTeam: row.playerTeam,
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
  const frames = (analysis.positions || []).map(frame => {
    const gameClockSec = gameClockSecondsAt(analysis, frame.tick);
    return {
      tick: frame.tick,
      ...(gameClockSec !== null ? { gameClockSec } : {}),
      ball: Array.isArray(frame.ball) ? frame.ball : null,
      players: (frame.players || []).map(([id, x, y]) => {
        const name = entryById.get(id) || recordedNames[id] || `Jugador ${id}`;
        return { name, x, y, team: teamByName.get(name) || 'Unknown' };
      })
    };
  });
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
    goalkeepers: { red: { '1T': null, '2T': null }, blue: { '1T': null, '2T': null } },
    replayFrames: frames,
    playerNames: analysis.playerList || [],
    engine: 'HaxBall Replay Analyzer / @hbra/replay-core',
    engineMeta: { statsVersion: analysis.statsVersion, simulateMs: Math.round(analysis.simulateMs || 0), sampledEveryTicks: 30 }
  };
}

// Un !rr inicia una partida nueva. El informe combinado conserva los goles y
// las estadísticas del tramo anterior, pero el marcador visible debe volver a
// 0-0 desde ese instante y contar solo los goles posteriores. Guardamos además
// los ticks de reinicio para que el visor actualice el HUD sin esperar al
// siguiente gol.
function applyRrScoreResets(report, leagueInfo) {
  if (!report || !leagueInfo) return;
  const resetTicks = [...new Set((leagueInfo.events || [])
    .filter(event => event.type === 'rr' && event.selected !== false)
    .map(event => Number(event.tick))
    .filter(Number.isFinite))]
    .sort((a, b) => a - b);
  if (!resetTicks.length) return;

  const start = Array.isArray(report.match?.startScore) ? report.match.startScore : [0, 0];
  let red = Math.max(0, Number(start[0]) || 0);
  let blue = Math.max(0, Number(start[1]) || 0);
  let resetIndex = 0;
  const events = Array.isArray(report.events) ? report.events : [];
  for (const event of events) {
    const tick = Number(event.tick);
    if (Number.isFinite(tick)) {
      while (resetIndex < resetTicks.length && resetTicks[resetIndex] <= tick) {
        red = 0;
        blue = 0;
        resetIndex += 1;
      }
    }
    if (event.team === 'Blue') blue += 1;
    else if (event.team === 'Red') red += 1;
    event.score = { red, blue };
    if (typeof event.description === 'string') {
      event.description = event.description.replace(/ · \d+[–-]\d+$/, ` · ${red}–${blue}`);
    }
  }
  while (resetIndex < resetTicks.length) {
    red = 0;
    blue = 0;
    resetIndex += 1;
  }

  report.match.scoreResets = resetTicks;
  report.match.redScore = red;
  report.match.blueScore = blue;
  report.match.replayRedScore = red;
  report.match.replayBlueScore = blue;
  const goalsStat = (report.teamStats || []).find(stat => stat.key === 'goals');
  if (goalsStat) {
    goalsStat.red = red;
    goalsStat.blue = blue;
  }
}

export async function analyzeHbr2Replay({
  bytes,
  filename,
  size,
  teamIdentity,
  leagueMode: leagueModeInput = '',
  pubMode: pubModeInput = '',
  lagTest: lagTestInput = '',
  analyzeReplay,
  onProgress
}) {
  const fileSha256 = await replaySha256(bytes);
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = header.getUint32(4, false);
  const totalFrames = header.getUint32(8, false);

      const leagueMode = /^(1|true|liga|ligas|league)$/i.test(String(leagueModeInput || '').trim());
      const pubMode = /^(1|true|pub|public|p[uú]blico)$/i.test(String(pubModeInput || '').trim());
      const analysisMode = pubMode ? 'pub' : (leagueMode ? 'league' : 'normal');
      // Lag test de liga: por defecto se cuentan los goles de los primeros
      // 30 segundos. Solo cuando el usuario elige "No" se descarta ese tramo.
      const lagTestAnswer = String(lagTestInput || '').trim().toLowerCase();
      const skipFirst30s = leagueMode && /^(no|0|false|skip)$/i.test(lagTestAnswer);
      const lagTestCutoffTick = skipFirst30s ? 30 * 60 : null;
      const recorder = createRecorder();
      // El rastreador también se usa en Modo Normal, pero solo para reconocer
      // dos tiempos del mismo partido. Los comandos de liga no se exponen ni
      // convierten el informe normal en uno de liga.
      const leagueTracker = await createLeagueTracker();
      const gameClock = createGameClockCollector(totalFrames);
      const collectors = [recorder, leagueTracker, gameClock];
      const result = analyzeReplay(bytes, {
        ...(onProgress ? { onProgress: fraction => onProgress(fraction, 'simulate'), progressEvery: 6000 } : {}),
        collectors,
        positionsEvery: 30,
        collectPlayerPos: false,
        maxTicks: 12 * 60 * 60 * 60,
        maxInflatedBytes: 64 * 1024 * 1024,
        ...(lagTestCutoffTick ? { captureAtTick: lagTestCutoffTick } : {})
      });
      if (onProgress) onProgress(1, 'finalize');
      // El reloj oficial se inyecta antes de normalizar los partidos y de
      // combinar tiempos de liga, para que HUD, goles y etiquetas compartan
      // exactamente la misma fuente.
      attachGameClock(result, recorder, gameClock.ticks);
      result.gameClockTicks = gameClock.ticks;
      if (!Array.isArray(result.matches) || !result.matches.length) {
        throw codedError('no_matches', 'La repetición se pudo leer, pero no contiene partidos completos que el analizador reconozca.', 422);
      }
      const reports = result.matches.map((match, index) => normalizeMatch(match, index, result, filename, {
        viewerNames: recorder.data.names
      })).map(report => applyTeamIdentity(report, teamIdentity));
      let selectedIndex = reports.length - 1;
      // Un stop manual deja el partido terminado y el motor puede empezar otro
      // fragmento (a veces de apenas unos segundos) antes de terminar la
      // grabación. Ese fragmento no debe sustituir al partido completo: el
      // marcador parecería tener solo 1 gol. Esto aplica a ambos modos aunque
      // en Normal no se muestren los eventos de liga.
      const trackerMeta = leagueTracker.result?.();
      const commands = trackerMeta?.commands || [];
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
      let selected = reports[selectedIndex];
      const fieldInfo = readFieldInfo(recorder.data.stadiums?.[0]);
      if (fieldInfo) reports.forEach(report => { report.field = fieldInfo; });
      let leagueInfo = null;
      if (leagueTracker) {
        leagueInfo = collectLeagueInfo(leagueTracker, {
          selectedIndex,
          totalTicks: result.ticks,
          goalTimes: result.goalTimes || []
        });
        let initialReport = null;
        let finalReport = null;
        let rrResetReport = null;
        // El !rr que abre el grupo no ofrece reinicio si el lag test excluyó
        // justamente ese tramo inicial (no hay nada que reiniciar).
        const rrResetEligible = leagueMode
          && !leagueInfo.swaps.length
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
          const matchEnds = Array.isArray(leagueInfo.groupEnds) && leagueInfo.groupEnds.length
            ? leagueInfo.groupEnds
            : leagueInfo.group.map((matchIndex, ordinal) => {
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
            const report = normalizeMatch(combined.match, selectedIndex, combinedAnalysis, filename, {
              teamOverride: combined.teamByName,
              viewerNames: recorder.data.names
            });
            applyTeamIdentity(report, teamIdentity);
            report.match.mode = analysisMode;
            report.match.leagueCombined = group.length > 1;
            const groupStartTick = Number(leagueInfo.groupStart ?? leagueInfo.matchStarts?.[group[0]] ?? 0);
            report.match.startTick = Math.max(0, Number.isFinite(groupStartTick) ? groupStartTick : 0);
            report.match.startTime = report.match.startTick / 60;
            if (leagueMode) report.match.lagTest = skipFirst30s ? 'skipFirst30s' : 'countFirst30s';
            if (fieldInfo) report.field = fieldInfo;
            report.goalkeepers = detectGoalkeepers({
              positions: leaguePositions,
              analysis: combinedAnalysis,
              group,
              matchStarts: leagueInfo.matchStarts,
              matchEnds: ends,
              swaps: leagueInfo.scoreSwaps,
              targetParity,
              teamByName: combined.teamByName,
              field: fieldInfo
            });
            return report;
          };
          initialReport = buildCombinedReport(0);
          // La vista alternativa solo se construye si hay algún swap. El
          // informe principal siempre conserva el marcador original.
          finalReport = leagueMode && (leagueInfo.swaps.length || leagueInfo.scoreSwaps.length)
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
        if (leagueMode) {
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
      }
      // El visor alinea los sonidos de gol con los eventos del informe. Si el
      // lag test descartó los primeros 30 s, también se descartan esos goles
      // para que el marcador del visor no empiece desfasado.
      if (skipFirst30s) {
        recorder.data.sounds = (recorder.data.sounds || []).filter(sound => (
          Number(sound?.tick || 0) >= lagTestCutoffTick
        ));
      }
      selected.match.mode = analysisMode;
      applyRrScoreResets(selected, leagueInfo);
      // El visor usa este tick para mostrar y saltar a tiempos relativos al
      // partido seleccionado, no al inicio del archivo .hbr2 completo.
      if (leagueInfo) {
        for (let i = 0; i < reports.length; i += 1) {
          if (Number.isFinite(Number(reports[i]?.match?.startTick))) continue;
          const startTick = Number(leagueInfo.matchStarts?.[i] ?? 0);
          reports[i].match.startTick = Math.max(0, Number.isFinite(startTick) ? startTick : 0);
          reports[i].match.startTime = reports[i].match.startTick / 60;
        }
      }
      if (!Number.isFinite(Number(selected.match.startTick))) {
        selected.match.startTick = 0;
        selected.match.startTime = 0;
      }
      const engineName = 'HaxBall Replay Analyzer / @hbra/replay-core';
      const fileInfo = { name: filename, bytes: size, format: 'HBR2', sha256: fileSha256 };
      selected.match.fileSha256 = fileSha256;
      const analysisSummary = { statsVersion: result.statsVersion, ticks: result.ticks, simulateMs: Math.round(result.simulateMs || 0), eventCount: result.events };

  return {
    ok: true,
    viewer: recorder.data,
    engine: engineName,
    engineVersion: version,
    file: fileInfo,
    report: selected,
    matches: reports,
    totalMatches: reports.length,
    analysis: analysisSummary
  };
}
