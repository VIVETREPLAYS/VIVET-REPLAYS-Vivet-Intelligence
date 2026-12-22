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
let selectedFile = null;
let lastReport = null;
let progressTimer = null;
const API = '/api/replays/analyze';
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
  const n = Math.max(0, Math.min(96, value));
  $('loadingProgress').style.width = `${n}%`;
  $('loadingPercent').textContent = `${String(Math.round(n)).padStart(2, '0')}%`;
}

function showError(message) {
  $('errorMessage').textContent = message;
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

function updateReviewAvailability() {
  reviewBtn.disabled = !selectedFile || logoBusy.red || logoBusy.blue;
}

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
  if (!file.name.toLowerCase().endsWith('.hbr2')) {
    setSelectedFile(null);
    showError(t('error.fileType'));
    return;
  }
  if (file.size < 12) {
    setSelectedFile(null);
    showError(t('error.fileEmpty'));
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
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

function renderReport(data, { scroll = true } = {}) {
  if (!data?.match || !Array.isArray(data.players)) throw new Error(t('error.incompleteReport'));
  lastReport = data;
  const match = data.match;
  $('redScore').textContent = Number(match.redScore || 0);
  $('blueScore').textContent = Number(match.blueScore || 0);
  applyScoreboardIdentity(match);
  $('reportMeta').textContent = t('report.metaDetail', {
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
    time.textContent = event.time || '--:--';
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

// Reabre una repetición guardada en MIS PARTIDOS sin volver a analizar el archivo.
window.openSavedMatch = payload => {
  if (!payload?.report) return false;
  try {
    if (savedReplayBar) {
      savedReplayName.textContent = payload.report?.match?.filename || payload.match?.filename || t('matches.savedReplay');
      savedReplayBar.classList.remove('hidden');
    }
    $('report').classList.remove('hidden');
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

reviewBtn.addEventListener('click', async () => {
  if (!selectedFile) return;
  window.unlockViewerAudio?.();
  reviewBtn.disabled = true;
  savedReplayBar?.classList.add('hidden');
  $('report').classList.add('hidden');
  showError('');
  showTeamError('');
  loadingScreen.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setLoadingProgress(3);
  let progress = 3;
  clearInterval(progressTimer);
  progressTimer = setInterval(() => { progress = Math.min(92, progress + (progress < 35 ? 3 : 1)); setLoadingProgress(progress); }, 420);
  try {
    const form = new FormData();
    form.append('file', selectedFile);
    form.append('redName', redTeamNameInput?.value.trim() || '');
    form.append('blueName', blueTeamNameInput?.value.trim() || '');
    if (teamLogos.red) form.append('redLogo', teamLogos.red);
    if (teamLogos.blue) form.append('blueLogo', teamLogos.blue);
    const response = await fetch(API, { method: 'POST', body: form, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    let payload;
    try { payload = await response.json(); } catch { throw new Error(t('error.badResponse', { status: response.status })); }
    if (!response.ok) throw new Error(I18N.apiError(payload, 'error.generic'));
    if (!payload.ok || !payload.report) throw new Error(t('error.invalidReport'));
    setLoadingProgress(100);
    await new Promise(resolve => setTimeout(resolve, 500));
    renderReport(payload.report);
    window.loadViewer(payload.viewer, payload.report);
    if (payload.matchSaved) document.dispatchEvent(new CustomEvent('vivet:matches-changed'));
  } catch (error) {
    const networkFailure = error instanceof TypeError || /failed to fetch|networkerror/i.test(String(error?.message || ''));
    showError(networkFailure ? t('error.connection') : (error?.message || t('error.generic')));
  } finally {
    clearInterval(progressTimer);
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
  window.loadViewer(null);
  $('report').classList.add('hidden');
  $('analyzer').scrollIntoView({ behavior: 'smooth' });
});

document.addEventListener('vivet:language', () => {
  refreshFileUI();
  renderAllTeamLogos();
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
