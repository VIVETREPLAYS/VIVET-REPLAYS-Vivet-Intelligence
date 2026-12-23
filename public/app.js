const $ = (id) => document.getElementById(id);
const I18N = window.VIVET_I18N;
const t = (key, vars) => I18N.t(key, vars);
const fileInput = $('replayFile');
const dropzone = $('dropzone');
const reviewBtn = $('reviewBtn');
const loadingScreen = $('loadingScreen');
const fileName = $('fileName');
const dropzoneTitle = $('dropzoneTitle');
const dropzoneCopy = $('dropzoneCopy');
const fileCard = $('fileCard');
const fileCardName = $('fileCardName');
const fileCardMeta = $('fileCardMeta');
const fileBadge = $('fileBadge');
const clearFileBtn = $('clearFile');
const actionCopy = $('actionCopy');
const savedReplayBar = $('savedReplayBar');
const savedReplayName = $('savedReplayName');
const teamCustomizer = $('teamCustomizer');
const teamCustomizerError = $('teamCustomizerError');
const redTeamNameInput = $('redTeamName');
const blueTeamNameInput = $('blueTeamName');
const teamLogos = { red: '', blue: '' };
const logoBusy = { red: false, blue: false };
const logoJobs = { red: 0, blue: 0 };
const modeOptions = Array.from(document.querySelectorAll('.mode-option'));
const modeNote = $('modeNote');
const pubModeInput = document.getElementById('analysisModePub');
let selectedFile = null;
let lastReport = null;
let lastViewer = null;
let lastShareId = '';
let lastSavedMatchId = '';
let leagueMode = true;
let pubMode = false;
let lagTestResolver = null;
let progressTimer = null;
const API = '/api/replays/analyze';
const SAVE_CLIENT_API = '/api/matches/save-client-analysis';
const MAX_LOGO_INPUT = 12 * 1024 * 1024;
const MAX_LOGO_CHARS = 218000;
const STAT_KEY_MAP = {
  goals: 'stats.goals',
  shots: 'stats.shotsOnTarget',
  passes: 'stats.passes',
  kicks: 'stats.kicks',
  possession: 'stats.possession',
  territory: 'stats.territory',
  conversion: 'stats.conversion'
};

/* Tema claro/oscuro persistente. El tema original (oscuro) es el predeterminado. */
const THEME_KEY = 'vivet:theme';
const themeToggle = $('themeToggle');
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function updateThemeToggle() {
  if (!themeToggle) return;
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  const label = t(next === 'light' ? 'theme.toLight' : 'theme.toDark');
  themeToggle.setAttribute('aria-label', label);
  themeToggle.setAttribute('title', label);
  themeToggle.dataset.nextTheme = next;
}

function applyTheme(theme, { persist = false } = {}) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = resolved;
  if (themeColorMeta) themeColorMeta.setAttribute('content', resolved === 'light' ? '#e9eff6' : '#050d19');
  updateThemeToggle();
  if (persist) {
    try { localStorage.setItem(THEME_KEY, resolved); } catch { /* almacenamiento no disponible */ }
  }
}

applyTheme(currentTheme());

/* La franja de Discord permanece sticky en la portada y solo se retira
   mientras el usuario tiene una repetición abierta. */
function setReplayViewActive(active) {
  document.body.classList.toggle('has-active-replay', Boolean(active));
}

document.addEventListener('click', event => {
  const homeLink = event.target.closest?.('a[href="#top"], a[href="/"]');
  if (homeLink) setReplayViewActive(false);
});

if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    applyTheme(currentTheme() === 'light' ? 'dark' : 'light', { persist: true });
  });
}
document.addEventListener('vivet:language', updateThemeToggle);

/* El alto real de la cabecera cambia con el idioma, el nombre de usuario y el
   ancho disponible. Lo exponemos como variable CSS para que los anclajes del
   menú nunca dejen el título de una sección debajo de la cabecera. */
const topbarElement = document.querySelector('.topbar');
function updateHeaderOffset() {
  if (!topbarElement) return;
  document.documentElement.style.setProperty('--header-offset', `${Math.round(topbarElement.getBoundingClientRect().height)}px`);
}
if (topbarElement) {
  updateHeaderOffset();
  window.addEventListener('resize', updateHeaderOffset);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateHeaderOffset).observe(topbarElement);
}

function setLoadingProgress(value) {
  const n = Math.max(0, Math.min(100, value));
  $('loadingProgress').style.width = `${n}%`;
  $('loadingPercent').textContent = `${String(Math.round(n)).padStart(2, '0')}%`;
  const stage = $('loadingStage');
  if (stage) {
    const key = n >= 100 ? 'loading.stageReady'
      : n >= 78 ? 'loading.stagePrepare'
        : n >= 50 ? 'loading.stageStats'
          : n >= 24 ? 'loading.stageSimulate'
            : 'loading.stageRead';
    stage.textContent = t(key);
    if (loadingScreen) loadingScreen.dataset.stage = String(n);
  }
}

function showError(message) {
  $('errorMessage').textContent = message;
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    throw new Error(t('error.badResponse', { status: response.status }));
  }
}

// El servidor es la única vía para los replays antiguos .hbr. Los .hbr2
// siempre se procesan en el navegador con el Web Worker.
function startServerProgress() {
  setLoadingProgress(3);
  let progress = 3;
  clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    progress = Math.min(92, progress + (progress < 35 ? 3 : 1));
    setLoadingProgress(progress);
  }, 420);
}

async function analyzeOnServer({ file, teamIdentity, leagueMode: isLeague, pubMode: isPub, lagTest }) {
  const form = new FormData();
  form.append('file', file);
  form.append('redName', teamIdentity.redName || '');
  form.append('blueName', teamIdentity.blueName || '');
  form.append('leagueMode', isLeague ? '1' : '0');
  form.append('pubMode', (isPub || Boolean(pubModeInput?.checked)) ? '1' : '0');
  form.append('lagTest', lagTest);
  if (teamIdentity.redLogo) form.append('redLogo', teamIdentity.redLogo);
  if (teamIdentity.blueLogo) form.append('blueLogo', teamIdentity.blueLogo);
  const response = await fetch(API, { method: 'POST', body: form, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
  const payload = await readJsonResponse(response);
  if (!response.ok) throw new Error(I18N.apiError(payload, 'error.generic'));
  if (!payload.ok || !payload.report) throw new Error(t('error.invalidReport'));
  return payload;
}

// La sesión se consulta al cargar la página. Si el análisis termina antes de
// que esa consulta responda, se espera brevemente para no perder el guardado.
function waitForAuthUser() {
  if (window.VIVET_AUTH?.ready) return Promise.resolve(window.VIVET_AUTH.user || null);
  return new Promise(resolve => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener('vivet:auth', done);
      resolve(window.VIVET_AUTH?.user || null);
    };
    timer = setTimeout(done, 3000);
    document.addEventListener('vivet:auth', done);
  });
}

async function postClientSave(api, payload, tooLargeKey) {
  const prepared = window.VIVET_CLIENT_ANALYSIS.prepareSavePayload(payload);
  if (prepared.tooLarge) {
    const error = new Error(t(tooLargeKey));
    error.code = tooLargeKey.replace(/^api\./, '');
    throw error;
  }
  const response = await fetch(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'same-origin',
    body: prepared.serialized
  });
  const data = await readJsonResponse(response);
  if (!response.ok || !data?.ok) {
    const error = new Error(I18N.apiError(data, 'error.generic'));
    error.code = data?.error || 'save_failed';
    throw error;
  }
  return data;
}

// Mis Partidos es el único historial: solo las cuentas con sesión guardan una
// copia privada de la repetición. Los invitados pueden analizar y ver, pero
// no se publica nada en una galería comunitaria.
async function saveClientAnalysis(payload) {
  if (!window.VIVET_AUTH?.user) return false;
  const data = await postClientSave(SAVE_CLIENT_API, payload, 'api.client_result_too_large');
  return Boolean(data.matchSaved);
}

function showTeamError(message) {
  if (teamCustomizerError) teamCustomizerError.textContent = message || '';
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Misma prioridad y mismo reloj que goalClockLabel() en viewer.js. Así la
// cronología de goles del informe, el texto copiado y el marcador del visor
// muestran siempre exactamente el mismo minuto y segundo.
function padGoalClock(value) {
  const text = String(value ?? '').trim();
  const match = /^(\d+):(\d{2})$/.exec(text);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : text;
}

function formatGoalDuration(seconds) {
  return padGoalClock(formatDuration(seconds));
}

function goalClockLabel(event) {
  if (!event) return '--:--';
  const time = typeof event.time === 'string' ? event.time.trim() : '';
  if (time && time !== '--:--') return padGoalClock(time);
  const hasTimeSec = event.timeSec !== null && event.timeSec !== undefined && event.timeSec !== '';
  const timeSec = Number(event.timeSec);
  if (hasTimeSec && Number.isFinite(timeSec) && timeSec >= 0) return formatGoalDuration(timeSec);
  const hasGameClockSec = event.gameClockSec !== null && event.gameClockSec !== undefined && event.gameClockSec !== '';
  const gameClockSec = Number(event.gameClockSec);
  if (hasGameClockSec && Number.isFinite(gameClockSec) && gameClockSec >= 0) return formatGoalDuration(gameClockSec);
  const hasGameTicks = event.gameTicks !== null && event.gameTicks !== undefined && event.gameTicks !== '';
  const gameTicks = Number(event.gameTicks);
  if (hasGameTicks && Number.isFinite(gameTicks) && gameTicks >= 0) return formatGoalDuration(gameTicks / 60);
  const hasTick = event.tick !== null && event.tick !== undefined && event.tick !== '';
  const tick = Number(event.tick);
  if (hasTick && Number.isFinite(tick) && tick >= 0) return formatGoalDuration(tick / 60);
  return '--:--';
}

let copyStatsTimer = null;
let copyStatsBusy = false;

function resetCopyStatsFeedback() {
  if (copyStatsTimer) {
    clearTimeout(copyStatsTimer);
    copyStatsTimer = null;
  }
  const button = $('copyStatsBtn');
  const status = $('copyStatsStatus');
  button?.classList.remove('is-copied', 'is-error');
  const icon = button?.querySelector('.report-copy-icon');
  if (icon) icon.textContent = '⧉';
  if (status) {
    status.textContent = '';
    status.classList.remove('is-error');
  }
}

function showCopyStatsFeedback(copied) {
  if (copyStatsTimer) clearTimeout(copyStatsTimer);
  const button = $('copyStatsBtn');
  const status = $('copyStatsStatus');
  button?.classList.toggle('is-copied', copied);
  button?.classList.toggle('is-error', !copied);
  const icon = button?.querySelector('.report-copy-icon');
  if (icon) icon.textContent = copied ? '✓' : '!';
  if (status) {
    status.textContent = t(copied ? 'report.copyStatsDone' : 'report.copyStatsError');
    status.classList.toggle('is-error', !copied);
  }
  copyStatsTimer = window.setTimeout(resetCopyStatsFeedback, 2800);
}

async function writeTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Algunos navegadores bloquean el portapapeles; se intenta el método clásico.
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.append(area);
  const selection = window.getSelection();
  const previousRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
  let copied = false;
  try {
    area.select();
    area.setSelectionRange(0, area.value.length);
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  if (selection && previousRange) {
    selection.removeAllRanges();
    selection.addRange(previousRange);
  }
  return copied;
}

function buildMatchStatsText(data) {
  if (!data?.match) return '';
  const match = data.match;
  const redName = I18N.teamName('red', data);
  const blueName = I18N.teamName('blue', data);
  const redScore = Number(match.redScore) || 0;
  const blueScore = Number(match.blueScore) || 0;
  // Discord permite 2,000 caracteres por mensaje; 1,590 deja margen para
  // espacios, emojis y diferencias al pegar el Markdown.
  const summaryLimit = 1590;
  const fallbackPlayer = t('player.defaultName') || 'Jugador';
  const teamKey = value => {
    const key = String(value || '').toLowerCase();
    return key === 'red' || key === 'blue' ? key : '';
  };

  // Primer gol recibido por cada equipo en cada tiempo. La fila 🧤 muestra
  // cuándo se abrió la portería; si no hubo gol en contra, muestra ❌.
  const firstGoalAgainst = {
    red: { '1T': null, '2T': null },
    blue: { '1T': null, '2T': null }
  };
  const clockSeconds = value => {
    const parts = /^(\d+):(\d{2})$/.exec(String(value || ''));
    return parts ? Number(parts[1]) * 60 + Number(parts[2]) : Infinity;
  };
  const goalHalf = event => {
    const label = goalClockLabel(event);
    const prefixed = /^([12])T\s+(.+)$/i.exec(label);
    const clockText = prefixed ? prefixed[2].trim() : label.trim();
    const clock = clockText && clockText !== '--:--' ? padGoalClock(clockText) : '';
    const fallbackHalf = (Number(match.part) || 1) > 1 ? '2T' : '1T';
    return {
      half: prefixed ? `${prefixed[1]}T` : fallbackHalf,
      clock,
      seconds: clock ? clockSeconds(clock) : Infinity
    };
  };
  const addGoalAgainst = (team, event) => {
    const { half, clock, seconds } = goalHalf(event);
    const current = firstGoalAgainst[team]?.[half];
    if (!current) {
      firstGoalAgainst[team][half] = { clock, seconds };
    } else if (seconds < current.seconds) {
      current.clock = clock;
      current.seconds = seconds;
    }
  };

  const scorers = { red: new Map(), blue: new Map() };
  const assisters = { red: new Map(), blue: new Map() };
  const ownGoals = { red: new Map(), blue: new Map() };
  const add = (map, name, amount = 1) => {
    const clean = String(name || '').trim() || fallbackPlayer;
    map.set(clean, (map.get(clean) || 0) + amount);
  };
  (Array.isArray(data.events) ? data.events : []).forEach(event => {
    if (!event) return;
    const team = teamKey(event.team);
    if (!team) return;
    const opponent = team === 'red' ? 'blue' : 'red';
    addGoalAgainst(opponent, event);
    if (event.ownGoal) {
      // El campo `team` es el equipo que recibe el gol; el autogol lo cometió
      // el equipo contrario y se lista en su propia sección OGS.
      add(ownGoals[opponent], event.player);
      return;
    }
    add(scorers[team], event.player);
    if (event.assist) add(assisters[team], event.assist);
  });

  const grouped = map => Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es', { sensitivity: 'base' }))
    .map(([name, count]) => `${name} x${count}`);
  const lists = {
    goalsRed: grouped(scorers.red),
    goalsBlue: grouped(scorers.blue),
    assistsRed: grouped(assisters.red),
    assistsBlue: grouped(assisters.blue),
    ogsRed: grouped(ownGoals.red),
    ogsBlue: grouped(ownGoals.blue)
  };
  const limits = Object.fromEntries(Object.entries(lists).map(([key, entries]) => [key, entries.length]));

  const incidentKeys = {
    rr: 'Reinicio de partido',
    swap: 'Cambio de equipo',
    pause: 'Pausa manual',
    stop: 'Partido detenido',
    change: 'Cambio de jugador'
  };
  const incidents = (Array.isArray(data.league?.events) ? data.league.events : [])
    .filter(event => event && event.selected !== false && !event.startsMatch && incidentKeys[event.type])
    .map(event => {
      const time = goalClockLabel(event);
      const meta = [];
      if (event.target) meta.push(event.target);
      if (event.author) meta.push(`por ${event.author}`);
      return `${time !== '--:--' ? `${time} — ` : ''}${incidentKeys[event.type]}${meta.length ? ` (${meta.join(' · ')})` : ''}`;
    });
  let incidentLimit = incidents.length;

  // Usa la URL pública de la repetición cuando existe; si no, la página actual.
  const currentUrl = window.location.href;
  const explicitShare = [
    data.share?.url,
    data.shareUrl,
    match.shareUrl,
    match.publicUrl
  ].map(value => String(value || '').trim()).find(Boolean) || '';
  let sharedUrl = '';
  if (/^\/r\//i.test(window.location.pathname)) {
    sharedUrl = currentUrl;
  } else if (explicitShare) {
    try {
      const parsed = new URL(explicitShare, window.location.origin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') sharedUrl = parsed.href;
    } catch { /* URL no válida: se usa la página actual */ }
  } else {
    const shareId = String(match.shareId || lastShareId || '').trim();
    if (/^[a-f0-9]{32}$/i.test(shareId)) {
      sharedUrl = `${window.location.origin}/r/${shareId}`;
    }
  }
  if (!sharedUrl) sharedUrl = currentUrl;

  const goalkeeperName = (team, half) => {
    const source = data.goalkeepers || data.match?.goalkeepers || {};
    const teamData = source[team] || source[`${team.charAt(0).toUpperCase()}${team.slice(1)}`] || {};
    const value = teamData[half];
    if (typeof value === 'string') return value.trim();
    return typeof value?.name === 'string' ? value.name.trim() : '';
  };
  const goalkeeperClock = (team, half) => {
    const name = goalkeeperName(team, half);
    const first = firstGoalAgainst[team]?.[half];
    const clock = first ? `${half} ${first.clock || '--:--'} ⏱️` : `${half} ❌ ⏱️`;
    // Sin corchetes ni paréntesis: el nombre real del GK va directo antes del
    // reloj; si no se detectó, solo se muestra el reloj (o ❌) en código.
    return `${name ? `${name} ` : ''}\`${clock}\``;
  };
  const goalkeeperLine = team => `\`🧤\` : : ${goalkeeperClock(team, '1T')} | ${goalkeeperClock(team, '2T')}`;
  const formatEntries = (entries, max) => {
    if (!entries.length) return '❌';
    if (max <= 0) return '…';
    return entries.slice(0, max).join(', ') + (max < entries.length ? ', …' : '');
  };
  const build = () => {
    const lines = [
      '## : : **VIVET  〡  D1  〡 JORNADA #1** : :',
      `: : **${redName}** \`[${redScore}]-[${blueScore}]\` **${blueName}** : :`,
      '',
      `: : | **${redName}**`,
      '',
      `\`⚽\` ${formatEntries(lists.goalsRed, limits.goalsRed)}`,
      `\`👟\` ${formatEntries(lists.assistsRed, limits.assistsRed)}`,
      goalkeeperLine('red'),
      `\`🤡\` **OGS:** ${formatEntries(lists.ogsRed, limits.ogsRed)}`,
      '',
      `: : | **${blueName}**`,
      '',
      `\`⚽\` ${formatEntries(lists.goalsBlue, limits.goalsBlue)}`,
      `\`👟\` ${formatEntries(lists.assistsBlue, limits.assistsBlue)}`,
      goalkeeperLine('blue'),
      `\`🤡\` **OGS:** ${formatEntries(lists.ogsBlue, limits.ogsBlue)}`,
      '',
      '**INCIDENTES:**'
    ];
    if (!incidents.length) {
      lines.push('- *Ninguno.*');
    } else {
      incidents.slice(0, incidentLimit).forEach(incident => lines.push(`- ${incident}`));
      if (incidentLimit < incidents.length) lines.push('- …');
    }
    lines.push('', `⭐ **MVP:** ${String(data.mvp?.name || '').trim() || 'Sin MVP'}`, sharedUrl);
    return lines.join('\n');
  };

  // Primero se acortan las listas con más de un nombre y los incidentes; así
  // cada estadística conserva al menos un nombre mientras sea posible. Después
  // se sustituyen las listas restantes por “…” y, como último recurso, se
  // recorta el texto duro para garantizar el límite de Discord.
  while (build().length >= summaryLimit) {
    let bestKey = '';
    let bestSaving = 0;
    Object.keys(lists).forEach(key => {
      if (limits[key] <= 1) return;
      const saving = (lists[key][limits[key] - 1]?.length || 0) + 2;
      if (saving > bestSaving) {
        bestKey = key;
        bestSaving = saving;
      }
    });
    if (incidentLimit > 0) {
      const saving = (incidents[incidentLimit - 1]?.length || 0) + 1;
      if (saving > bestSaving) {
        bestKey = 'incidents';
        bestSaving = saving;
      }
    }
    if (!bestKey) break;
    if (bestKey === 'incidents') incidentLimit -= 1;
    else limits[bestKey] -= 1;
  }
  while (build().length >= summaryLimit) {
    let bestKey = '';
    let bestSaving = 0;
    Object.keys(lists).forEach(key => {
      if (limits[key] <= 0) return;
      const saving = (lists[key][limits[key] - 1]?.length || 0) + 2;
      if (saving > bestSaving) {
        bestKey = key;
        bestSaving = saving;
      }
    });
    if (!bestKey) break;
    limits[bestKey] -= 1;
  }
  let text = build();
  if (text.length >= summaryLimit) text = text.slice(0, summaryLimit - 1).trimEnd();
  return text;
}

$('copyStatsBtn')?.addEventListener('click', async () => {
  if (copyStatsBusy || !lastReport) return;
  copyStatsBusy = true;
  const button = $('copyStatsBtn');
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
  try {
    const text = buildMatchStatsText(lastReport);
    const copied = Boolean(text) && await writeTextToClipboard(text);
    showCopyStatsFeedback(copied);
  } catch (error) {
    console.warn('No se pudieron copiar las estadísticas del partido:', error);
    showCopyStatsFeedback(false);
  } finally {
    copyStatsBusy = false;
    if (button) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
});

function updateReviewAvailability() {
  reviewBtn.disabled = !selectedFile || logoBusy.red || logoBusy.blue;
}

function setAnalysisMode(mode) {
  // MODO PARTIDO es el único análisis completo. Los valores antiguos "normal"
  // y "league" se mantienen como alias por compatibilidad.
  const next = mode === 'pub' ? 'pub' : 'match';
  leagueMode = next === 'match';
  pubMode = next === 'pub';
  if (pubModeInput) pubModeInput.checked = next === 'pub';
  modeOptions.forEach(option => {
    const value = option.dataset.analysisMode === 'pub' ? 'pub' : 'match';
    const active = value === next;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', active ? 'true' : 'false');
    option.tabIndex = active ? 0 : -1;
  });
  if (modeNote) {
    modeNote.textContent = t(next === 'pub' ? 'mode.pubNote' : 'mode.matchNote');
  }
}

function setLeagueMode(next) {
  // Compatibilidad con llamadas antiguas: ya no existe un modo liga aparte.
  setAnalysisMode(next === 'pub' ? 'pub' : 'match');
}

modeOptions.forEach((option, index) => {
  option.addEventListener('click', () => {
    setAnalysisMode(option.dataset.analysisMode === 'pub' ? 'pub' : 'match');
  });
  option.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const target = modeOptions[(index + direction + modeOptions.length) % modeOptions.length];
    setAnalysisMode(target.dataset.analysisMode === 'pub' ? 'pub' : 'match');
    target.focus();
  });
});

function refreshTeamCustomizer() {
  if (!teamCustomizer) return;
  const visible = Boolean(selectedFile);
  teamCustomizer.classList.toggle('hidden', !visible);
}

function refreshFileUI() {
  if (selectedFile) {
    fileName.textContent = selectedFile.name;
    dropzone.classList.add('has-file');
    if (dropzoneTitle) dropzoneTitle.innerHTML = t('drop.readyTitle');
    if (dropzoneCopy) dropzoneCopy.textContent = t('drop.readyCopy');
    if (fileCard) {
      fileCardName.textContent = selectedFile.name;
      fileCardMeta.textContent = t('drop.readyMeta', { size: formatSize(selectedFile.size) });
      if (fileBadge) fileBadge.textContent = selectedFile.name.toLowerCase().endsWith('.hbr') ? 'HBR' : 'HBR2';
      fileCard.classList.remove('hidden');
    }
    if (actionCopy) actionCopy.textContent = t('panel.copy.ready');
  } else {
    fileName.textContent = t('drop.hint');
    dropzone.classList.remove('has-file');
    if (dropzoneTitle) dropzoneTitle.innerHTML = t('drop.title');
    if (dropzoneCopy) dropzoneCopy.textContent = t('drop.copy');
    if (fileCard) fileCard.classList.add('hidden');
    if (actionCopy) actionCopy.textContent = t('panel.copy.idle');
  }
  refreshTeamCustomizer();
  updateReviewAvailability();
}

function setSelectedFile(file) {
  selectedFile = file || null;
  if (!selectedFile) fileInput.value = '';
  refreshFileUI();
}

function renderTeamLogo(side) {
  const preview = $(`${side}LogoPreview`);
  const removeBtn = $(`${side}LogoRemove`);
  const picker = preview?.closest('.team-logo-picker');
  const value = teamLogos[side];
  if (preview) {
    if (value) {
      preview.src = value;
      preview.alt = side === 'red' ? t('team.redSide') : t('team.blueSide');
      preview.classList.remove('hidden');
    } else {
      preview.classList.add('hidden');
      preview.removeAttribute('src');
      preview.alt = '';
    }
  }
  if (removeBtn) removeBtn.classList.toggle('hidden', !value);
  if (picker) picker.classList.toggle('has-logo', Boolean(value));
}

function renderAllTeamLogos() {
  renderTeamLogo('red');
  renderTeamLogo('blue');
}

function resetTeamIdentity() {
  teamLogos.red = '';
  teamLogos.blue = '';
  logoJobs.red += 1;
  logoJobs.blue += 1;
  logoBusy.red = false;
  logoBusy.blue = false;
  if (redTeamNameInput) redTeamNameInput.value = '';
  if (blueTeamNameInput) blueTeamNameInput.value = '';
  const redInput = $('redLogoInput');
  const blueInput = $('blueLogoInput');
  if (redInput) redInput.value = '';
  if (blueInput) blueInput.value = '';
  renderAllTeamLogos();
  showTeamError('');
  updateReviewAvailability();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(Object.assign(new Error('read failed'), { userKey: 'team.errorRead' }));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Object.assign(new Error('image decode failed'), { userKey: 'team.errorProcess' }));
    image.src = dataUrl;
  });
}

function canvasLogo(image, size, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw Object.assign(new Error('canvas unavailable'), { userKey: 'team.errorProcess' });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  const sourceW = image.naturalWidth || image.width;
  const sourceH = image.naturalHeight || image.height;
  const sourceSize = Math.min(sourceW, sourceH);
  context.drawImage(
    image,
    Math.max(0, (sourceW - sourceSize) / 2),
    Math.max(0, (sourceH - sourceSize) / 2),
    sourceSize,
    sourceSize,
    0,
    0,
    size,
    size
  );
  let result = canvas.toDataURL('image/webp', quality);
  // Si el navegador no puede codificar WebP, se conserva la transparencia con
  // PNG. Antes se rellenaba el fondo de blanco y se convertía a JPEG, lo que
  // ponía un recuadro blanco a los logos recortados.
  if (!result.startsWith('data:image/webp')) {
    result = canvas.toDataURL('image/png');
  }
  return result;
}

async function processTeamLogo(file) {
  if (!file) return '';
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw Object.assign(new Error('invalid type'), { userKey: 'team.errorType' });
  }
  if (file.size > MAX_LOGO_INPUT) {
    throw Object.assign(new Error('too large'), { userKey: 'team.errorSize' });
  }
  const image = await loadImage(await readFileAsDataUrl(file));
  for (const size of [192, 160, 128, 96]) {
    for (const quality of [0.88, 0.8, 0.7, 0.6]) {
      const dataUrl = canvasLogo(image, size, quality);
      if (dataUrl.length <= MAX_LOGO_CHARS) return dataUrl;
    }
  }
  throw Object.assign(new Error('still too large'), { userKey: 'team.errorTooBig' });
}

async function chooseTeamLogo(side, file) {
  const job = ++logoJobs[side];
  logoBusy[side] = true;
  showTeamError('');
  updateReviewAvailability();
  try {
    const dataUrl = await processTeamLogo(file);
    if (job !== logoJobs[side]) return;
    teamLogos[side] = dataUrl;
    renderTeamLogo(side);
  } catch (error) {
    if (job !== logoJobs[side]) return;
    showTeamError(t(error?.userKey || 'team.errorProcess'));
  } finally {
    if (job === logoJobs[side]) {
      logoBusy[side] = false;
      updateReviewAvailability();
    }
  }
}

['red', 'blue'].forEach(side => {
  const input = $(`${side}LogoInput`);
  const removeBtn = $(`${side}LogoRemove`);
  input?.addEventListener('change', event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) chooseTeamLogo(side, file);
  });
  removeBtn?.addEventListener('click', () => {
    logoJobs[side] += 1;
    logoBusy[side] = false;
    teamLogos[side] = '';
    renderTeamLogo(side);
    showTeamError('');
    updateReviewAvailability();
  });
});

function validateFile(file) {
  showError('');
  if (!file) return;
  if (!/\.(hbr2|hbr)$/i.test(file.name)) {
    setSelectedFile(null);
    showError(t('error.fileType'));
    return;
  }
  if (file.size < 12) {
    setSelectedFile(null);
    showError(t('error.fileEmpty'));
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    setSelectedFile(null);
    showError(t('error.fileLarge'));
    return;
  }
  setSelectedFile(file);
}

fileInput.addEventListener('change', event => validateFile(event.target.files[0]));
clearFileBtn?.addEventListener('click', () => {
  showError('');
  setSelectedFile(null);
  resetTeamIdentity();
});
['dragenter', 'dragover'].forEach(type => dropzone.addEventListener(type, event => {
  event.preventDefault();
  dropzone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach(type => dropzone.addEventListener(type, event => {
  event.preventDefault();
  dropzone.classList.remove('dragging');
}));
dropzone.addEventListener('drop', event => validateFile(event.dataTransfer.files[0]));

function setImageSource(image, source, alt) {
  if (!image) return;
  if (source) {
    image.src = source;
    image.alt = alt || '';
    image.classList.remove('hidden');
  } else {
    image.classList.add('hidden');
    image.removeAttribute('src');
    image.alt = '';
  }
}

function applyScoreboardIdentity(match) {
  const redName = I18N.teamName('red', match);
  const blueName = I18N.teamName('blue', match);
  if ($('redTeamLabel')) $('redTeamLabel').textContent = redName;
  if ($('blueTeamLabel')) $('blueTeamLabel').textContent = blueName;
  setImageSource($('redScoreLogo'), I18N.teamLogo('red', match), redName);
  setImageSource($('blueScoreLogo'), I18N.teamLogo('blue', match), blueName);
}

let leagueFullReport = null;
let dismissedSwapKey = null;
let heatmapSelectedName = null;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function svgNode(tag, attrs = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return `${first}${last}`.toUpperCase().slice(0, 2) || '?';
}

function resolveField(data) {
  const declared = data.field;
  if (declared?.halfWidth > 0 && declared?.halfHeight > 0) {
    return {
      halfWidth: Number(declared.halfWidth),
      halfHeight: Number(declared.halfHeight),
      paintedHalfWidth: Number(declared.paintedHalfWidth) || Number(declared.halfWidth),
      paintedHalfHeight: Number(declared.paintedHalfHeight) || Number(declared.halfHeight),
      name: declared.name || ''
    };
  }
  let maxX = 0;
  let maxY = 0;
  for (const frame of data.replayFrames || []) {
    for (const player of frame.players || []) {
      if (Number.isFinite(player.x)) maxX = Math.max(maxX, Math.abs(player.x));
      if (Number.isFinite(player.y)) maxY = Math.max(maxY, Math.abs(player.y));
    }
  }
  return {
    halfWidth: Math.max(650, maxX * 1.04 || 800),
    halfHeight: Math.max(290, maxY * 1.04 || 350),
    paintedHalfWidth: Math.max(650, maxX * 1.04 || 800),
    paintedHalfHeight: Math.max(290, maxY * 1.04 || 350),
    name: ''
  };
}

function teamLogoMarkup(side, source, name) {
  const logo = I18N.teamLogo(side, source);
  if (logo) {
    const image = node('img', 'roster-crest-image');
    image.src = logo;
    image.alt = name;
    return image;
  }
  return node('span', 'roster-crest-initials', initials(name));
}

function renderRosters(data) {
  const host = $('teamRosters');
  if (!host) return;
  host.replaceChildren();
  const players = Array.isArray(data.players) ? data.players.filter(player => player.nick) : [];
  if (!players.length) {
    host.append(node('p', 'insight-empty', t('roster.empty')));
    return;
  }
  const mvpName = data.mvp?.name || '';
  for (const team of ['Red', 'Blue']) {
    const side = team === 'Blue' ? 'blue' : 'red';
    const teamName = I18N.teamNameForGroup(team, data);
    const teamPlayers = players
      .filter(player => player.team === team || (team === 'Red' && player.team !== 'Blue'))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    const section = node('section', `roster-team is-${side}`);
    const halo = node('span', 'roster-team-halo');
    halo.setAttribute('aria-hidden', 'true');
    const head = node('header', 'roster-team-head');
    const crest = node('span', 'roster-crest');
    crest.append(teamLogoMarkup(side, data, teamName));
    const identity = node('div', 'roster-team-identity');
    identity.append(
      node('small', 'roster-team-kicker', t('roster.team', { team: I18N.teamShort(side).toUpperCase() })),
      node('h4', 'roster-team-name', teamName),
      node('span', 'roster-team-count', t('roster.players', { count: teamPlayers.length }))
    );
    const shine = node('span', 'roster-team-shine');
    shine.setAttribute('aria-hidden', 'true');
    const grid = teamPlayers.length ? node('div', 'roster-grid') : null;
    if (grid) {
      grid.id = `rosterGrid-${side}`;
      const toggle = node('button', 'roster-team-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-controls', grid.id);
      const toggleText = node('span', 'roster-team-toggle-text', t('roster.teamHide'));
      const chevron = node('span', 'roster-team-chevron', '⌃');
      chevron.setAttribute('aria-hidden', 'true');
      toggle.append(toggleText, chevron);
      toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!open));
        toggleText.textContent = t(open ? 'roster.teamShow' : 'roster.teamHide');
        chevron.textContent = open ? '⌄' : '⌃';
        section.classList.toggle('is-collapsed', open);
        grid.hidden = open;
      });
      head.append(crest, identity, shine, toggle);
    } else {
      head.append(crest, identity, shine);
    }
    section.append(halo, head);

    if (!teamPlayers.length) {
      section.append(node('p', 'roster-empty', t('roster.empty')));
    } else {
      teamPlayers.forEach((player, index) => {
        const card = node('article', 'roster-player');
        card.style.setProperty('--i', String(index));
        const inner = node('div', 'roster-player-inner');
        const sheen = node('span', 'roster-player-sheen');
        sheen.setAttribute('aria-hidden', 'true');
        const top = node('div', 'roster-player-top');
        const avatar = node('span', 'roster-avatar', initials(player.nick));
        const rating = node('span', 'roster-rating');
        rating.append(node('small', '', t('roster.rating')), node('b', '', Number(player.rating || 0).toFixed(1)));
        top.append(avatar, rating);
        const name = node('strong', 'roster-player-name', player.nick);
        const meta = node('small', 'roster-player-meta', `${I18N.teamShortForGroup(player.team || team)} · ${Number(player.minutes || 0).toFixed(1)} min`);
        const stats = node('div', 'roster-player-stats');
        [
          [t('stats.g'), player.goals ?? 0],
          [t('stats.a'), player.assists ?? 0],
          [t('stats.og'), player.ownGoals ?? 0],
          [t('stats.shots'), player.shots ?? 0],
          [t('stats.passes'), player.passes ?? 0]
        ].forEach(([label, value]) => {
          const item = node('span', 'roster-stat');
          item.append(node('b', '', String(value)), node('small', '', label));
          stats.append(item);
        });
        inner.append(sheen, top, name, meta, stats);
        card.append(inner);
        if (mvpName && mvpName === player.nick) {
          card.classList.add('is-mvp');
          const badge = node('span', 'roster-mvp', t('roster.mvp'));
          card.append(badge);
        }
        card.addEventListener('pointermove', event => {
          if (window.matchMedia('(hover: hover)').matches) {
            const box = card.getBoundingClientRect();
            const px = (event.clientX - box.left) / box.width - 0.5;
            const py = (event.clientY - box.top) / box.height - 0.5;
            card.style.setProperty('--ry', `${(px * 16).toFixed(2)}deg`);
            card.style.setProperty('--rx', `${(-py * 13).toFixed(2)}deg`);
            card.style.setProperty('--px', `${(px * 8).toFixed(1)}px`);
            card.style.setProperty('--py', `${(py * 8).toFixed(1)}px`);
          }
        });
        card.addEventListener('pointerleave', () => {
          card.style.setProperty('--ry', '0deg');
          card.style.setProperty('--rx', '0deg');
          card.style.setProperty('--px', '0px');
          card.style.setProperty('--py', '0px');
        });
        grid.append(card);
      });
      section.append(grid);
    }
    host.append(section);
  }
}

function heatColor(value) {
  const stops = [
    [0.04, [31, 82, 180, 0]],
    [0.18, [56, 189, 248, 0.2]],
    [0.36, [139, 92, 246, 0.42]],
    [0.56, [236, 72, 153, 0.62]],
    [0.76, [249, 115, 22, 0.78]],
    [1, [254, 240, 138, 0.94]]
  ];
  const v = Math.max(0, Math.min(1, value));
  for (let i = 0; i < stops.length - 1; i += 1) {
    const [a, colorA] = stops[i];
    const [b, colorB] = stops[i + 1];
    if (v >= a && v <= b) {
      const ratio = (v - a) / Math.max(0.0001, b - a);
      return colorA.map((channel, index) => Math.round(channel + (colorB[index] - channel) * ratio));
    }
  }
  return stops[stops.length - 1][1];
}

function paintHeatmap(canvas, points, field) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const width = 96;
  const height = Math.max(30, Math.round(width * field.halfHeight / field.halfWidth));
  canvas.width = width;
  canvas.height = height;
  context.clearRect(0, 0, width, height);
  if (!points.length) return;
  const density = new Float32Array(width * height);
  const radius = 6;
  const sigma = 2.35;
  const logicalWidth = 1000;
  const logicalHeight = Math.round(logicalWidth * field.halfHeight / field.halfWidth);
  const padX = 20 / logicalWidth;
  const padY = 20 / logicalHeight;
  for (const point of points) {
    const normalizedX = padX + ((point.x + field.halfWidth) / (field.halfWidth * 2)) * (1 - padX * 2);
    const normalizedY = padY + ((point.y + field.halfHeight) / (field.halfHeight * 2)) * (1 - padY * 2);
    const centerX = normalizedX * (width - 1);
    const centerY = normalizedY * (height - 1);
    for (let dy = -radius; dy <= radius; dy += 1) {
      const y = Math.round(centerY) + dy;
      if (y < 0 || y >= height) continue;
      for (let dx = -radius; dx <= radius; dx += 1) {
        const x = Math.round(centerX) + dx;
        if (x < 0 || x >= width) continue;
        density[y * width + x] += Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
      }
    }
  }
  let peak = 0;
  for (let i = 0; i < density.length; i += 1) peak = Math.max(peak, density[i]);
  if (peak <= 0) return;
  const image = context.createImageData(width, height);
  for (let i = 0; i < density.length; i += 1) {
    if (density[i] <= 0) continue;
    const value = Math.pow(density[i] / peak, 0.68);
    const [red, green, blue, alpha] = heatColor(value);
    const offset = i * 4;
    image.data[offset] = red;
    image.data[offset + 1] = green;
    image.data[offset + 2] = blue;
    image.data[offset + 3] = Math.round(alpha * 255 * Math.min(1, 0.35 + value));
  }
  context.putImageData(image, 0, 0);
}

function buildPitchSvg(field, points) {
  const width = 1000;
  const height = Math.round(width * field.halfHeight / field.halfWidth);
  const padX = 20;
  const padY = 20;
  const innerWidth = width - padX * 2;
  const innerHeight = height - padY * 2;
  const centerY = padY + innerHeight / 2;
  const svg = svgNode('svg', {
    class: 'heatmap-pitch',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': t('heatmap.title')
  });
  const mapX = x => padX + ((Number(x) + field.halfWidth) / (field.halfWidth * 2)) * innerWidth;
  const mapY = y => padY + ((Number(y) + field.halfHeight) / (field.halfHeight * 2)) * innerHeight;
  svg.append(
    svgNode('rect', { class: 'heatmap-pitch-bg', x: padX, y: padY, width: innerWidth, height: innerHeight, rx: 8 }),
    svgNode('rect', { class: 'heatmap-pitch-line', x: padX, y: padY, width: innerWidth, height: innerHeight, rx: 8, fill: 'none' }),
    svgNode('line', { class: 'heatmap-pitch-line', x1: width / 2, y1: padY, x2: width / 2, y2: padY + innerHeight }),
    svgNode('circle', { class: 'heatmap-pitch-line', cx: width / 2, cy: centerY, r: Math.min(innerHeight * 0.27, innerWidth * 0.09) }),
    svgNode('circle', { class: 'heatmap-pitch-dot', cx: width / 2, cy: centerY, r: 2.2 })
  );
  const boxWidth = innerWidth * 0.15;
  const boxHeight = innerHeight * 0.58;
  const smallBoxWidth = innerWidth * 0.065;
  const smallBoxHeight = innerHeight * 0.29;
  for (const side of [-1, 1]) {
    const x = side < 0 ? padX : width - padX - boxWidth;
    const smallX = side < 0 ? padX : width - padX - smallBoxWidth;
    svg.append(
      svgNode('rect', { class: 'heatmap-pitch-line', x, y: centerY - boxHeight / 2, width: boxWidth, height: boxHeight, fill: 'none' }),
      svgNode('rect', { class: 'heatmap-pitch-line', x: smallX, y: centerY - smallBoxHeight / 2, width: smallBoxWidth, height: smallBoxHeight, fill: 'none' }),
      svgNode('circle', { class: 'heatmap-pitch-dot', cx: side < 0 ? padX + boxWidth * 0.68 : width - padX - boxWidth * 0.68, cy: centerY, r: 2 })
    );
    svg.append(svgNode('rect', {
      class: 'heatmap-pitch-goal',
      x: side < 0 ? padX - 14 : width - padX,
      y: centerY - innerHeight * 0.11,
      width: 14,
      height: innerHeight * 0.22,
      rx: 3
    }));
  }
  if (points.length) {
    const step = Math.max(1, Math.ceil(points.length / 140));
    const trail = svgNode('g', { class: 'heatmap-trail', 'aria-hidden': 'true' });
    points.forEach((point, index) => {
      if (index % step !== 0) return;
      trail.append(svgNode('circle', { cx: mapX(point.x), cy: mapY(point.y), r: index === points.length - 1 ? 4 : 1.7 }));
    });
    svg.append(trail);
  }
  return svg;
}

function heatZoneLabel(points, field) {
  if (!points.length) return t('heatmap.empty');
  const average = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const ratio = average / field.halfWidth;
  if (ratio < -0.22) return t('heatmap.zoneLeft');
  if (ratio > 0.22) return t('heatmap.zoneRight');
  return t('heatmap.zoneCenter');
}

function renderHeatmap(data) {
  const host = $('heatmapPanel');
  if (!host) return;
  host.replaceChildren();
  const frames = Array.isArray(data.replayFrames) ? data.replayFrames : [];
  const roster = (Array.isArray(data.players) ? data.players : []).filter(player => player.nick);
  const known = new Set(roster.map(player => player.nick));
  for (const frame of frames) {
    for (const entry of frame.players || []) {
      if (entry?.name && !known.has(entry.name)) {
        roster.push({ nick: entry.name, team: entry.team === 'Blue' ? 'Blue' : 'Red', rating: 0, goals: 0, assists: 0, shots: 0, passes: 0, minutes: 0 });
        known.add(entry.name);
      }
    }
  }
  if (!frames.length || !roster.length) {
    host.append(node('p', 'insight-empty', t('heatmap.empty')));
    return;
  }
  roster.sort((a, b) => {
    const teamOrder = { Red: 0, Blue: 1 };
    return (teamOrder[a.team] ?? 2) - (teamOrder[b.team] ?? 2) || Number(b.rating || 0) - Number(a.rating || 0);
  });
  if (!heatmapSelectedName || !roster.some(player => player.nick === heatmapSelectedName)) {
    heatmapSelectedName = roster[0].nick;
  }
  const toolbar = node('div', 'heatmap-toolbar');
  const picker = node('label', 'heatmap-player-picker');
  picker.append(node('span', 'heatmap-picker-label', t('heatmap.pick')));
  const select = node('select', 'heatmap-select');
  select.id = 'heatmapPlayerSelect';
  roster.forEach(player => {
    const option = node('option', '', `${player.nick} · ${I18N.teamShortForGroup(player.team)}`);
    option.value = player.nick;
    select.append(option);
  });
  select.value = heatmapSelectedName;
  picker.append(select);
  toolbar.append(picker);

  const stage = node('div', 'heatmap-stage');
  const pitchWrap = node('div', 'heatmap-pitch-wrap');
  const side = node('aside', 'heatmap-side');
  const sideKicker = node('small', 'heatmap-side-kicker', t('heatmap.selected'));
  const playerName = node('strong', 'heatmap-player-name');
  const teamChip = node('span', 'heatmap-team-chip');
  const zoneKicker = node('small', 'heatmap-zone-kicker', t('heatmap.hotZone'));
  const zoneName = node('b', 'heatmap-zone-name');
  const metrics = node('div', 'heatmap-metrics');
  const legend = node('div', 'heatmap-legend');
  legend.append(
    node('span', '', t('heatmap.legend')),
    node('i', 'heatmap-legend-bar'),
    node('span', '', t('heatmap.legendHot'))
  );
  side.append(sideKicker, playerName, teamChip, zoneKicker, zoneName, metrics, legend);
  stage.append(pitchWrap, side);
  host.append(toolbar, stage);

  const quick = node('div', 'heatmap-quick');
  quick.setAttribute('aria-label', t('heatmap.pick'));
  const chipButtons = new Map();
  roster.forEach(player => {
    const button = node('button', 'heatmap-chip');
    button.type = 'button';
    button.textContent = player.nick;
    button.classList.add(player.team === 'Blue' ? 'is-blue' : 'is-red');
    button.addEventListener('click', () => {
      heatmapSelectedName = player.nick;
      select.value = player.nick;
      update(player.nick);
    });
    chipButtons.set(player.nick, button);
    quick.append(button);
  });
  host.insertBefore(quick, stage);

  let currentField = resolveField(data);
  function update(name) {
    const player = roster.find(item => item.nick === name) || roster[0];
    const field = resolveField(data);
    currentField = field;
    const points = [];
    for (const frame of frames) {
      for (const entry of frame.players || []) {
        if (entry?.name === player.nick && Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
          points.push({ x: entry.x, y: entry.y });
          break;
        }
      }
    }
    pitchWrap.style.aspectRatio = `${field.halfWidth} / ${field.halfHeight}`;
    pitchWrap.replaceChildren(buildPitchSvg(field, points));
    const canvas = node('canvas', 'heatmap-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    paintHeatmap(canvas, points, field);
    pitchWrap.append(canvas);
    playerName.textContent = player.nick;
    teamChip.textContent = I18N.teamShortForGroup(player.team);
    teamChip.className = `heatmap-team-chip ${player.team === 'Blue' ? 'is-blue' : 'is-red'}`;
    zoneName.textContent = heatZoneLabel(points, field);
    metrics.replaceChildren();
    [
      [t('stats.g'), player.goals ?? 0],
      [t('stats.a'), player.assists ?? 0],
      [t('stats.og'), player.ownGoals ?? 0],
      [t('stats.shots'), player.shots ?? 0],
      [t('heatmap.samples', { count: points.length }), '']
    ].forEach(([label, value]) => {
      const metric = node('span', 'heatmap-metric');
      metric.append(node('b', '', String(value)), node('small', '', label));
      metrics.append(metric);
    });
    for (const [nick, button] of chipButtons) button.classList.toggle('is-active', nick === player.nick);
  }
  select.addEventListener('change', event => {
    heatmapSelectedName = event.target.value;
    update(heatmapSelectedName);
  });
  update(heatmapSelectedName);
}

function renderLeaguePanel(data) {
  const panel = $('leaguePanel');
  if (!panel) return;
  const isResetView = Boolean(data.leagueReset);
  const resetType = data.leagueReset?.type === 'rr' ? 'rr' : 'swap';
  const resetAppliedKey = resetType === 'rr' ? 'league.rrApplied' : 'league.resetApplied';
  const resetDetailKey = resetType === 'rr' ? 'league.rrResetDetail' : 'league.resetDetail';
  const resetViewKey = resetType === 'rr' ? 'league.rrResetView' : 'league.resetView';
  const source = isResetView ? (leagueFullReport || data) : data;
  const league = source?.league;
  if (!league?.enabled && !isResetView) {
    panel.replaceChildren();
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  panel.className = `league-panel ${isResetView ? 'is-reset' : 'is-active'}`;
  panel.replaceChildren();
  const events = league?.events || [];
  const shell = node('div', 'league-shell');
  const head = node('div', 'league-head');
  const titleWrap = node('div', 'league-title-wrap');
  const badge = node('span', 'league-badge');
  const badgeIcon = node('i', 'league-badge-icon', '!');
  badgeIcon.setAttribute('aria-hidden', 'true');
  badge.append(badgeIcon, node('span', '', t('league.badge')));
  const title = node('h3', 'league-title', isResetView ? t(resetAppliedKey) : (events.length ? t('league.events') : t('league.active')));
  const subtitle = node('p', 'league-subtitle', isResetView
    ? t(resetDetailKey, { time: data.leagueReset?.time || '--:--' })
    : (events.length ? t('league.activeHint') : t('league.noEvents')));
  titleWrap.append(badge, title, subtitle);
  const count = node('span', 'league-count', isResetView
    ? t(resetViewKey)
    : t('league.eventsCount', { count: events.length }));
  head.append(titleWrap, count);
  shell.append(head);

  if (league?.lagTest === 'skipFirst30s') {
    const banner = node('div', 'league-banner is-lag');
    const icon = node('span', 'league-banner-icon', '⏱');
    icon.setAttribute('aria-hidden', 'true');
    const copy = node('div', 'league-banner-copy');
    copy.append(node('b', '', t('league.lagSkipped')), node('p', '', t('league.lagSkippedDetail')));
    banner.append(icon, copy);
    shell.append(banner);
  }

  if (isResetView) {
    const banner = node('div', 'league-banner is-reset');
    const icon = node('span', 'league-banner-icon', '↺');
    icon.setAttribute('aria-hidden', 'true');
    const copy = node('div', 'league-banner-copy');
    copy.append(node('b', '', t(resetAppliedKey)), node('p', '', t(resetDetailKey, { time: data.leagueReset?.time || '--:--' })));
    const back = node('button', 'league-button is-primary', t('league.backFull'));
    back.type = 'button';
    back.addEventListener('click', restoreLeagueFullView);
    banner.append(icon, copy, back);
    shell.append(banner);
  } else {
    if (events.some(event => event.type === 'rr') && league?.reset?.type !== 'rr') {
      const banner = node('div', 'league-banner is-rr');
      const icon = node('span', 'league-banner-icon', '↻');
      icon.setAttribute('aria-hidden', 'true');
      const copy = node('div', 'league-banner-copy');
      copy.append(node('b', '', t('league.rr')), node('p', '', t('league.rrDetail')));
      banner.append(icon, copy);
      shell.append(banner);
    }
    if (events.length) {
      const commands = node('details', 'league-commands');
      const summary = node('summary', 'league-commands-summary');
      const summaryTitle = node('span', 'league-commands-title', t('league.commandsDetail'));
      const summaryCount = node('span', 'league-commands-count', t('league.eventsCount', { count: events.length }));
      const summaryChevron = node('span', 'league-commands-chevron', '⌄');
      summaryChevron.setAttribute('aria-hidden', 'true');
      summary.append(summaryTitle, summaryCount, summaryChevron);
      commands.append(summary);
      const list = node('div', 'league-timeline');
      const eventStyles = {
        rr: ['↻', 'league.eventRr'],
        swap: ['⇄', 'league.eventSwap'],
        pause: ['⏸', 'league.eventPause'],
        stop: ['🛑', 'league.eventStop'],
        change: ['↔', 'league.eventChange']
      };
      events.forEach(event => {
        const [icon, titleKey] = eventStyles[event.type] || eventStyles.rr;
        const row = node('div', `league-event is-${event.type}`);
        row.append(node('span', 'league-event-time', event.time || '--:--'));
        const marker = node('i', 'league-event-marker', icon);
        marker.setAttribute('aria-hidden', 'true');
        const copy = node('div', 'league-event-copy');
        copy.append(node('b', '', t(titleKey)));
        const metaParts = [];
        if (event.command) metaParts.push(event.command);
        if (event.target) metaParts.push(event.target);
        if (event.author) metaParts.push(t('league.by', { name: event.author }));
        const meta = node('small', 'league-event-meta', metaParts.join(' · '));
        copy.append(meta);
        row.append(marker, copy);
        list.append(row);
      });
      commands.append(list);
      shell.append(commands);
    } else {
      const empty = node('div', 'league-empty');
      empty.append(node('span', 'league-empty-icon', '⌁'), node('p', '', t('league.noEvents')));
      shell.append(empty);
    }
    const reset = league?.reset;
    // El aviso de confirmación de !swap se retiró de la interfaz. Los
    // reinicios !rr y los cambios manuales conservan su aviso.
    if (reset?.report && reset.type !== 'swap') {
      const key = `${reset.tick}-${reset.time}`;
      if (dismissedSwapKey !== key) {
        const prompt = node('div', 'league-swap-prompt');
        const resetIsChange = reset.type === 'change';
        const resetIsRr = reset.type === 'rr';
        const icon = node('span', 'league-swap-icon', resetIsRr ? '↻' : '⇄');
        icon.setAttribute('aria-hidden', 'true');
        const copy = node('div', 'league-swap-copy');
        copy.append(
          node('b', '', t(resetIsRr ? 'league.rr' : (resetIsChange ? 'league.change' : 'league.swap'))),
          node('p', '', t(resetIsRr ? 'league.rrPrompt' : (resetIsChange ? 'league.changeDetail' : 'league.swapDetail'))),
          node('small', '', `${reset.time || '--:--'}${reset.target ? ` · ${reset.target}` : ''}${reset.author ? ` · ${t('league.by', { name: reset.author })}` : ''}`)
        );
        const actions = node('div', 'league-swap-actions');
        const resetButton = node('button', 'league-button is-primary', t(resetIsRr ? 'league.rrYes' : 'league.resetYes'));
        resetButton.type = 'button';
        resetButton.addEventListener('click', applyLeagueResetView);
        const keepButton = node('button', 'league-button is-ghost', t(resetIsRr ? 'league.rrNo' : 'league.resetNo'));
        keepButton.type = 'button';
        keepButton.addEventListener('click', () => {
          dismissedSwapKey = key;
          renderLeaguePanel(data);
        });
        actions.append(resetButton, keepButton);
        prompt.append(icon, copy, actions);
        shell.append(prompt);
      } else {
        const kept = node('div', 'league-kept');
        kept.append(node('span', '', t(reset.type === 'rr' ? 'league.rrNo' : 'league.resetNo')));
        const reopen = node('button', 'league-link', t(reset.type === 'rr' ? 'league.rrResetShort' : 'league.resetShort'));
        reopen.type = 'button';
        reopen.addEventListener('click', () => {
          dismissedSwapKey = null;
          renderLeaguePanel(data);
        });
        kept.append(reopen);
        shell.append(kept);
      }
    }
  }
  panel.append(shell);
}

function applyLeagueResetView() {
  const full = leagueFullReport || lastReport;
  const reset = full?.league?.reset;
  if (!reset?.report) return false;
  const alternate = reset.report;
  renderReport(alternate, { scroll: false });
  if (lastViewer) {
    window.loadViewer(lastViewer, alternate);
    window.seekViewerToTick?.(reset.tick);
  }
  return true;
}

function restoreLeagueFullView() {
  const full = leagueFullReport;
  if (!full) return false;
  renderReport(full, { scroll: false });
  if (lastViewer) {
    window.loadViewer(lastViewer, full);
    window.seekViewerToTick?.(full.league?.reset?.tick || 0);
  }
  return true;
}

window.applyLeagueResetView = applyLeagueResetView;
window.restoreLeagueFullView = restoreLeagueFullView;

function renderReport(data, { scroll = true } = {}) {
  if (!data?.match || !Array.isArray(data.players)) throw new Error(t('error.incompleteReport'));
  if (data.league?.enabled && !data.leagueReset) {
    if (leagueFullReport !== data) dismissedSwapKey = null;
    leagueFullReport = data;
  }
  lastReport = data;
  resetCopyStatsFeedback();
  const legacy = data.legacyFormat === true;
  const reportRoot = $('report');
  reportRoot.classList.toggle('is-legacy', legacy);
  const legacyNote = $('legacyNote');
  if (legacyNote) {
    legacyNote.hidden = !legacy;
    legacyNote.textContent = legacy ? t('report.legacyNote') : '';
  }
  const legacyHidden = [
    $('mvpName')?.closest('.mvp'),
    document.querySelector('.insights-stack'),
    $('teamStats')?.closest('.report-card'),
    $('playerStats')?.closest('.report-card')
  ];
  legacyHidden.forEach(element => element?.classList.toggle('hidden', legacy));
  const match = data.match;
  $('redScore').textContent = Number(match.redScore || 0);
  $('blueScore').textContent = Number(match.blueScore || 0);
  applyScoreboardIdentity(match);
  $('reportMeta').textContent = match.leagueCombined
    ? t('report.metaDetailCombined', {
      file: match.filename || 'Replay',
      duration: formatDuration(match.duration)
    })
    : t('report.metaDetail', {
      file: match.filename || 'Replay',
      part: match.part || 1,
      duration: formatDuration(match.duration)
    });

  const mvp = data.mvp;
  $('mvpName').textContent = mvp?.name || t('mvp.unknown');
  $('mvpDetail').textContent = mvp
    ? t('mvp.detail', {
      goals: mvp.goals,
      assists: mvp.assists,
      shots: mvp.shots,
      passes: mvp.passes ?? 0
    })
    : t('mvp.noDetail');
  $('mvpRating').textContent = mvp ? Number(mvp.rating).toFixed(1) : '—';

  renderLeaguePanel(data);
  renderRosters(data);
  renderHeatmap(data);

  const teamName = team => I18N.teamNameForGroup(team, data);
  const teamShort = team => I18N.teamShortForGroup(team);

  $('teamStats').replaceChildren();
  (data.teamStats || []).forEach(stat => {
    const row = document.createElement('div');
    row.className = 'team-stat-row';
    const head = document.createElement('div');
    head.className = 'team-stat-head';
    const label = document.createElement('span');
    const labelKey = STAT_KEY_MAP[stat.key];
    label.textContent = labelKey ? t(labelKey) : stat.label;
    const values = document.createElement('b');
    const redValue = document.createElement('em');
    redValue.className = 'red';
    redValue.textContent = `${stat.red}${stat.suffix || ''}`;
    const separator = document.createElement('i');
    separator.textContent = '·';
    const blueValue = document.createElement('em');
    blueValue.className = 'blue';
    blueValue.textContent = `${stat.blue}${stat.suffix || ''}`;
    values.append(redValue, separator, blueValue);
    head.append(label, values);

    const red = Math.max(0, Number(stat.red) || 0);
    const blue = Math.max(0, Number(stat.blue) || 0);
    const total = red + blue;
    const redShare = total ? (red / total) * 100 : 50;
    const bar = document.createElement('div');
    bar.className = 'team-stat-bar';
    const redBar = document.createElement('i');
    redBar.className = 'red';
    redBar.style.width = `${redShare}%`;
    const blueBar = document.createElement('i');
    blueBar.className = 'blue';
    blueBar.style.width = `${100 - redShare}%`;
    bar.append(redBar, blueBar);
    row.append(head, bar);
    $('teamStats').append(row);
  });

  const allPlayers = [...data.players].sort((a, b) => {
    const ratingDiff = Number(b.rating || 0) - Number(a.rating || 0);
    return ratingDiff !== 0 ? ratingDiff : Number(b.indexScore || 0) - Number(a.indexScore || 0);
  });
  const players = allPlayers.slice(0, 16);
  const playerStatsHost = $('playerStats');
  playerStatsHost.replaceChildren();
  if (allPlayers.length > players.length) {
    const note = document.createElement('p');
    note.className = 'player-stats-note';
    note.textContent = t('report.playerNote', { shown: players.length, total: allPlayers.length });
    playerStatsHost.append(note);
  }
  const playerGrid = document.createElement('div');
  playerGrid.className = 'player-stat-grid';
  players.forEach((player, index) => {
    const card = document.createElement('article');
    card.className = `player-stat-card ${player.team === 'Blue' ? 'is-blue' : 'is-red'}${mvp?.name === player.nick ? ' is-mvp' : ''}`;
    const top = document.createElement('div');
    top.className = 'player-stat-top';
    const rank = document.createElement('span');
    rank.className = 'player-stat-rank';
    rank.textContent = String(index + 1).padStart(2, '0');
    const identity = document.createElement('div');
    identity.className = 'player-stat-identity';
    const name = document.createElement('strong');
    name.textContent = player.nick || t('player.defaultName');
    const meta = document.createElement('small');
    meta.textContent = t('player.minutes', {
      team: teamName(player.team),
      minutes: Number(player.minutes || 0).toFixed(1)
    });
    identity.append(name, meta);
    const rating = document.createElement('b');
    rating.className = 'player-stat-rating';
    rating.textContent = Number(player.rating || 0).toFixed(1);
    top.append(rank, identity, rating);

    const stats = document.createElement('div');
    stats.className = 'player-stat-numbers';
    const numbers = [
      [t('stats.g'), player.goals ?? 0],
      [t('stats.a'), player.assists ?? 0],
      [t('stats.og'), player.ownGoals ?? 0],
      [t('stats.shots'), player.shots ?? 0],
      [t('stats.passes'), player.passes ?? 0],
      [t('stats.kicks'), player.kicks ?? 0]
    ];
    numbers.forEach(([label, value]) => {
      const item = document.createElement('span');
      const number = document.createElement('b');
      number.textContent = String(value);
      const caption = document.createElement('small');
      caption.textContent = label;
      item.append(number, caption);
      stats.append(item);
    });
    card.append(top, stats);
    playerGrid.append(card);
  });
  $('playerStats').append(playerGrid);

  $('matchEvents').replaceChildren();
  (data.events || []).forEach((event, index) => {
    const row = document.createElement('div');
    row.className = 'event-row';
    const time = document.createElement('b');
    time.className = 'event-time';
    time.textContent = goalClockLabel(event);
    const marker = document.createElement('i');
    marker.className = `event-marker ${event.team === 'Blue' ? 'is-blue' : 'is-red'}`;
    const copy = document.createElement('div');
    copy.className = 'event-copy';
    const player = document.createElement('strong');
    player.textContent = `${event.player || t('report.goalFallback')}${event.ownGoal ? t('event.ownGoal') : ''}`;
    const detail = document.createElement('small');
    const parts = [];
    if (event.assist) parts.push(t('event.assist', { name: event.assist }));
    parts.push(teamShort(event.team));
    if (event.type) parts.push(event.type === 'GOL' || event.type === 'Gol' ? t('event.typeGoal') : event.type);
    detail.textContent = parts.join(' · ');
    copy.append(player, detail);
    const score = document.createElement('span');
    score.className = 'event-score';
    score.textContent = event.score ? `${event.score.red} – ${event.score.blue}` : String(index + 1);
    row.append(time, marker, copy, score);
    $('matchEvents').append(row);
  });
  if (!(data.events || []).length) {
    const empty = document.createElement('p');
    empty.className = 'events-empty';
    empty.textContent = t('report.eventsEmpty');
    $('matchEvents').append(empty);
  }
  $('report').classList.remove('hidden');
  if (scroll) $('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Si se crea el enlace público mientras sigue abierto el partido guardado, el
// acta de copiar puede usarlo sin obligar a cerrar y reabrir la repetición.
document.addEventListener('vivet:share-changed', event => {
  const shareId = String(event?.detail?.shareId || '').trim();
  const matchId = String(event?.detail?.matchId || '').trim();
  if (!shareId) return;
  if (matchId && matchId !== lastSavedMatchId) return;
  lastShareId = shareId;
});

// Reabre una repetición guardada en MIS PARTIDOS sin volver a analizar el archivo.
window.openSavedMatch = payload => {
  if (!payload?.report) return false;
  try {
    if (savedReplayBar) {
      savedReplayName.textContent = payload.report?.match?.filename || payload.match?.filename || t('matches.savedReplay');
      savedReplayBar.classList.remove('hidden');
    }
    lastViewer = payload.viewer || null;
    lastShareId = String(payload.match?.shareId || payload.report?.match?.shareId || '').trim();
    lastSavedMatchId = String(payload.match?.id || '').trim();
    leagueFullReport = null;
    dismissedSwapKey = null;
    heatmapSelectedName = null;
    $('report').classList.remove('hidden');
    setReplayViewActive(true);
    renderReport(payload.report);
    window.loadViewer(payload.viewer, payload.report);
    window.requestAnimationFrame(() => {
      $('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return true;
  } catch (error) {
    console.error('No se pudo abrir la repetición guardada:', error);
    return false;
  }
};

// El lag test se pregunta antes de analizar: la respuesta decide si el
// servidor cuenta o descarta los primeros 30 segundos de la repetición.
function askLagTestChoice() {
  const modal = $('lagTestModal');
  if (!modal) return Promise.resolve(true);
  return new Promise(resolve => {
    lagTestResolver = resolve;
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $('lagTestYes')?.focus();
  });
}

function closeLagTestPrompt(answer) {
  const modal = $('lagTestModal');
  modal?.classList.add('hidden');
  document.body.style.overflow = '';
  if (!lagTestResolver) return;
  const resolve = lagTestResolver;
  lagTestResolver = null;
  resolve(answer);
}

$('lagTestYes')?.addEventListener('click', () => closeLagTestPrompt(true));
$('lagTestNo')?.addEventListener('click', () => closeLagTestPrompt(false));
$('lagTestCancel')?.addEventListener('click', () => closeLagTestPrompt(null));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('lagTestModal')?.classList.contains('hidden')) {
    closeLagTestPrompt(null);
  }
});

reviewBtn.addEventListener('click', async () => {
  if (!selectedFile) return;
  reviewBtn.disabled = true;
  let lagTest = 'yes';
  if (leagueMode) {
    const choice = await askLagTestChoice();
    if (choice === null) {
      updateReviewAvailability();
      return;
    }
    lagTest = choice ? 'yes' : 'no';
  }
  window.unlockViewerAudio?.();
  savedReplayBar?.classList.add('hidden');
  lastShareId = '';
  lastSavedMatchId = '';
  $('report').classList.add('hidden');
  showError('');
  showTeamError('');
  loadingScreen.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setLoadingProgress(3);
  clearInterval(progressTimer);
  progressTimer = null;
  let payload = null;
  let usedLocalAnalysis = false;
  let saveWarning = null;
  const teamIdentity = {
    redName: redTeamNameInput?.value.trim() || '',
    blueName: blueTeamNameInput?.value.trim() || '',
    redLogo: teamLogos.red || '',
    blueLogo: teamLogos.blue || ''
  };
  const isHbr2 = selectedFile.name.toLowerCase().endsWith('.hbr2');
  try {
    // Cualquier .hbr2 se analiza siempre en el navegador. No hay ruta de
    // respaldo ni límite de heap del servidor en el flujo del cliente.
    if (isHbr2) {
      clearInterval(progressTimer);
      progressTimer = null;
      setLoadingProgress(6);
      payload = await window.VIVET_CLIENT_ANALYSIS.analyzeHbr2({
        file: selectedFile,
        teamIdentity,
        leagueMode,
        pubMode,
        lagTest,
        onProgress: (fraction, phase) => {
          if (phase === 'finalize') {
            setLoadingProgress(92);
            return;
          }
          setLoadingProgress(6 + Math.round(fraction * 82));
        }
      });
      usedLocalAnalysis = true;
    }
    if (!payload) {
      if (!progressTimer) startServerProgress();
      payload = await analyzeOnServer({ file: selectedFile, teamIdentity, leagueMode, pubMode, lagTest });
    }
    if (!payload?.ok || !payload?.report) throw new Error(t('error.invalidReport'));
    const addSaveWarning = message => {
      if (!message) return;
      saveWarning = saveWarning ? new Error(`${saveWarning.message} ${message}`) : new Error(message);
    };
    if (usedLocalAnalysis) {
      const user = await waitForAuthUser();
      let accountSaved = false;
      let accountFailed = false;
      if (user) {
        setLoadingProgress(93);
        try {
          accountSaved = await saveClientAnalysis(payload);
        } catch (error) {
          accountFailed = true;
          addSaveWarning(error?.message || t('error.saveFailed'));
        }
        if (!accountSaved && !accountFailed) addSaveWarning(t('error.saveFailed'));
      }
      payload.matchSaved = accountSaved;
    }
    clearInterval(progressTimer);
    progressTimer = null;
    setLoadingProgress(100);
    await new Promise(resolve => setTimeout(resolve, 500));
    lastViewer = payload.viewer || null;
    leagueFullReport = null;
    dismissedSwapKey = null;
    heatmapSelectedName = null;
    setReplayViewActive(true);
    renderReport(payload.report);
    window.loadViewer(payload.viewer, payload.report);
    if (payload.matchSaved) document.dispatchEvent(new CustomEvent('vivet:matches-changed'));
    if (saveWarning) showError(saveWarning.message || t('error.saveFailed'));
  } catch (error) {
    const networkFailure = error instanceof TypeError || /failed to fetch|networkerror/i.test(String(error?.message || ''));
    showError(networkFailure ? t('error.connection') : (error?.message || t('error.generic')));
  } finally {
    clearInterval(progressTimer);
    progressTimer = null;
    loadingScreen.classList.add('hidden');
    document.body.style.overflow = '';
    updateReviewAvailability();
    setLoadingProgress(0);
  }
});

$('newAnalysisBtn').addEventListener('click', () => {
  setSelectedFile(null);
  resetTeamIdentity();
  showError('');
  savedReplayBar?.classList.add('hidden');
  lastViewer = null;
  lastReport = null;
  lastShareId = '';
  lastSavedMatchId = '';
  leagueFullReport = null;
  dismissedSwapKey = null;
  heatmapSelectedName = null;
  setRosterToggleState(false);
  setReplayViewActive(false);
  window.loadViewer(null);
  $('report').classList.add('hidden');
  $('leaguePanel').classList.add('hidden');
  $('leaguePanel').replaceChildren();
  $('analyzer').scrollIntoView({ behavior: 'smooth' });
});

// La plantilla de ambos equipos se guarda en una categoría plegable para no
// alargar el informe; el estado se conserva al repintar el idioma o el reset.
function setRosterToggleState(open) {
  const toggle = $('rosterToggle');
  const host = $('teamRosters');
  const card = $('rosterCard');
  if (!toggle || !host) return;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.classList.toggle('is-open', open);
  host.hidden = !open;
  card?.classList.toggle('is-open', open);
  const label = toggle.querySelector('.insight-toggle-text');
  if (label) {
    const key = open ? 'roster.toggleHide' : 'roster.toggleShow';
    label.dataset.i18n = key;
    label.textContent = t(key);
  }
}

$('rosterToggle')?.addEventListener('click', () => {
  setRosterToggleState($('rosterToggle')?.getAttribute('aria-expanded') !== 'true');
});

document.addEventListener('vivet:language', () => {
  refreshFileUI();
  renderAllTeamLogos();
  setAnalysisMode(pubMode ? 'pub' : 'match');
  if (lastReport && !$('report').classList.contains('hidden')) {
    try { renderReport(lastReport, { scroll: false }); } catch (error) { console.warn('No se pudo actualizar el informe:', error); }
  }
});

const topNavLinks = Array.from(document.querySelectorAll('.top-nav-link'));
function syncTopNav() {
  const known = new Set(topNavLinks.map(link => link.getAttribute('href')));
  if (!known.has(location.hash)) return;
  for (const link of topNavLinks) {
    const active = link.getAttribute('href') === location.hash;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
for (const link of topNavLinks) link.addEventListener('click', () => setTimeout(syncTopNav, 0));
window.addEventListener('hashchange', syncTopNav);
syncTopNav();

refreshFileUI();
renderAllTeamLogos();
setLeagueMode(true);
