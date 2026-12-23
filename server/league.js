// Detección de eventos de liga (!rr, !swap, pausas y cambios manuales de
// jugador) y cálculo de estadísticas posteriores a un cambio de equipos. El
// motor sigue siendo la fuente de verdad: aquí solo observamos su estado en
// los ticks en los que aparece un evento.

const PLAYER_CHAT_RE = /^\[([^\]\r\n]{1,24})\]\s+(.+?)\s+\((@[^)\s]+)\)\s+\[(\d+)\]:\s*([\s\S]*)$/;

function cleanText(value, max = 120) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function formatTick(tick) {
  const totalSeconds = Math.max(0, Math.floor(Number(tick || 0) / 60));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function commandFromText(raw) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  if (!text) return null;
  const colon = text.lastIndexOf(':');
  let content = (colon >= 0 ? text.slice(colon + 1) : text).trim();
  content = content.replace(/^[\u200b-\u200d\ufeff]+/, '').trim();
  // En las salas de liga el comando puede llegar como "!rr" o como "rr".
  // Solo aceptamos el comando exacto para no confundir listas de comandos
  // o mensajes explicativos con una orden real de partido.
  const match = /^!?\s*(rr|swap)(?:\s*[.!?¡]+)?$/i.exec(content);
  return match ? match[1].toLowerCase() : null;
}

function commandAuthor(raw) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  const colon = text.lastIndexOf(':');
  const before = colon >= 0 ? text.slice(0, colon) : '';
  if (!before) return '';
  const cleaned = before
    .replace(/[「『][^」』]*[」』]/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(@[^)]+\)/g, ' ')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  // En algunos relays el nick contiene "|9"; el segmento más largo identifica
  // mejor al jugador que coger el último trozo numérico.
  const pieces = cleaned.split(/\s*\|\s*/).map(part => part.trim()).filter(Boolean);
  const chosen = pieces.sort((a, b) => b.length - a.length)[0] || cleaned;
  return cleanText(chosen, 64);
}

function systemEventFromText(raw) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  // Las líneas del chat de jugadores llevan "nick: mensaje"; los avisos del
  // sistema no. Así una frase del chat no se confunde con un evento manual.
  if (!text || text.includes(':') || PLAYER_CHAT_RE.test(text)) return null;

  const pauseRequest = /^\[PAUSA\]\s*(.+?)\s+pide pausa/i.exec(text);
  if (pauseRequest) return { type: 'pause', author: pauseRequest[1] };
  const pausedBy = /^(?:⏸️?\s*)?(?:game\s+)?paus(?:ed|ado)\s+(?:by|por)\s+(.+?)[.!]*$/i.exec(text);
  if (pausedBy) return { type: 'pause', author: pausedBy[1] };
  const pauseBy = /^(?:⏸️?\s*)?¡?(.+?)\s+paus[oó] (?:el juego|el partido|la partida)/i.exec(text);
  if (pauseBy) return { type: 'pause', author: pauseBy[1] };

  const stopBy = /^(?:🛑\s*)?¡?(.+?)\s+detuvo (?:el partido|la partida|el juego)/i.exec(text);
  if (stopBy) return { type: 'stop', author: stopBy[1] };
  const stopEn = /^(?:🛑\s*)?¡?(.+?)\s+stopped (?:the game|the match)/i.exec(text);
  if (stopEn) return { type: 'stop', author: stopEn[1] };

  const moveEs = /^(?:👥\s*)?(.+?)\s+movió a\s+(.+?)\s+a\s+(Equipo (?:Rojo|Azul)|ESPECTADOR|Espectador)(.*)$/i.exec(text);
  if (moveEs) return { type: 'change', author: moveEs[1], target: moveEs[2], team: moveEs[3] };
  const moveEn = /^(?:👥\s*)?(.+?)\s+moved\s+(.+?)\s+to\s+(Red|Blue|Spectators?)(.*)$/i.exec(text);
  if (moveEn) return { type: 'change', author: moveEn[1], target: moveEn[2], team: moveEn[3] };

  // En los replays recientes el bot anuncia el reinicio y el intercambio con
  // texto del sistema, no con el chat del jugador. La segunda línea
  // ("Equipos intercambiados.") confirma el swap; no debe contarse otra vez.
  const restartBy = /^(?:🔄\s*)?(.+?)\s+reinicia\s+el\s+juego[.!]*$/i.exec(text);
  if (restartBy) return { type: 'rr', author: restartBy[1] };
  const restartEn = /^(?:🔄\s*)?(.+?)\s+restarts?\s+the\s+game[.!]*$/i.exec(text);
  if (restartEn) return { type: 'rr', author: restartEn[1] };
  const swapBy = /^(?:🔁\s*)?(.+?)\s+intercambia\s+(?:los\s+)?equipos[.!…]*$/i.exec(text);
  if (swapBy) return { type: 'swap', author: swapBy[1] };
  const swapEn = /^(?:🔁\s*)?(.+?)\s+swaps?\s+teams[.!]*$/i.exec(text);
  if (swapEn) return { type: 'swap', author: swapEn[1] };

  return null;
}

export function parseLeagueCommand(raw, tick = 0) {
  const type = commandFromText(raw);
  if (type) {
    const text = String(raw || '').replace(/\r/g, '').trim();
    const colon = text.lastIndexOf(':');
    const content = (colon >= 0 ? text.slice(colon + 1) : text).trim();
    return {
      type,
      command: `!${type}`,
      tick: Number(tick) || 0,
      time: formatTick(tick),
      author: commandAuthor(raw),
      message: cleanText(content, 160)
    };
  }
  const system = systemEventFromText(raw);
  if (!system) return null;
  return {
    type: system.type,
    command: '',
    tick: Number(tick) || 0,
    time: formatTick(tick),
    author: cleanText(system.author, 64),
    target: cleanText(system.target || '', 64),
    team: cleanText(system.team || '', 32),
    message: cleanText(raw, 160)
  };
}

function captureSnapshot(match, tick, matchIndex) {
  if (!match) return null;
  return {
    tick: Number(tick) || 0,
    matchIndex,
    gameTicks: Number(match.gameTicks || 0),
    scoreRed: Number(match.scoreRed || 0),
    scoreBlue: Number(match.scoreBlue || 0),
    scoreAtStart: Array.isArray(match.scoreAtStart) ? [...match.scoreAtStart] : [0, 0],
    goalCount: (match.goals || []).length,
    shotCount: (match.shots || []).length,
    passCount: (match.passes || []).length,
    kickCount: (match.kicks || []).length,
    shotsRed: Number(match.shotsRed || 0),
    shotsBlue: Number(match.shotsBlue || 0),
    passesRed: Number(match.passesRed || 0),
    passesBlue: Number(match.passesBlue || 0),
    kicksRed: Number(match.kicksRed || 0),
    kicksBlue: Number(match.kicksBlue || 0),
    possRed: Number(match.possRed || 0),
    possBlue: Number(match.possBlue || 0),
    thirds: Array.isArray(match.thirds) ? [...match.thirds] : [0, 0, 0],
    player: (match.player || []).map(player => ({
      id: player.id,
      nick: player.nick,
      goals: Number(player.goals || 0),
      assists: Number(player.assists || 0),
      kicks: Number(player.kicks || 0)
    })),
    playerTime: (match.playerTime || []).map(entry => ({ ...entry }))
  };
}

export async function createLeagueTracker() {
  const commands = [];
  const matchStarts = [];
  // Un partido también puede terminar sin `!stop`: al cumplirse el tiempo de
  // juego el motor lo detiene y conserva el objeto hasta crear el siguiente.
  // Guardamos ese tick para reconocer los cambios de tiempo que ocurren entre
  // el final automático y el inicio del fragmento siguiente.
  const matchStops = [];
  const lastSeenTeams = new Map();
  // Equipos en el momento exacto en que termina cada partido. Evita que la
  // configuración del siguiente partido reetiquete a los jugadores del actual.
  const teamsAtStop = new Map();
  let room = null;
  let stats = null;
  let ended = false;

  // Usamos las estadísticas del propio motor a través de room.statsListener.
  // Crear otra instancia de createFootballStats() aquí reemplazaría el
  // statsListener de la sala y dejaría sin datos al análisis principal
  // (de ahí los nombres "Jugador N" y las tablas vacías en modo liga).
  function currentMatches() {
    try {
      return stats?.match || [];
    } catch {
      return [];
    }
  }

  function syncMatches(tick) {
    const matches = currentMatches();
    if (!matchStarts.length) matchStarts.push(0);
    while (matchStarts.length < matches.length) matchStarts.push(Math.max(0, Number(tick) || 0));
    while (matchStops.length < matches.length) matchStops.push(null);
    for (let i = 0; i < matches.length; i += 1) {
      if (matchStops[i] === null && matches[i]?.stopped) {
        matchStops[i] = Math.max(0, Number(tick) || 0);
      }
    }
  }

  function readTeams() {
    if (!room?.I) return;
    for (const player of room.I) {
      const team = player?.ea?.w;
      if (team !== 'Red' && team !== 'Blue') continue;
      const name = cleanText(player?.w, 80);
      if (name) lastSeenTeams.set(name, team);
    }
  }

  return {
    attach(currentRoom) {
      room = currentRoom;
      stats = currentRoom?.statsListener || null;
      syncMatches(0);
      readTeams();
    },
    onEvent(event, tick) {
      syncMatches(tick);
      readTeams();
      if (typeof event?.Tc !== 'string') return;
      const command = parseLeagueCommand(event.Tc, tick);
      if (!command) return;
      const matches = currentMatches();
      const matchIndex = Math.max(0, matches.length - 1);
      if (command.type === 'stop') teamsAtStop.set(matchIndex, new Map(lastSeenTeams));
      commands.push({
        ...command,
        matchIndex,
        snapshot: captureSnapshot(matches[matchIndex], tick, matchIndex)
      });
    },
    onTick(tick) {
      syncMatches(tick);
      readTeams();
    },
    detach() {
      ended = true;
      stats = null;
      room = null;
    },
    result() {
      // Las consultas posteriores a detach no deben sincronizar nada.
      if (!ended) syncMatches(0);
      return {
        commands,
        matchStarts: [...matchStarts],
        matchStops: [...matchStops],
        lastSeenTeams,
        teamsAtStop
      };
    }
  };
}

function nextCommandStart(matchStarts, command) {
  if (command.type !== 'rr' && command.type !== 'stop') return null;
  const next = matchStarts[command.matchIndex + 1];
  if (next === undefined) return null;
  return next > command.tick ? next : null;
}

const EVENT_ORDER = { rr: 0, stop: 1, pause: 2, change: 3, swap: 4 };
const isResetKind = type => type === 'rr' || type === 'stop';
const isSwapKind = type => type === 'swap';
const GROUP_MOVE_RE = /\(\s*\d+\s*(?:jugadores?|players?)\s*\)/i;

// Los movimientos masivos ("Equipo Azul (3 jugadores)") son un swap manual:
// el chat del bot emite dos líneas en el mismo tick, una por equipo. Se
// consolidan en una sola detección para no confundirlos con cambios de un
// jugador concreto, que se siguen listando pero no reinician estadísticas.
function prepareLeagueCommands(commands) {
  const prepared = [];
  for (const command of commands) {
    if (command.type === 'change' && GROUP_MOVE_RE.test(command.target || '')) {
      const swapped = { ...command, type: 'swap', command: '', target: 'Rojo ⇄ Azul', manual: true };
      const previous = prepared[prepared.length - 1];
      if (previous && previous.type === 'swap' && previous.manual && previous.tick === swapped.tick) {
        prepared[prepared.length - 1] = swapped;
      } else {
        prepared.push(swapped);
      }
    } else {
      prepared.push(command);
    }
  }
  return prepared;
}

function leagueGroupFor(selectedIndex, commands, matchStarts, goalTimes, matchStops = []) {
  // Un !swap hecho entre el final de un tiempo y el primer gol del siguiente
  // convierte ambos fragmentos en un solo partido. Además de los stop manuales
  // de liga, el motor puede cerrar un tiempo por límite de juego: en ese caso
  // el swap queda después del final automático y antes del siguiente inicio.
  // Esta reconstrucción se usa en ambos modos para no perder goles; Modo Liga
  // es el que además expone comandos, reinicios y decisiones de marcador.
  const group = [selectedIndex];
  let current = selectedIndex;
  while (current > 0) {
    const start = Number(matchStarts[current] ?? 0);
    const previousStart = Number(matchStarts[current - 1] ?? 0);

    // Cambio de tiempo con stop (manual o automático) y swap. Es la señal de
    // que dos fragmentos son las mitades del mismo partido, así que también se
    // reconoce en Modo Normal.
    const openingStop = [...commands].reverse().find(command => (
      command.type === 'stop'
      && command.matchIndex === current - 1
      && command.tick >= previousStart
      && command.tick < start
    ));
    if (openingStop) {
      const firstGoal = (goalTimes || [])
        .filter(stamp => stamp.match === current)
        .reduce((min, stamp) => Math.min(min, Number(stamp.replayTick ?? stamp.tick ?? Infinity)), Infinity);
      const nextStart = matchStarts[current + 1];
      const bridge = [...commands].reverse().find(command => (
        isSwapKind(command.type)
        && (command.snapshot?.matchIndex === current || command.snapshot?.matchIndex === current - 1)
        && command.tick > openingStop.tick
        && command.tick < firstGoal
        && (nextStart === undefined || command.tick < nextStart)
      ));
      if (!bridge) break;
      // Un !rr entre el stop y el swap reinicia el partido de verdad; no es
      // la misma historia y no debe mezclarse con el tiempo anterior.
      if (commands.some(command => (
        command.type === 'rr'
        && command.tick > openingStop.tick
        && command.tick <= bridge.tick
      ))) break;
      group.unshift(current - 1);
      current -= 1;
      continue;
    }

    // Los reinicios !rr pueden seguir jugándose como parte de la misma
    // repetición: si el fragmento anterior ya tenía goles, se conservan para
    // que el partido completo no pierda ese tramo. Modo Normal lo usa para
    // recuperar el resultado completo sin mostrar el panel de liga.
    const openingRestart = [...commands].reverse().find(command => (
      command.type === 'rr'
      && command.matchIndex === current - 1
      && command.tick >= previousStart
      && command.tick < start
    ));
    const previousScored = (goalTimes || []).some(stamp => stamp.match === current - 1);
    if (openingRestart && previousScored) {
      group.unshift(current - 1);
      current -= 1;
      continue;
    }
    if (openingRestart) break;

    // Final automático del tiempo anterior (por tiempo cumplido, límite de
    // goles o gol de oro) seguido de un swap antes de que empiece el siguiente
    // fragmento. Es el mismo patrón que un cambio de tiempo entre dos mitades.
    const previousStop = matchStops?.[current - 1];
    if (previousStop !== null && previousStop !== undefined && Number.isFinite(Number(previousStop))) {
      const stopTick = Number(previousStop);
      const bridge = [...commands].reverse().find(command => (
        isSwapKind(command.type)
        && command.tick > stopTick
        && command.tick < start
        && (command.snapshot?.matchIndex === current || command.snapshot?.matchIndex === current - 1)
      ));
      const previousHadGoals = (goalTimes || []).some(stamp => stamp.match === current - 1);
      // Evita arrastrar un calentamiento corto sin goles, pero sí permite un
      // primer tiempo 0-0 si duró lo suficiente para ser parte del partido.
      const previousLongEnough = stopTick - previousStart >= 5 * 60 * 60;
      const resetBetween = bridge && commands.some(command => (
        command.type === 'rr'
        && command.tick > stopTick
        && command.tick <= bridge.tick
      ));
      if (bridge && (previousHadGoals || previousLongEnough) && !resetBetween) {
        group.unshift(current - 1);
        current -= 1;
        continue;
      }
    }
    break;
  }
  return group;
}

function leagueGroupRange(group, commands, matchStarts, totalTicks) {
  const first = group[0];
  const last = group[group.length - 1];
  const start = Number(matchStarts[first] ?? 0);
  const lastStart = Number(matchStarts[last] ?? 0);
  const nextStart = matchStarts[last + 1];
  const endStop = [...commands].reverse().find(command => (
    command.type === 'stop'
    && command.matchIndex === last
    && command.tick >= lastStart
    && (nextStart === undefined || command.tick < nextStart)
  ));
  const end = endStop
    ? endStop.tick
    : (nextStart !== undefined ? Math.min(totalTicks || nextStart - 1, nextStart - 1) : (totalTicks || Infinity));
  const swaps = commands.filter(command => (
    isSwapKind(command.type)
    && command.tick >= start
    && command.tick <= end
  ));
  return { start, end, swaps };
}

function matchEndFor(matchIndex, commands, matchStarts, matchStops, totalTicks) {
  const start = Number(matchStarts[matchIndex] ?? 0);
  const nextStart = matchStarts[matchIndex + 1];
  const explicitStop = [...commands].reverse().find(command => (
    command.type === 'stop'
    && command.matchIndex === matchIndex
    && command.tick >= start
    && (nextStart === undefined || command.tick < nextStart)
  ));
  if (explicitStop) return explicitStop.tick;
  const automaticStop = matchStops?.[matchIndex];
  if (automaticStop !== null && automaticStop !== undefined && Number.isFinite(Number(automaticStop))) {
    return Number(automaticStop);
  }
  if (nextStart !== undefined) {
    return Math.max(start, Math.min(totalTicks || nextStart - 1, nextStart - 1));
  }
  return Number(totalTicks || start);
}

export function collectLeagueInfo(tracker, {
  selectedIndex,
  totalTicks = 0,
  goalTimes = []
} = {}) {
  const result = tracker?.result?.();
  if (!result) return { events: [], swap: null, teamByName: new Map(), matchStarts: [], commands: [], group: [], swaps: [], groupEnds: [], scoreSwaps: [] };
  const { matchStarts, matchStops, lastSeenTeams, teamsAtStop } = result;
  const commands = prepareLeagueCommands(result.commands || []);
  const selectedStart = Number(matchStarts[selectedIndex] ?? 0);
  const selectedEnd = Number(totalTicks || 0);
  const nextStart = matchStarts[selectedIndex + 1];

  const mapEvent = command => ({
    type: command.type,
    command: command.command,
    tick: command.tick,
    time: command.time,
    author: command.author,
    target: command.target || '',
    team: command.team || '',
    message: command.message,
    matchIndex: command.matchIndex,
    resets: isResetKind(command.type) ? Boolean(nextCommandStart(matchStarts, command)) : false
  });

  // El !rr (o un stop manual) que abre el segmento seleccionado puede pertenecer
  // al partido anterior: su chat ocurre un instante antes de que el motor cree
  // el nuevo partido. También hay cambios de plantilla hechos tras el stop y
  // antes del nuevo inicio; pertenecen al partido que está por empezar.
  const openingReset = [...commands].reverse().find(command => (
    isResetKind(command.type)
    && command.matchIndex === selectedIndex - 1
    && command.tick < selectedStart
    && selectedIndex > 0
  ));
  const effectiveStart = openingReset ? openingReset.tick : selectedStart;

  // Un stop dentro del partido marca su final real. Los movimientos de
  // jugadores posteriores a ese stop son preparación del siguiente partido,
  // no un swap del partido analizado.
  const endStop = commands
    .filter(command => (
      command.type === 'stop'
      && command.matchIndex === selectedIndex
      && command.tick >= selectedStart
      && (nextStart === undefined || command.tick < nextStart)
    ))
    .sort((a, b) => a.tick - b.tick)
    .at(-1) || null;
  const effectiveEnd = endStop
    ? endStop.tick
    : (nextStart !== undefined ? Math.min(selectedEnd || nextStart - 1, nextStart - 1) : selectedEnd);
  const inSelected = commands.filter(command => (
    command.tick >= effectiveStart && command.tick <= effectiveEnd
  ));

  // Se listan todas las detecciones de la repetición; `selected` marca las que
  // pertenecen al partido que se está analizando.
  const events = commands.map(command => {
    const item = mapEvent(command);
    if (isResetKind(command.type)) {
      const resetStarts = matchStarts[command.matchIndex + 1];
      if (resetStarts !== undefined && resetStarts > command.tick) item.resets = true;
    }
    item.selected = command.tick >= effectiveStart && command.tick <= effectiveEnd;
    if (command === openingReset) {
      item.resets = true;
      item.startsMatch = true;
    }
    return item;
  });
  events.sort((a, b) => a.tick - b.tick || (EVENT_ORDER[a.type] ?? 9) - (EVENT_ORDER[b.type] ?? 9));

  // Solo un swap real (comando o intercambio masivo) reinicia estadísticas.
  // El snapshot debe ser del mismo partido seleccionado; si el swap ocurrió
  // antes de que empezara, el partido ya arranca con estadísticas limpias.
  const swapCommand = inSelected
    .filter(command => isSwapKind(command.type) && command.snapshot?.matchIndex === selectedIndex)
    .at(-1) || null;
  const teamSource = teamsAtStop?.get?.(selectedIndex) || lastSeenTeams;
  const teamByName = new Map();
  for (const [name, team] of teamSource) {
    if (team === 'Red' || team === 'Blue') teamByName.set(name, team);
  }

  const group = leagueGroupFor(selectedIndex, commands, matchStarts, goalTimes, matchStops);
  const range = leagueGroupRange(group, commands, matchStarts, totalTicks);
  const groupEnds = group.map(matchIndex => (
    matchEndFor(matchIndex, commands, matchStarts, matchStops, totalTicks)
  ));
  // Un !swap escrito con el partido ya en juego cambia de equipo al jugador,
  // pero no reetiqueta los goles ya marcados ni el marcador de la repetición.
  // Los intercambios hechos antes de que arranque el juego (snapshot con
  // gameTicks <= 0) actúan como cambio de orientación. Ahora también contamos
  // los que ocurren después de que termina un tiempo y antes de que empiece el
  // siguiente: al cerrarse el juego el snapshot conserva el tiempo anterior.
  const openingSwaps = range.swaps.filter(command => {
    const gameTicks = Number(command.snapshot?.gameTicks);
    return Boolean(command.snapshot) && !(gameTicks > 0);
  });
  const boundarySwaps = [];
  for (let ordinal = 0; ordinal < group.length - 1; ordinal += 1) {
    const previousEnd = Number(groupEnds[ordinal]);
    const nextStart = Number(matchStarts[group[ordinal + 1]] ?? 0);
    for (const command of range.swaps) {
      if (isSwapKind(command.type) && command.tick > previousEnd && command.tick < nextStart) {
        boundarySwaps.push(command);
      }
    }
  }
  const scoreSwaps = [...new Set([...openingSwaps, ...boundarySwaps])]
    .sort((a, b) => a.tick - b.tick);
  // El swap que abre el segundo tiempo puede haberse escrito antes de que el
  // motor cree ese fragmento. En ese caso su snapshot pertenece al tiempo
  // anterior, así que preferimos el último swap real del grupo.
  const reportSwap = [...scoreSwaps].reverse().find(command => command.snapshot)
    || (swapCommand && Number(swapCommand.snapshot?.gameTicks || 0) <= 0 ? swapCommand : null);
  // Para la pregunta ¿cambiar marcadores? cualquier swap del partido sirve,
  // aunque haya ocurrido a mitad de juego. El informe por defecto conserva los
  // totales del partido; la vista alternativa solo se usa si el usuario acepta.
  const resetSwap = reportSwap
    || [...range.swaps].reverse().find(command => command.snapshot)
    || swapCommand
    || null;
  // El informe combinado abarca todo el grupo, así que el visor debe conocer
  // también los comandos del tiempo anterior al stop.
  for (const item of events) {
    if (item.tick >= range.start && item.tick <= range.end) item.selected = true;
  }

  return {
    events,
    swap: reportSwap ? {
      type: reportSwap.type,
      command: reportSwap.command,
      tick: reportSwap.tick,
      time: reportSwap.time,
      author: reportSwap.author,
      target: reportSwap.target || '',
      snapshot: reportSwap.snapshot
    } : null,
    teamByName,
    matchStarts: [...matchStarts],
    matchStops: [...(matchStops || [])],
    commands,
    group,
    groupStart: range.start,
    groupEnd: range.end,
    groupEnds,
    swaps: range.swaps,
    scoreSwaps,
    openingReset,
    resetSwap
  };
}

function delta(finalValue, beforeValue) {
  return Math.max(0, Number(finalValue || 0) - Number(beforeValue || 0));
}

function playerTimeKey(entry) {
  return `${entry.nick || ''}|${entry.team || ''}|${entry.from ?? ''}`;
}

export function buildSegmentMatch(finalMatch, snapshot, teamByName) {
  if (!finalMatch || !snapshot) return null;
  const match = { ...finalMatch };
  const playerBefore = new Map((snapshot.player || []).map(player => [player.id, player]));
  const playerBeforeByName = new Map((snapshot.player || []).map(player => [player.nick, player]));
  const timeBefore = new Map((snapshot.playerTime || []).map(entry => [playerTimeKey(entry), entry]));

  match.gameTicks = delta(finalMatch.gameTicks, snapshot.gameTicks);
  match.scoreRed = delta(finalMatch.scoreRed, snapshot.scoreRed);
  match.scoreBlue = delta(finalMatch.scoreBlue, snapshot.scoreBlue);
  match.scoreAtStart = [0, 0];
  match.goals = (finalMatch.goals || []).slice(snapshot.goalCount || 0).map(goal => {
    const current = Array.isArray(goal.currentScore)
      ? [Math.max(0, Number(goal.currentScore[0] || 0) - Number(snapshot.scoreRed || 0)),
        Math.max(0, Number(goal.currentScore[1] || 0) - Number(snapshot.scoreBlue || 0))]
      : goal.currentScore;
    return { ...goal, currentScore: current };
  });
  match.shots = (finalMatch.shots || []).slice(snapshot.shotCount || 0);
  match.passes = (finalMatch.passes || []).slice(snapshot.passCount || 0);
  match.kicks = (finalMatch.kicks || []).slice(snapshot.kickCount || 0);
  match.shotsRed = delta(finalMatch.shotsRed, snapshot.shotsRed);
  match.shotsBlue = delta(finalMatch.shotsBlue, snapshot.shotsBlue);
  match.passesRed = delta(finalMatch.passesRed, snapshot.passesRed);
  match.passesBlue = delta(finalMatch.passesBlue, snapshot.passesBlue);
  match.kicksRed = delta(finalMatch.kicksRed, snapshot.kicksRed);
  match.kicksBlue = delta(finalMatch.kicksBlue, snapshot.kicksBlue);
  match.possRed = delta(finalMatch.possRed, snapshot.possRed);
  match.possBlue = delta(finalMatch.possBlue, snapshot.possBlue);
  match.thirds = (finalMatch.thirds || [0, 0, 0]).map((value, index) => delta(value, snapshot.thirds?.[index] || 0));
  match.player = (finalMatch.player || []).map(player => {
    const before = playerBefore.get(player.id)
      || (player.id === undefined ? playerBeforeByName.get(player.nick) : null);
    return {
      ...player,
      goals: delta(player.goals, before?.goals),
      assists: delta(player.assists, before?.assists),
      kicks: delta(player.kicks, before?.kicks)
    };
  });
  match.playerTime = (finalMatch.playerTime || []).map(entry => {
    const before = timeBefore.get(playerTimeKey(entry));
    const ticks = delta(entry.ticks, before?.ticks);
    if (ticks <= 0) return null;
    return {
      ...entry,
      ticks,
      from: Math.max(0, Number(entry.from || 0) - Number(snapshot.gameTicks || 0)),
      to: Math.max(0, Number(entry.to || 0) - Number(snapshot.gameTicks || 0))
    };
  }).filter(Boolean);

  const redNames = [];
  const blueNames = [];
  if (teamByName instanceof Map && teamByName.size) {
    for (const [name, team] of teamByName) {
      if (team === 'Red') redNames.push(name);
      else if (team === 'Blue') blueNames.push(name);
    }
    match.redTeam = redNames;
    match.blueTeam = blueNames;
  }
  return match;
}

// Recorta el análisis a partir del snapshot del tick indicado (lag test).
// Los partidos anteriores al corte quedan en cero, el partido que estaba en
// juego conserva solo lo ocurrido después y los partidos posteriores se
// mantienen completos. Los goles se renumeran para que el visor y el informe
// sigan apuntando al mismo evento.
export function trimLeagueAnalysis({ matches = [], goalTimes = [], snapshot } = {}) {
  if (!snapshot || !Array.isArray(snapshot.matches)) return { matches, goalTimes };
  const beforeMatches = snapshot.matches || [];
  // El snapshot del analizador es una copia del partido en curso, no el
  // snapshot del tracker: no trae goalCount/shotCount/etc. Se derivan aquí
  // para que buildSegmentMatch recorte también los goles y no solo el marcador.
  const withCounts = before => ({
    ...before,
    goalCount: Number(before?.goalCount ?? (before?.goals || []).length) || 0,
    shotCount: Number(before?.shotCount ?? (before?.shots || []).length) || 0,
    passCount: Number(before?.passCount ?? (before?.passes || []).length) || 0,
    kickCount: Number(before?.kickCount ?? (before?.kicks || []).length) || 0
  });
  const forMatches = (matches || []).map((match, index) => {
    const before = beforeMatches[index];
    if (!before) return match;
    return buildSegmentMatch(match, withCounts(before), null);
  });
  const removedByMatch = new Map();
  (matches || []).forEach((match, index) => {
    const before = beforeMatches[index];
    if (!before) return;
    removedByMatch.set(index, withCounts(before).goalCount);
  });
  const forGoalTimes = (goalTimes || []).map(stamp => {
    const removed = removedByMatch.get(stamp.match) || 0;
    if (!removed) return { ...stamp };
    if (Number(stamp.goal) < removed) return null;
    return { ...stamp, goal: Number(stamp.goal) - removed };
  }).filter(Boolean);
  return { matches: forMatches, goalTimes: forGoalTimes };
}

const oppositeTeam = team => (team === 'Red' ? 'Blue' : team === 'Blue' ? 'Red' : team);

// Construye un solo partido con todos los goles de todos los tiempos del grupo.
// `targetParity` 0 conserva la orientación inicial; 1 representa la orientación
// final tras los swaps. Los goles se reetiquetan según el número de swaps que
// había ocurrido en el tick en que se marcaron, así ninguno se pierde ni se
// cuenta dos veces aunque el intercambio ocurra a mitad de un tiempo.
export function buildCombinedLeagueMatch({
  matches, group, goalTimes = [], swaps = [], targetParity = 0,
  matchEnds = [], finalTeamByName = new Map()
} = {}) {
  if (!Array.isArray(matches) || !Array.isArray(group) || !group.length) return null;

  const swapsSorted = [...swaps].sort((a, b) => a.tick - b.tick);
  const stampByKey = new Map();
  for (const stamp of goalTimes || []) {
    const key = `${stamp.match}:${stamp.goal}`;
    if (!stampByKey.has(key)) stampByKey.set(key, stamp);
  }

  const finalParity = swapsSorted.length % 2;
  const invertTeamLabels = targetParity !== finalParity;
  const teamByName = new Map();
  for (const [name, team] of finalTeamByName || []) {
    if (team === 'Red' || team === 'Blue') {
      teamByName.set(name, invertTeamLabels ? oppositeTeam(team) : team);
    }
  }
  const redTeam = [];
  const blueTeam = [];
  for (const [name, team] of teamByName) {
    if (team === 'Red') redTeam.push(name);
    else if (team === 'Blue') blueTeam.push(name);
  }

  const combined = {
    gameTicks: 0,
    scoreAtStart: [0, 0],
    scoreRed: 0,
    scoreBlue: 0,
    goals: [],
    shots: [],
    passes: [],
    kicks: [],
    shotsRed: 0,
    shotsBlue: 0,
    passesRed: 0,
    passesBlue: 0,
    kicksRed: 0,
    kicksBlue: 0,
    possRed: 0,
    possBlue: 0,
    thirds: [0, 0, 0],
    player: [],
    playerTime: [],
    redTeam,
    blueTeam
  };

  const playerMap = new Map();
  const syntheticGoalTimes = [];
  let runningRed = 0;
  let runningBlue = 0;
  let globalGoal = 0;

  group.forEach((matchIndex, ordinal) => {
    const match = matches[matchIndex];
    if (!match) return;
    const matchEnd = Number(matchEnds[ordinal] ?? matchEnds[matchEnds.length - 1] ?? Infinity);
    const matchParity = swapsSorted.filter(swap => swap.tick <= matchEnd).length % 2;
    const flipMatch = matchParity !== targetParity;

    combined.gameTicks += Number(match.gameTicks || 0);
    combined.shots.push(...(match.shots || []));
    combined.passes.push(...(match.passes || []));
    combined.kicks.push(...(match.kicks || []));
    for (const [redKey, blueKey] of [
      ['shotsRed', 'shotsBlue'],
      ['passesRed', 'passesBlue'],
      ['kicksRed', 'kicksBlue'],
      ['possRed', 'possBlue']
    ]) {
      combined[redKey] += Number((flipMatch ? match[blueKey] : match[redKey]) || 0);
      combined[blueKey] += Number((flipMatch ? match[redKey] : match[blueKey]) || 0);
    }
    const thirds = Array.isArray(match.thirds) ? match.thirds : [0, 0, 0];
    const orientedThirds = flipMatch ? [thirds[2], thirds[1], thirds[0]] : thirds;
    combined.thirds = combined.thirds.map((value, index) => value + Number(orientedThirds[index] || 0));

    for (const player of match.player || []) {
      const key = player.id ?? player.nick;
      if (!playerMap.has(key)) {
        playerMap.set(key, {
          id: player.id,
          nick: player.nick,
          goals: 0,
          assists: 0,
          kicks: 0
        });
      }
      const target = playerMap.get(key);
      target.goals += Number(player.goals || 0);
      target.assists += Number(player.assists || 0);
      target.kicks += Number(player.kicks || 0);
    }
    combined.playerTime.push(...(match.playerTime || []));

    (match.goals || []).forEach((goal, goalIndex) => {
      const stamp = stampByKey.get(`${matchIndex}:${goalIndex}`) || null;
      const goalTick = Number(stamp?.replayTick ?? stamp?.tick ?? matchEnd);
      const goalParity = swapsSorted.filter(swap => swap.tick <= goalTick).length % 2;
      const rawTeam = goal.for;
      const team = goalParity === targetParity ? rawTeam : oppositeTeam(rawTeam);
      if (team === 'Red') runningRed += 1;
      else if (team === 'Blue') runningBlue += 1;

      const orientedGoal = {
        ...goal,
        for: team,
        currentScore: [runningRed, runningBlue]
      };
      combined.goals.push(orientedGoal);

      let time = stamp?.time || '--:--';
      if (group.length > 1 && stamp?.time) time = `${ordinal + 1}T ${stamp.time}`;
      syntheticGoalTimes.push({
        ...(stamp || {}),
        match: group[group.length - 1],
        goal: globalGoal,
        ...(stamp ? { time } : {})
      });
      globalGoal += 1;
    });
  });

  combined.scoreRed = runningRed;
  combined.scoreBlue = runningBlue;
  combined.player = [...playerMap.values()];
  return { match: combined, goalTimes: syntheticGoalTimes, teamByName };
}
