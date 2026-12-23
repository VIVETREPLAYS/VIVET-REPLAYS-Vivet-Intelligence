(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const viewer = $('viewer');
  const canvas = $('pitchCanvas');
  if (!viewer || !canvas) return;

  const ctx = canvas.getContext('2d');
  const stage = $('viewerStage');
  const chatBox = $('viewerChat');
  const chatOverlay = $('viewerChatOverlay');
  const chatOverlayList = $('viewerChatOverlayList');
  const chatOverlayToggle = $('viewerChatOverlayToggle');
  const playButton = $('viewerPlay');
  const seekInput = $('viewerSeek');
  const goalTrack = $('viewerGoalTrack');
  const timeLabel = $('viewerTime');
  const timeTotalLabel = $('viewerDuration');
  const seekWrap = $('viewerSeekWrap');
  const seekPreview = $('viewerSeekPreview');
  const speedSelect = $('viewerSpeed');
  const muteButton = $('viewerMute');
  const muteLabel = $('viewerMuteLabel');
  const playLabel = $('viewerPlayLabel');
  const audioHint = $('viewerAudioHint');
  const exportToggle = $('viewerExportToggle');
  const exportMenu = $('viewerExportMenu');
  const exportNow = $('viewerExportNow');
  const exportFull = $('viewerExportFull');
  const exportGoalToggle = $('viewerExportGoalToggle');
  const exportGoals = $('viewerExportGoals');
  const exportGoalHint = $('viewerExportGoalHint');
  const exportHud = $('viewerExportHud');
  const exportRec = $('viewerExportRec');
  const exportLabel = $('viewerExportLabel');
  const exportElapsed = $('viewerExportElapsed');
  const exportProgress = $('viewerExportProgress');
  const exportDetail = $('viewerExportDetail');
  const exportStop = $('viewerExportStop');
  if (exportMenu && exportMenu.parentElement !== document.body) document.body.appendChild(exportMenu);
  const pauseOverlay = $('viewerPauseOverlay');
  const fullscreenButton = $('viewerFullscreen');
  const goalBanner = $('viewerGoal');
  const leagueAlert = $('viewerLeagueAlert');
  const leagueAlertIcon = $('viewerLeagueIcon');
  const leagueAlertTitle = $('viewerLeagueTitle');
  const leagueAlertText = $('viewerLeagueText');
  const leagueAlertReset = $('viewerLeagueReset');
  const leagueAlertKeep = $('viewerLeagueKeep');
  const leagueAlertDismiss = $('viewerLeagueDismiss');
  const gamePauseAlert = $('viewerGamePauseAlert');
  const gamePauseAlertText = $('viewerGamePauseText');
  const I18N = window.VIVET_I18N;
  const t = (key, vars) => I18N.t(key, vars);
  const modeButtons = Array.from(document.querySelectorAll('[data-view-mode]'));
  const camButtons = Array.from(document.querySelectorAll('[data-view-cam]'));
  const visual = $('viewerVisual') || stage;
  const coachToggle = $('viewerCoachToggle');
  const coachToolbar = $('coachToolbar');
  const coachCanvas = $('coachCanvas');
  const coachCtx = coachCanvas?.getContext('2d') || null;
  const coachToolButtons = Array.from(document.querySelectorAll('[data-coach-tool]'));
  const coachColorButtons = Array.from(document.querySelectorAll('[data-coach-color]'));
  const coachWidthInput = $('coachWidth');
  const coachClearButton = $('coachClear');
  const COACH_COLORS = ['#ff5a4f', '#56a8ff', '#f4cc4d', '#ffffff'];
  let coachEnabled = false;
  let coachTool = 'pen';
  let coachColor = COACH_COLORS[0];
  let coachWidth = 4;
  let coachStrokes = [];
  let coachDraft = null;
  let coachPointer = null;
  const CAM_ZOOMS = [1, 1.28, 1.62, 2.35, 2.8];
  const EXTRAPOLATION_OPTIONS = [0, 50, 100, 150, 200];
  const camAutoButton = $('viewerCamAuto');
  const extrapSelect = $('viewerExtrapolation');
  let camPreference = readNumberPref('vivet:viewer-cam', 1, 1, CAM_ZOOMS.length);
  let camLevel = camPreference;
  let camAuto = readBoolPref('vivet:viewer-cam-auto', true);
  let camX = 0;
  let camY = 0;
  let camZoomCurrent = 1;
  let camTickPrev = null;
  let camReady = false;
  let mapSizeLevel = 1;
  let extrapolationMs = readExtrapolationPreference();
  const chatFilterButtons = Array.from(document.querySelectorAll('[data-chat-filter]'));
  const pubPanel = $('pubPanel');
  const pubPanelToggle = $('pubPanelToggle');
  const pubPanelBody = $('pubPanelBody');
  let pubPanelCollapsed = true;
  const pubSummary = $('pubSummary');
  const pubPlayerFilter = $('pubPlayerFilter');
  const pubActivity = $('pubActivity');
  const pubAuditList = $('pubAuditList');
  const pubCopyButton = $('pubCopyButton');
  const pubCopyStatus = $('pubCopyStatus');
  const pubPlayerSummary = $('pubPlayerSummary');
  const pubMessageSearch = $('pubMessageSearch');
  const pubMessageSearchInput = $('pubMessageSearchInput');
  const pubMessageSearchStatus = $('pubMessageSearchStatus');
  const TAU = Math.PI * 2;
  // Lista base de toxicidad ES/EN/PT. Antes de comparar se quitan acentos,
  // separadores, mayúsculas, leetspeak básico y letras repetidas para cubrir
  // variantes censuradas como "p.u.t.a", "m1erda" o "miiierda".
  const TOXIC_TERMS = [
    'mierda', 'puto', 'puta', 'putos', 'putas', 'joder', 'jodete', 'jodido', 'jodida',
    'cojones', 'pendejo', 'pendeja', 'pendejos', 'pendejas', 'pendejada', 'pendejadas',
    'pendejito', 'pendejita', 'culero', 'culera', 'verga', 'chinga', 'chingar', 'chingada',
    'chingado', 'chingados', 'chingadera', 'pinche', 'pinchi', 'pajero', 'pajera', 'idiota',
    'imbecil', 'imbeciles', 'retrasado', 'retrasada', 'subnormal', 'marico', 'marica', 'marika',
    'marikon', 'marikona', 'maricon', 'cabron', 'cabrona', 'cabrones', 'mamada', 'mamadas',
    'ojete', 'ojetes', 'putito', 'putita', 'putitos', 'putitas', 'careverga', 'carepicha',
    'malparido', 'malparida', 'gonorrea', 'pirobo', 'hijodeputa', 'hijueputa',
    'fuck', 'fucking', 'fucked', 'fucker', 'shit', 'bullshit', 'bitch', 'asshole',
    'bastard', 'dick', 'cunt', 'pussy', 'slut', 'whore', 'retard', 'retarded', 'moron',
    'stfu', 'kys', 'nigger', 'nigga', 'faggot', 'sonofabitch',
    'merda', 'caralho', 'porra', 'foder', 'foda', 'fodase', 'buceta', 'viado', 'viada',
    'cuzao', 'otario', 'otaria', 'arrombado', 'babaca', 'corno', 'filhodaputa'
  ];
  const TOXIC_PATTERN = new RegExp(`(?:^|[^a-z0-9])(?:${TOXIC_TERMS.join('|')})(?=$|[^a-z0-9])`, 'i');
  function normalizeToxicBase(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[013457@$]/g, char => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' }[char] || char));
  }
  function compactToxicText(value) {
    return normalizeToxicBase(value)
      .replace(/[^a-z0-9]/g, '')
      .replace(/(.)\1+/g, '$1');
  }
  function spacedToxicText(value) {
    return normalizeToxicBase(value)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/(.)\1+/g, '$1');
  }
  function isToxicText(value) {
    const compact = compactToxicText(value);
    const spaced = spacedToxicText(value);
    return (Boolean(compact) && TOXIC_PATTERN.test(compact))
      || (Boolean(spaced) && TOXIC_PATTERN.test(spaced));
  }
  // Al pulsar un gol se retrocede tres segundos para ver la jugada completa.
  const GOAL_SEEK_BACK_TICKS = 3 * 60;

  let data = null;
  let report = null;
  let pos = 0;
  let playing = false;
  // `paused` y `scrubbing` bloquean por completo cualquier disparo de audio.
  // Se mantienen separados de `playing` para poder silenciar la línea de tiempo
  // sin alterar la posición ni el estado de reproducción.
  let paused = true;
  let scrubbing = false;
  let lastFrameTime = 0;
  let timeline = [];
  let goalPairs = [];
  let scoreResetTicks = [];
  let soundCursor = 0;
  let lastChatSignature = '';
  let lastChatOverlaySignature = '';
  let lastHudSignature = '';
  let chatRenderVersion = 0;
  let chatMessages = [];
  let chatFilter = 'all';
  let chatOverlayVisible = false;
  let pubEvents = [];
  let pubSelectedPlayer = '';
  let pubEvidenceText = '';
  let pubCopyTimer = 0;
  let viewMode = readViewMode();
  let goalFlashTimer = 0;
  let kickFxAt = -Infinity;
  let scene = null;
  let sceneKey = '';
  let background = null;
  let backgroundKey = '';
  let metrics = null;
  let leagueAlertSignature = '';
  let leagueAlertKey = '';
  let leagueAlertDismissedKey = '';
  let gamePauseAlertKey = '';
  let exportMenuOpen = false;
  let exportMenuHome = null;
  let exportSession = null;
  let exportNoticeTimer = 0;
  let exportNotice = null;

  let muted = readMuted();
  let audio = null;
  let masterGain = null;
  let crowdGain = null;
  let audioDestination = null;
  let masterOutputConnected = false;
  let exportOutputConnected = false;
  let crowdSource = null;
  const activeSamples = new Set();
  let soundBuffers = {};
  let soundLoading = null;
  let soundFailed = false;

  function readMuted() {
    try { return window.localStorage.getItem('vivet:viewer-muted') === '1'; } catch { return false; }
  }

  function writeMuted() {
    try { window.localStorage.setItem('vivet:viewer-muted', muted ? '1' : '0'); } catch { /* almacenamiento no disponible */ }
  }

  function readViewMode() {
    try {
      return window.localStorage.getItem('vivet:viewer-mode') === 'original' ? 'original' : 'advanced';
    } catch {
      return 'advanced';
    }
  }

  function writeViewMode() {
    try { window.localStorage.setItem('vivet:viewer-mode', viewMode); } catch { /* almacenamiento no disponible */ }
  }

  function readBoolPref(key, fallback) {
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : value === '1';
    } catch { return fallback; }
  }

  function readExtrapolationPreference() {
    const value = readNumberPref('vivet:extrapolation', 0, 0, 200);
    return EXTRAPOLATION_OPTIONS.includes(value) ? value : 0;
  }

  function readNumberPref(key, fallback, min, max) {
    try {
      const value = Number(window.localStorage.getItem(key));
      if (!Number.isFinite(value)) return fallback;
      return Math.max(min, Math.min(max, Math.round(value)));
    } catch { return fallback; }
  }

  function writeNumberPref(key, value) {
    try { window.localStorage.setItem(key, String(value)); } catch { /* almacenamiento no disponible */ }
  }

  function detectMapSize(stadium) {
    const name = String(stadium?.name || '').trim();
    let size = 1;
    let match = /(?:^|[^a-z0-9])x\s*(\d{1,2})\b/i.exec(name);
    if (match) size = Math.max(size, Math.min(11, Number(match[1]) || 1));
    match = /(\d{1,2})\s*vs?\s*(\d{1,2})/i.exec(name);
    if (match) size = Math.max(size, Math.min(11, Number(match[1]) || 1));
    match = /\bRS(\d{1,2})\b/i.exec(name);
    if (match) size = Math.max(size, Math.min(11, Number(match[1]) || 1));
    const width = Math.max(Number(stadium?.w) || 0, Number(stadium?.width) || 0);
    const byWidth = width >= 1600 ? 11 : width >= 1200 ? 7 : width >= 900 ? 5
      : width >= 680 ? 4 : width >= 540 ? 3 : width >= 450 ? 2 : 1;
    return Math.max(size, byWidth);
  }

  function autoZoomForMapSize(size) {
    // Multiplicador sobre el encuadre base (fitZoom) que ya contiene todo el
    // campo. No depende de que el mapa sea grande: cualquier mapa x1+ hace
    // seguimiento durante el juego.
    if (size >= 11) return 1.8;
    if (size >= 5) return 1.62;
    if (size >= 4) return 1.5;
    if (size >= 3) return 1.42;
    return 1.3;
  }

  // Las cámaras 4 y 5 solo se habilitan en mapas superiores a x4.
  function maxManualCamLevel() {
    return mapSizeLevel > 4 ? CAM_ZOOMS.length : 3;
  }

  function camZoom() { return CAM_ZOOMS[camLevel - 1] || 1; }

  function syncCamUi() {
    const maxLevel = maxManualCamLevel();
    if (camLevel > maxLevel) {
      camLevel = maxLevel;
      camPreference = maxLevel;
      camReady = false;
    }
    for (const button of camButtons) {
      const level = Number(button.dataset.viewCam);
      const active = !camAuto && level === camLevel;
      const unavailable = level > maxLevel;
      button.disabled = unavailable;
      button.setAttribute('aria-disabled', String(unavailable));
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
      button.removeAttribute('title');
    }
    if (camAutoButton) {
      camAutoButton.setAttribute('aria-pressed', String(camAuto));
      camAutoButton.textContent = t(camAuto ? 'viewer.zoomAutoOff' : 'viewer.zoomAutoOn');
      camAutoButton.title = t(camAuto ? 'viewer.zoomAutoOff' : 'viewer.zoomAutoOn');
    }
    if (extrapSelect) extrapSelect.value = String(extrapolationMs);
  }

  function setCamLevel(level, { persist = true, redraw = true } = {}) {
    const requested = Math.max(1, Math.min(maxManualCamLevel(), Math.round(Number(level) || 1)));
    camAuto = false;
    const next = requested;
    const changed = next !== camLevel;
    camLevel = next;
    camPreference = next;
    camTickPrev = null;
    if (persist) {
      writeNumberPref('vivet:viewer-cam', next);
      writeNumberPref('vivet:viewer-cam-auto', 0);
    }
    if (changed) camReady = false;
    syncCamUi();
    if (redraw && data) draw();
  }

  function setCamAuto(enabled, { persist = true, redraw = true } = {}) {
    const next = Boolean(enabled);
    if (next === camAuto) { syncCamUi(); return; }
    camAuto = next;
    camTickPrev = null;
    if (persist) writeNumberPref('vivet:viewer-cam-auto', next ? 1 : 0);
    syncCamUi();
    if (redraw && data) draw();
  }

  function smoothStep(t) {
    const x = Math.max(0, Math.min(1, Number(t) || 0));
    return x * x * (3 - 2 * x);
  }

  // Tres fases de cámara: saque con campo completo, juego con seguimiento
  // automático y salida suave al campo completo tras cada gol.
  function autoCameraZoom(tick, ballX = 0, ballY = 0, ballSpeed = 0) {
    const playZoom = autoZoomForMapSize(mapSizeLevel);
    // El estado de cámara se deduce directamente del balón, sin condiciones
    // por tamaño de mapa ni rangos precalculados que puedan quedarse obsoletos
    // en mapas pequeños como x3. Balón quieto en el centro = saque: cancha
    // completa. En cuanto se mueve, entra el seguimiento automático; tras un
    // gol, el balón vuelve al centro y la cámara interpola de regreso a 1.0.
    const restingAtCenter = Math.hypot(ballX, ballY) <= 30 && ballSpeed <= 0.1;
    if (restingAtCenter) return 1;
    return playZoom;
  }
  // Sigue al balón con suavizado; en saltos, pausas y seeks ajusta directo.
  function updateCamera(ballX, ballY, tick = 0, ballSpeed = 0) {
    if (!Number.isFinite(ballX) || !Number.isFinite(ballY) || !scene) {
      camReady = false;
      return { zoom: 1, cx: 0, cy: 0 };
    }
    const desired = camAuto ? autoCameraZoom(tick, ballX, ballY, ballSpeed) : camZoom();
    const tx = desired > 1.001 ? ballX : 0;
    const ty = desired > 1.001 ? ballY : 0;
    const dt = camTickPrev === null ? 0 : tick - camTickPrev;
    const jump = Math.abs(dt) > 90 || dt < 0;
    camTickPrev = tick;
    if (!camReady || jump || dt === 0 && camAuto && !playing) {
      camZoomCurrent = desired;
      camX = tx;
      camY = ty;
      camReady = true;
    } else {
      // Lerp estable por frame solicitado (0.08–0.12), también en pausa y
      // durante la grabación, para que el zoom nunca dé saltos bruscos.
      camZoomCurrent += (desired - camZoomCurrent) * 0.09;
      camX += (tx - camX) * 0.1;
      camY += (ty - camY) * 0.1;
    }
    if (camZoomCurrent <= 1.001) return { zoom: 1, cx: 0, cy: 0 };
    return { zoom: camZoomCurrent, cx: camX, cy: camY };
  }

  function safeText(value, fallback = '') {
    const text = typeof value === 'string' ? value.trim() : '';
    return text || fallback;
  }

  function formatTime(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  }

  // Los eventos del .hbr2 vienen en ticks absolutos desde el inicio del
  // archivo. El informe guarda el inicio del partido seleccionado para que
  // panel, chat y saltos usen siempre 0:00..duración real del partido.
  function matchStartTick() {
    const raw = report?.match?.startTick;
    if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
      return Math.max(0, Number(raw));
    }
    const startTime = Number(report?.match?.startTime);
    return Number.isFinite(startTime) && startTime > 0 ? Math.max(0, startTime * 60) : 0;
  }

  function matchDurationTicks() {
    const seconds = Number(report?.match?.duration);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 60;
    if (!data?.frames?.length) return 0;
    return Math.max(0, frameTick(data.frames.length - 1) - frameTick(0));
  }

  function matchRelativeTick(tick) {
    const raw = Number(tick);
    if (!Number.isFinite(raw)) return 0;
    const relative = Math.max(0, raw - matchStartTick());
    const duration = matchDurationTicks();
    return duration > 0 ? Math.min(relative, duration) : relative;
  }

  function matchAbsoluteTick(tick) {
    return matchStartTick() + matchRelativeTick(tick);
  }

  function padGoalClock(value) {
    const text = String(value ?? '').trim();
    const match = /^(\d+):(\d{2})$/.exec(text);
    return match ? `${match[1].padStart(2, '0')}:${match[2]}` : text;
  }

  function formatGoalTime(totalSeconds) {
    return padGoalClock(formatTime(totalSeconds));
  }

  function frameTick(index) {
    if (!data?.frames?.length) return 0;
    const safeIndex = Math.max(0, Math.min(data.frames.length - 1, Math.floor(index)));
    return Number(data.frames[safeIndex]?.tick ?? safeIndex * (Number(data.every) || 1));
  }

  // Reloj oficial HaxBall (`game.Hc`) exportado en cada fotograma. El reloj
  // viejo basado en ticks de la repetición se conserva solo como respaldo.
  function frameGameClockSeconds(frame) {
    const value = Number(frame?.gameClockSec);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  function upperBoundTick(tick) {
    let low = 0;
    let high = timeline.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (Number(timeline[middle].tick || 0) <= tick) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  // ---------------------------------------------------------------- AUDIO
  // La salida principal (altavoces) se conecta una sola vez y nunca se
  // desconecta ni se cierra. La exportación añade una rama en paralelo.
  function connectMainAudioOutput() {
    if (!audio || !masterGain || masterOutputConnected) return;
    try {
      masterGain.connect(audio.destination);
      masterOutputConnected = true;
    } catch (error) {
      console.warn('No se pudo conectar la salida principal de audio:', error);
    }
  }

  function ensureExportAudioDestination() {
    if (!audio || !masterGain) return null;
    if (!audioDestination) {
      try {
        audioDestination = audio.createMediaStreamDestination();
        exportOutputConnected = false;
      } catch (error) {
        audioDestination = null;
        console.warn('No se pudo preparar el audio para la exportación:', error);
        return null;
      }
    }
    if (!exportOutputConnected) {
      try {
        // Bifurcación en paralelo: el máster sigue alimentando los altavoces y,
        // además, envía la misma señal al destino que graba el video.
        masterGain.connect(audioDestination);
        exportOutputConnected = true;
      } catch (error) {
        audioDestination = null;
        exportOutputConnected = false;
        console.warn('No se pudo conectar el audio de la exportación:', error);
        return null;
      }
    }
    return audioDestination;
  }

  function resumeAudioContext() {
    if (!audio || audio.state === 'running' || typeof audio.resume !== 'function') return;
    try {
      const resume = audio.resume();
      if (resume && typeof resume.catch === 'function') {
        resume.catch(error => {
          console.warn('El navegador aún no permite reanudar el audio del visor:', error);
        });
      }
    } catch (error) {
      console.warn('El navegador aún no permite reanudar el audio del visor:', error);
    }
  }

  function ensureAudioGraph() {
    if (audio) {
      connectMainAudioOutput();
      ensureExportAudioDestination();
      return true;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    try {
      audio = new AudioContextClass();
      masterGain = audio.createGain();
      masterGain.gain.value = muted ? 0 : 0.85;
      connectMainAudioOutput();
      ensureExportAudioDestination();
      crowdGain = audio.createGain();
      crowdGain.gain.value = 0;
      crowdGain.connect(masterGain);
      return true;
    } catch (error) {
      console.error('No se pudo preparar el audio del visor:', error);
      audio = null;
      masterGain = null;
      crowdGain = null;
      audioDestination = null;
      masterOutputConnected = false;
      exportOutputConnected = false;
      return false;
    }
  }

  function startCrowdLoop() {
    if (!audio || crowdSource || !soundBuffers.crowd) return;
    if (paused || scrubbing || !playing || muted || !data) return;
    try {
      crowdSource = audio.createBufferSource();
      crowdSource.buffer = soundBuffers.crowd;
      crowdSource.loop = true;
      crowdSource.connect(crowdGain);
      crowdSource.start();
    } catch (error) {
      crowdSource = null;
      console.warn('No se pudo iniciar el ambiente del estadio:', error);
    }
  }

  function stopCrowdLoop() {
    if (!crowdSource) return;
    const source = crowdSource;
    crowdSource = null;
    try { source.stop(); } catch { /* la fuente ya terminó */ }
    try { source.disconnect(); } catch { /* ya desconectada */ }
  }

  function stopActiveSamples() {
    for (const sample of Array.from(activeSamples)) {
      activeSamples.delete(sample);
      try { sample.source.stop(); } catch { /* el sonido ya terminó */ }
      try { sample.source.disconnect(); } catch { /* ya desconectado */ }
      try { sample.gain.disconnect(); } catch { /* ya desconectado */ }
    }
  }

  function stopAllViewerAudio() {
    stopActiveSamples();
    stopCrowdLoop();
    if (audio && crowdGain) crowdGain.gain.setTargetAtTime(0, audio.currentTime, 0.02);
  }

  async function loadSounds() {
    if (soundLoading) return soundLoading;
    if (!ensureAudioGraph()) return false;
    soundLoading = (async () => {
      const load = async url => {
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok) throw new Error(`No se pudo cargar ${url}`);
        return audio.decodeAudioData(await response.arrayBuffer());
      };
      const [kick, goal, crowd] = await Promise.all([
        load('/sounds/haxball-kick.wav'),
        load('/sounds/haxball-goal.wav'),
        load('/sounds/haxball-crowd.ogg')
      ]);
      soundBuffers = { kick, goal, crowd };
      soundFailed = false;
      applyMix();
      updateAudioUi();
      return true;
    })().catch(error => {
      soundFailed = true;
      soundLoading = null;
      console.warn('No se pudieron cargar los sonidos del visor:', error);
      updateAudioUi();
      return false;
    });
    return soundLoading;
  }

  function applyMix() {
    if (!audio) return;
    const now = audio.currentTime;
    const crowdAllowed = Boolean(data) && playing && !paused && !scrubbing && !muted;
    if (masterGain) masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, now, 0.025);
    if (crowdGain) crowdGain.gain.setTargetAtTime(crowdAllowed ? 0.075 : 0, now, 0.18);
    if (crowdAllowed) startCrowdLoop();
    else stopCrowdLoop();
  }

  function updateAudioUi() {
    if (muteButton) {
      if (muteLabel) muteLabel.textContent = muted ? t('viewer.unmute') : t('viewer.mute');
      muteButton.setAttribute('aria-pressed', String(muted));
      muteButton.setAttribute('aria-label', muted ? t('viewer.unmuteAria') : t('viewer.muteAria'));
      muteButton.classList.toggle('is-muted', muted);
    }
    if (audioHint) {
      const running = audio?.state === 'running';
      if (soundFailed) {
        audioHint.hidden = false;
        audioHint.textContent = t('viewer.audioUnavailable');
        audioHint.disabled = true;
      } else {
        audioHint.disabled = false;
        audioHint.textContent = t('viewer.audioHint');
        audioHint.hidden = !data || muted || running;
      }
    }
  }

  async function unlockViewerAudio() {
    if (!ensureAudioGraph()) return false;
    try {
      if (audio.state === 'suspended') await audio.resume();
    } catch (error) {
      console.warn('El navegador aún no permite reproducir audio:', error);
    }
    if (audio.state !== 'running') {
      updateAudioUi();
      return false;
    }
    await loadSounds();
    applyMix();
    updateAudioUi();
    return true;
  }

  async function toggleMute() {
    muted = !muted;
    writeMuted();
    if (!muted) await unlockViewerAudio();
    applyMix();
    updateAudioUi();
  }

  function playSample(name, volume, rate = 1) {
    if (paused || scrubbing || !playing) return;
    if (!audio || audio.state !== 'running' || muted) return;
    const buffer = soundBuffers[name];
    if (!buffer) return;
    const sample = { source: null, gain: null };
    try {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = audio.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(masterGain);
      sample.source = source;
      sample.gain = gain;
      activeSamples.add(sample);
      source.onended = () => {
        activeSamples.delete(sample);
        try { source.disconnect(); } catch { /* ya desconectada */ }
        try { gain.disconnect(); } catch { /* ya desconectado */ }
      };
      source.start();
    } catch (error) {
      activeSamples.delete(sample);
      console.warn('No se pudo reproducir un sonido del partido:', error);
    }
  }

  // --------------------------------------------------------------- TIMELINE
  // Debe mantener la misma prioridad que goalClockLabel() de app.js para que
  // informe, texto copiado y marcador muestren el mismo minuto y segundo.
  function goalClockLabel(pair) {
    const event = pair?.event;
    const time = typeof event?.time === 'string' ? event.time.trim() : '';
    if (time && time !== '--:--') return padGoalClock(time);
    const hasTimeSec = event?.timeSec !== null && event?.timeSec !== undefined && event?.timeSec !== '';
    const timeSec = Number(event?.timeSec);
    if (hasTimeSec && Number.isFinite(timeSec) && timeSec >= 0) return formatGoalTime(timeSec);
    const hasGameClockSec = event?.gameClockSec !== null && event?.gameClockSec !== undefined && event?.gameClockSec !== '';
    const gameClockSec = Number(event?.gameClockSec);
    if (hasGameClockSec && Number.isFinite(gameClockSec) && gameClockSec >= 0) return formatGoalTime(gameClockSec);
    const hasGameTicks = event?.gameTicks !== null && event?.gameTicks !== undefined && event?.gameTicks !== '';
    const gameTicks = Number(event?.gameTicks);
    if (hasGameTicks && Number.isFinite(gameTicks) && gameTicks >= 0) return formatGoalTime(gameTicks / 60);
    const hasTick = event?.tick !== null && event?.tick !== undefined && event?.tick !== '';
    const tick = Number(event?.tick);
    if (hasTick && Number.isFinite(tick) && tick >= 0) return formatGoalTime(tick / 60);
    return formatGoalTime(Number(pair?.tick || 0) / 60);
  }

  function buildTimeline() {
    const reportGoals = (report?.events || []).filter(event => event && (event.type === 'GOL' || event.type === 'Gol'));
    const sounds = Array.isArray(data?.sounds) ? data.sounds.slice() : [];
    sounds.sort((a, b) => Number(a?.tick || 0) - Number(b?.tick || 0));
    // Los eventos nuevos traen el tick real del gol en el replay. En ese caso
    // el evento del informe manda: no emparejamos los sonidos de gol por orden,
    // porque el visor puede contener más goles que el fragmento seleccionado.
    const goalsWithTick = reportGoals.filter(event =>
      event.tick !== null && event.tick !== undefined && Number.isFinite(Number(event.tick)));
    if (reportGoals.length && goalsWithTick.length === reportGoals.length) {
      const goalItems = reportGoals.map((event, goalIndex) => ({
        tick: Number(event.tick),
        type: 'goal',
        team: event.team || null,
        event,
        goalIndex
      }));
      const nonGoalSounds = sounds.filter(sound => sound?.type !== 'goal');
      timeline = [...nonGoalSounds, ...goalItems]
        .sort((a, b) => Number(a?.tick || 0) - Number(b?.tick || 0));
    } else {
      let goalNumber = 0;
      timeline = sounds.map(sound => {
        const isGoal = sound?.type === 'goal';
        const item = { ...sound, goalIndex: isGoal ? goalNumber : null };
        if (isGoal) {
          item.event = reportGoals[goalNumber] || null;
          goalNumber += 1;
        }
        return item;
      });
    }
    goalPairs = timeline
      .filter(item => item.type === 'goal')
      .map(item => ({
        tick: Number(item.tick || 0),
        team: item.team || item.event?.team || null,
        event: item.event || null
      }));
    const resets = Array.isArray(report?.match?.scoreResets)
      ? report.match.scoreResets
      : (report?.league?.events || []).filter(event => (
        event.type === 'rr' && event.selected !== false
      )).map(event => event.tick);
    scoreResetTicks = [...new Set(resets
      .map(tick => Number(tick))
      .filter(Number.isFinite))]
      .sort((a, b) => a - b);
    buildPubEvents();
    renderGoalMarkers();
  }

  function goalSide(team) {
    const value = String(team || '').trim().toLowerCase();
    return value === 'blue' || value === 'azul' || value === '2' ? 'blue' : 'red';
  }

  function addMarkerBadge(marker) {
    const badge = document.createElement('span');
    badge.className = 'viewer-mark-badge';
    badge.setAttribute('aria-hidden', 'true');
    marker.appendChild(badge);
    return marker;
  }

  // Marcas rojas y azules en la línea de tiempo: cada gol queda resaltado en
  // su color y se puede pulsar para saltar directamente a ese momento.
  function renderGoalMarkers() {
    if (!goalTrack) return;
    goalTrack.replaceChildren();
    if (!data?.frames?.length) return;
    const lastFrameIndex = Math.max(0, data.frames.length - 1);
    // Un mismo gol puede llegar repetido desde el informe, los sonidos o el
    // evento de sala con ticks separados por unos frames. Se dibuja una sola
    // marca por gol agrupando las repeticiones cercanas en el tiempo.
    let lastGoalMarkTick = null;
    for (const pair of goalPairs) {
      const tick = Number(pair.tick);
      if (!Number.isFinite(tick)) continue;
      if (lastGoalMarkTick !== null && Math.abs(tick - lastGoalMarkTick) <= 5 * 60) continue;
      lastGoalMarkTick = tick;
      const side = goalSide(pair.event?.team || pair.team);
      const ownGoal = Boolean(pair.event?.ownGoal)
        || /\(own goal\)|en propia puerta|contra/i.test(String(pair.event?.player || pair.event?.description || ''));
      const score = scoreAtTick(tick);
      const label = `${I18N.teamName(side, report)}${score ? ` ${Number(score.red) || 0}-${Number(score.blue) || 0}` : ''}${ownGoal ? t('viewer.ownGoal') : ''}`;
      const clock = goalClockLabel(pair);
      // La pista del visor se mueve por índice de trama, no por tick bruto.
      // Usamos el mismo índice para que la marca y la bolita coincidan.
      const markerFrame = lowerBoundTick(tick);
      const percent = lastFrameIndex > 0 ? (markerFrame / lastFrameIndex) * 100 : 0;
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = `viewer-goal-mark ${side}${ownGoal ? ' own-goal' : ''}`;
      marker.style.left = `${percent}%`;
      marker.tabIndex = -1;
      addMarkerBadge(marker);
      const tooltip = `${t('viewer.goal')} · ${clock} · ${label} · ${t('viewer.goalJump')}`;
      // Sin recuadro al pasar el mouse sobre la marca: el tiempo se consulta
      // únicamente en la línea de tiempo.
      marker.setAttribute('aria-label', tooltip);
      marker.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (!data?.frames?.length) return;
        // El marcador usa el instante exacto del gol para calcular la pista,
        // pero el salto comienza dos segundos antes para mostrar la jugada.
        hideGoal();
        seekViewerToTick(Math.max(0, tick - GOAL_SEEK_BACK_TICKS));
        if (playing && pos >= data.frames.length - 1) setPlaying(false);
        lastFrameTime = performance.now();
      });
      goalTrack.appendChild(marker);
    }
  }

  // --------------------------------------------------------------- MODO PUB
  function isPubMode() {
    return String(report?.match?.mode || '').toLowerCase() === 'pub';
  }

  function pubContextFor(tick, playerName, toxicChats) {
    const time = Number(tick) || 0;
    const recentGoal = goalPairs
      .filter(item => item.tick <= time && time - item.tick <= 30 * 60)
      .sort((a, b) => b.tick - a.tick)[0];
    if (recentGoal) return recentGoal.event?.ownGoal ? 'og' : 'goal';
    const normalizedName = String(playerName || '').trim().toLowerCase();
    const recentToxic = toxicChats.some(message =>
      message.tick <= time
      && time - message.tick <= 90 * 60
      && String(message.name || '').trim().toLowerCase() === normalizedName);
    return recentToxic ? 'argument' : 'none';
  }

  function pubNameKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  function pubDedupeKey(kind, tick, name, text, approximate = true) {
    const second = approximate
      ? Math.floor(matchRelativeTick(tick) / 60)
      : Number(matchRelativeTick(tick)) / 60;
    return [
      kind,
      second,
      pubNameKey(name),
      String(text || '').trim()
    ].join('|');
  }

  function pubIncidentPlayer(event) {
    return pubNameKey(event?.name || event?.actorName || '');
  }

  // Un mismo incidente puede llegar por el informe y por los eventos de sala,
  // a veces con uno o dos segundos de diferencia. Se conserva el primero y se
  // descarta cualquier repetición del mismo tipo y jugador dentro de ±2 s.
  function dedupePubList(items, allowDifferentText = false) {
    const sorted = items.slice().sort((a, b) => Number(a.tick || 0) - Number(b.tick || 0));
    const kept = [];
    const buckets = new Map();
    for (const item of sorted) {
      // Cada mensaje tóxico cuenta como incidencia propia, aunque el mismo
      // jugador repita el insulto en menos de dos segundos.
      if (item.kind === 'toxic') {
        kept.push(item);
        continue;
      }
      const kind = pubEventKindClass(item);
      const player = pubIncidentPlayer(item);
      const bucketKey = `${kind}|${player}`;
      const second = Number(matchRelativeTick(item.tick)) / 60;
      const isChat = kind === 'chat' || kind === 'context';
      const textKey = allowDifferentText && isChat ? String(item.message ?? item.text ?? '') : '';
      const list = buckets.get(bucketKey) || [];
      const duplicate = list.some(entry => (
        Math.abs(entry.second - second) <= 2
        && (!textKey || entry.textKey === textKey)
      ));
      if (duplicate) continue;
      list.push({ second, textKey });
      buckets.set(bucketKey, list);
      kept.push(item);
    }
    return kept;
  }

  function dedupePubEvents() {
    pubEvents = dedupePubList(pubEvents, false);
  }

  function parsePauseChatMessage(raw) {
    const text = String(raw || '').trim();
    const resume = text.match(/^(?:reanudado|reanudada|resumed|retomado|retomada)\b(?:\s+(?:por|by)\s+(.+?))?\.?$/i);
    if (resume) return { paused: false, actor: (resume[1] || '').trim() };
    const pause = text.match(/^(?:partido\s+|match\s+)?(?:pausado|pausada|paused|pausa)\b(?:\s+(?:por|by)\s+(.+?))?\.?$/i);
    if (pause) return { paused: true, actor: (pause[1] || '').trim() };
    return null;
  }

  function buildPubEvents() {
    pubEvents = [];
    const toxicChats = chatMessages
      .filter(message => message.kind === 'player' && message.toxic)
      .sort((a, b) => a.tick - b.tick);

    // Autogoles del informe: el autor es siempre el jugador que la metió.
    for (const event of report?.events || []) {
      const isGoal = event && (event.type === 'GOL' || event.type === 'Gol');
      if (!isGoal) continue;
      const ownGoal = Boolean(event.ownGoal) || /\(own goal\)|en propia puerta|contra/i.test(String(event.player || ''));
      if (!ownGoal) continue;
      pubEvents.push({
        tick: Number(event.tick || 0),
        kind: 'og',
        name: safeText(String(event.player || '').replace(/\s*\([^)]*(?:own goal|propia|contra)[^)]*\)\s*/i, ''), t('player.defaultName')),
        team: event.team || null,
        text: t('pub.event.og')
      });
    }

    for (const message of toxicChats) {
      pubEvents.push({
        tick: Number(message.tick || 0),
        kind: 'toxic',
        name: message.name || t('player.defaultName'),
        message: message.message || '',
        toxic: true,
        text: t('pub.event.toxic')
      });
    }

    const roomEvents = Array.isArray(data?.roomEvents) ? data.roomEvents : [];
    for (const raw of roomEvents) {
      if (!raw || typeof raw !== 'object') continue;
      const kind = String(raw.kind || '').toLowerCase();
      if (!['join', 'quit', 'kick', 'ban', 'admin', 'team'].includes(kind)) continue;
      const tick = Number(raw.tick ?? raw.t ?? 0);
      const name = safeText(raw.name || raw.playerName || raw.nick, t('player.defaultName'));
      const event = {
        tick,
        kind,
        name,
        actorName: safeText(raw.actorName || raw.actor_name || raw.actor || ''),
        playerId: raw.playerId ?? raw.player_id ?? null,
        action: raw.action || '',
        team: raw.team || '',
        paused: raw.paused === true,
        reason: safeText(raw.reason || raw.message || ''),
        text: ''
      };
      if (kind === 'quit' || kind === 'kick' || kind === 'ban') {
        event.context = pubContextFor(tick, name, toxicChats);
      }
      pubEvents.push(event);
    }

    // El registro de sala repite solicitudes de pausa que no siempre se
    // aplican. Las pausas y reanudaciones reales quedan confirmadas en el chat
    // del sistema, así que la línea de tiempo se construye solo con esas.
    for (const message of chatMessages) {
      if (message.kind !== 'system') continue;
      const pause = parsePauseChatMessage(message.message);
      if (!pause) continue;
      pubEvents.push({
        tick: Number(message.tick || 0),
        kind: 'pause',
        name: '',
        actorName: pause.actor,
        team: '',
        paused: pause.paused,
        text: ''
      });
    }
    pubEvents.sort((a, b) => Number(a.tick || 0) - Number(b.tick || 0));
    dedupePubEvents();
  }

  function pubKindLabel(event) {
    if (event.kind === 'pause') return t(event.paused ? 'pub.event.pause' : 'pub.event.resume');
    return t(`pub.event.${event.kind}`);
  }

  function pubEventText(event) {
    const name = event.name || t('player.defaultName');
    const actor = event.actorName || '';
    if (event.kind === 'og') return `${name} · ${t('pub.event.og')}`;
    if (event.kind === 'toxic') return `${name}: ${event.message || ''}`;
    if (event.kind === 'join') return `${name} ${t('pub.event.join')}`;
    if (event.kind === 'quit' || event.kind === 'kick' || event.kind === 'ban') {
      const context = t(`pub.after.${event.context || 'none'}`);
      const reason = event.reason ? ` · ${event.reason}` : '';
      return `${name} ${pubKindLabel(event).toLowerCase()} ${context}${reason}`;
    }
    if (event.kind === 'team') {
      const team = t(`pub.team.${event.team || 'Spectators'}`);
      return [actor, t('pub.action.team'), name, '→', team].filter(Boolean).join(' ');
    }
    if (event.kind === 'pause') {
      return [actor, t(event.paused ? 'pub.action.pause' : 'pub.action.resume')].filter(Boolean).join(' ');
    }
    if (event.kind === 'admin') {
      const action = event.action === 'owner' ? 'pub.action.owner'
        : (event.action === 'remove' ? 'pub.action.remove' : 'pub.action.grant');
      return [actor, t(action), name].filter(Boolean).join(' ');
    }
    return name;
  }

  function pubEventKindClass(event) {
    if (event.kind === 'og') return 'og';
    if (event.kind === 'pause') return 'admin';
    return event.kind;
  }

  const PUB_JUMP_PREROLL_TICKS = 132; // 2.2 s de contexto antes de la jugada.

  function jumpToPubTick(tick, { exact = false } = {}) {
    if (!data?.frames?.length) return;
    hideGoal();
    // Los eventos y el chat conservan el tick real del replay. No se recorta
    // contra la duración del reloj de juego porque los mensajes tardíos
    // quedarían todos apilados al final del partido.
    const incidentTick = Math.max(0, Number(tick) || 0);
    const targetTick = exact ? incidentTick : Math.max(matchStartTick(), incidentTick - PUB_JUMP_PREROLL_TICKS);
    seekViewerToTick(targetTick);
    if (playing && pos >= data.frames.length - 1) setPlaying(false);
    lastFrameTime = performance.now();
  }

  function pubClockSecondsAtTick(tick) {
    const frames = data?.frames;
    const target = Number(tick) || 0;
    if (!frames?.length) return Math.max(0, target / 60);
    let low = 0;
    let high = frames.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (frameTick(middle) < target) low = middle + 1;
      else high = middle;
    }
    const frame = frames[low];
    const clockSeconds = Number(frame?.gameClockSec);
    return Number.isFinite(clockSeconds) && clockSeconds >= 0
      ? clockSeconds
      : Math.max(0, (Number(frame?.tick) || target) / 60);
  }

  function appendPubRow(container, { tick, kind, label, text, toxic = false, context = false }) {
    const row = document.createElement('div');
    row.className = `pub-row${toxic ? ' is-toxic' : ''}${context ? ' is-context' : ''}`;
    row.dataset.pubTick = String(tick);
    row.dataset.pubKind = kind || '';
    const time = document.createElement('time');
    time.className = 'pub-time';
    time.textContent = formatTime(pubClockSecondsAtTick(tick));
    const badge = document.createElement('span');
    badge.className = `pub-kind ${kind || ''}`;
    badge.textContent = label;
    const copy = document.createElement('div');
    copy.className = 'pub-copy-text';
    copy.textContent = text;
    row.append(time, badge, copy);
    container.append(row);
  }

  function cyclePubPlayerEvent(kind) {
    if (!pubActivity) return;
    const rows = Array.from(pubActivity.querySelectorAll('.pub-row')).filter(row =>
      kind === 'toxic' ? row.classList.contains('is-toxic') : row.dataset.pubKind === kind);
    if (!rows.length) return;
    const current = rows.findIndex(row => row.classList.contains('is-jump-focus'));
    const target = rows[current >= 0 ? (current + 1) % rows.length : 0];
    rows.forEach(row => row.classList.remove('is-jump-focus'));
    target.classList.add('is-jump-focus');
    const tick = Number(target.dataset.pubTick);
    if (Number.isFinite(tick)) jumpToPubTick(tick);
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function selectedPubEvents() {
    if (!pubSelectedPlayer) return pubEvents.slice();
    const name = pubSelectedPlayer.trim().toLowerCase();
    return pubEvents.filter(event =>
      String(event.name || '').trim().toLowerCase() === name
      || String(event.actorName || '').trim().toLowerCase() === name);
  }

  // Los autogoles ya viven en pubEvents. Los goles normales se añaden solo a
  // la ficha del jugador para no alterar los contadores globales de la sala.
  function pubPlayerRegularGoals(name) {
    const key = pubNameKey(name);
    return (Array.isArray(report?.events) ? report.events : []).filter(event => {
      if (!event || !['GOL', 'Gol'].includes(event.type)) return false;
      const ownGoal = Boolean(event.ownGoal)
        || /\(own goal\)|en propia puerta|contra/i.test(String(event.player || ''));
      return !ownGoal && pubNameKey(event.player) === key;
    });
  }

  function buildPubActivity() {
    if (!pubSelectedPlayer) return [];
    const name = pubSelectedPlayer.trim().toLowerCase();
    const rows = [];
    // La ficha del jugador seguido solo muestra sus propios mensajes. No se
    // incluyen mensajes de contexto de otros jugadores.
    for (const message of chatMessages) {
      if (message.kind !== 'player') continue;
      if (String(message.name || '').trim().toLowerCase() !== name) continue;
      rows.push({
        tick: Number(message.tick || 0),
        kind: 'chat',
        label: 'CHAT',
        name: message.name || t('player.defaultName'),
        message: message.message || '',
        toxic: Boolean(message.toxic),
        context: false,
        text: `${message.name || t('player.defaultName')}: ${message.message || ''}`
      });
    }
    for (const goal of pubPlayerRegularGoals(pubSelectedPlayer)) {
      rows.push({
        tick: Number(goal.tick || 0),
        kind: 'goal',
        label: t('pub.event.goal'),
        name: goal.player || pubSelectedPlayer,
        toxic: false,
        context: false,
        text: goal.description || t('pub.event.goal')
      });
    }
    for (const event of pubEvents) {
      if (event.kind === 'toxic') continue;
      const matches = String(event.name || '').trim().toLowerCase() === name
        || String(event.actorName || '').trim().toLowerCase() === name;
      if (!matches) continue;
      rows.push({
        tick: Number(event.tick || 0),
        kind: event.kind,
        label: pubKindLabel(event),
        name: event.name || event.actorName || '',
        actorName: event.actorName || '',
        toxic: Boolean(event.toxic),
        context: false,
        text: pubEventText(event)
      });
    }
    rows.sort((a, b) => Number(a.tick || 0) - Number(b.tick || 0) || String(a.text).localeCompare(String(b.text)));
    return dedupePubList(rows, true);
  }

  function renderPubPlayerSummary() {
    if (!pubPlayerSummary) return;
    if (!pubSelectedPlayer) {
      pubPlayerSummary.hidden = true;
      pubPlayerSummary.replaceChildren();
      return;
    }
    const name = pubNameKey(pubSelectedPlayer);
    const matches = event => pubNameKey(event.name || event.actorName || '') === name;
    const ownGoals = pubEvents.filter(event => event.kind === 'og' && matches(event)).length;
    const insults = pubEvents.filter(event => event.kind === 'toxic' && matches(event)).length;
    const messages = chatMessages.filter(message =>
      message.kind === 'player' && pubNameKey(message.name || '') === name).length;
    const chips = [
      ['messages', messages, ''],
      ['goals', pubPlayerRegularGoals(pubSelectedPlayer).length, 'is-goals'],
      ['ownGoals', ownGoals, 'is-own'],
      ['toxic', insults, 'is-toxic']
    ];
    pubPlayerSummary.replaceChildren();
    for (const [key, value, tone] of chips) {
      const interactive = key === 'ownGoals' || key === 'toxic';
      const chip = document.createElement(interactive ? 'button' : 'div');
      if (interactive) {
        chip.type = 'button';
        chip.dataset.pubCycle = key === 'ownGoals' ? 'og' : 'toxic';
        chip.setAttribute('aria-label', `${t(`pub.playerSummary.${key}`)}: ${value}`);
      }
      chip.className = `pub-follow-chip${tone ? ` ${tone}` : ''}${interactive ? ' is-interactive' : ''}`;
      const number = document.createElement('b');
      number.textContent = String(value);
      const label = document.createElement('span');
      label.textContent = t(`pub.playerSummary.${key}`);
      chip.append(number, label);
      if (interactive) {
        chip.addEventListener('click', () => cyclePubPlayerEvent(key === 'ownGoals' ? 'og' : 'toxic'));
      }
      pubPlayerSummary.append(chip);
    }
    pubPlayerSummary.hidden = false;
  }

  function renderPubSummary() {
    if (!pubSummary) return;
    const count = kinds => pubEvents.filter(event => kinds.includes(event.kind)).length;
    const chips = [
      ['og', count(['og']), 'is-alert'],
      ['quit', count(['quit']), 'is-warn'],
      ['kick', count(['kick']), 'is-warn'],
      ['ban', count(['ban']), 'is-alert']
    ];
    pubSummary.replaceChildren();
    for (const [key, value, tone] of chips) {
      const chip = document.createElement('div');
      chip.className = `pub-chip${tone ? ` ${tone}` : ''}`;
      const number = document.createElement('b');
      number.textContent = String(value);
      const label = document.createElement('span');
      label.textContent = t(`pub.summary.${key}`);
      chip.append(number, label);
      pubSummary.append(chip);
    }
  }

  function renderPubAudit() {
    if (!pubAuditList) return;
    const events = selectedPubEvents();
    pubAuditList.replaceChildren();
    if (!events.length) {
      const empty = document.createElement('p');
      empty.className = 'pub-empty';
      empty.textContent = t('pub.empty');
      pubAuditList.append(empty);
      return;
    }
    for (const event of events) {
      appendPubRow(pubAuditList, {
        tick: event.tick,
        kind: pubEventKindClass(event),
        label: pubKindLabel(event),
        text: pubEventText(event),
        toxic: event.kind === 'toxic'
      });
    }
  }

  function renderPubActivity() {
    if (!pubActivity) return;
    pubActivity.replaceChildren();
    if (!pubSelectedPlayer) {
      pubActivity.hidden = true;
      return;
    }
    pubActivity.hidden = false;
    const title = document.createElement('h4');
    title.className = 'pub-activity-title';
    title.textContent = t('pub.activityTitle');
    pubActivity.append(title);
    const rows = buildPubActivity();
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'pub-empty';
      empty.textContent = t('pub.noActivity');
      pubActivity.append(empty);
      return;
    }
    for (const row of rows) {
      appendPubRow(pubActivity, {
        tick: row.tick,
        kind: row.kind === 'chat' ? (row.context ? 'context' : 'chat') : pubEventKindClass(row),
        label: row.label,
        text: row.text,
        toxic: row.toxic,
        context: row.context
      });
    }
  }

  function normalizePubMessageSearch(value) {
    return String(value || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  }

  function clearPubMessageSearch() {
    if (pubMessageSearchInput) pubMessageSearchInput.value = '';
    if (pubMessageSearchStatus) pubMessageSearchStatus.textContent = '';
    pubMessageSearch?.classList.remove('is-found', 'is-not-found');
    pubActivity?.querySelectorAll('.pub-row.is-search-hit').forEach(row => {
      row.classList.remove('is-search-hit');
    });
  }

  function searchPubPlayerMessage() {
    if (!pubSelectedPlayer || !pubMessageSearchInput || !pubMessageSearchStatus) return;
    const query = normalizePubMessageSearch(pubMessageSearchInput.value);
    pubMessageSearch?.classList.remove('is-found', 'is-not-found');
    pubActivity?.querySelectorAll('.pub-row.is-search-hit').forEach(row => {
      row.classList.remove('is-search-hit');
    });
    if (!query) {
      pubMessageSearchStatus.textContent = t('pub.messageSearchEmpty');
      return;
    }
    const matches = buildPubActivity().filter(row =>
      row.kind === 'chat' && normalizePubMessageSearch(row.message).includes(query));
    if (!matches.length) {
      pubMessageSearchStatus.textContent = t('pub.messageSearchNotFound');
      pubMessageSearch?.classList.add('is-not-found');
      return;
    }
    pubMessageSearchStatus.textContent = matches.length === 1
      ? t('pub.messageSearchFoundOne')
      : t('pub.messageSearchFound', { count: matches.length });
    pubMessageSearch?.classList.add('is-found');
    const rows = Array.from(pubActivity?.querySelectorAll('.pub-row') || []);
    const hits = rows.filter(row => {
      const copy = row.querySelector('.pub-copy-text');
      return copy && normalizePubMessageSearch(copy.textContent).includes(query);
    });
    hits.forEach(row => row.classList.add('is-search-hit'));
    hits[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function buildPubEvidenceText() {
    const lines = [`VIVET Replays — ${t('pub.evidenceTitle')}`];
    const file = report?.match?.filename || '';
    if (file) lines.push(file);
    lines.push(pubSelectedPlayer ? `${t('pub.filterLabel')}: ${pubSelectedPlayer}` : t('pub.allPlayers'));
    lines.push('');
    const events = selectedPubEvents();
    if (pubSelectedPlayer) {
      const activity = buildPubActivity();
      for (const row of activity) {
        const prefix = row.context ? `${t('pub.context')} ` : '';
        lines.push(`${formatTime(matchRelativeTick(row.tick) / 60)} [${row.label}] ${prefix}${row.text}`);
      }
    } else {
      for (const event of events) {
        lines.push(`${formatTime(matchRelativeTick(event.tick) / 60)} [${pubKindLabel(event)}] ${pubEventText(event)}`);
      }
    }
    return lines.join('\n');
  }

  function syncPubUi() {
    const active = isPubMode();
    if (pubPanel) pubPanel.classList.toggle('hidden', !active);
    if (viewer) viewer.classList.toggle('is-pub', active);
    if (!active) return;
    pubEvidenceText = buildPubEvidenceText();
    if (pubCopyButton) pubCopyButton.disabled = !pubEvidenceText.trim();
  }

  function syncPubPanelCollapse() {
    if (!pubPanelToggle || !pubPanelBody) return;
    pubPanelToggle.setAttribute('aria-expanded', String(!pubPanelCollapsed));
    pubPanelBody.hidden = pubPanelCollapsed;
    pubPanel?.classList.toggle('is-collapsed', pubPanelCollapsed);
    const key = pubPanelCollapsed ? 'pub.showPanel' : 'pub.hidePanel';
    pubPanelToggle.setAttribute('data-i18n', key);
    pubPanelToggle.textContent = t(key);
    pubPanelToggle.title = t(key);
  }

  function isPlaceholderPlayerName(name) {
    const value = safeText(String(name ?? ''));
    if (!value) return true;
    const lower = value.toLowerCase();
    const defaults = new Set([
      'jugador', 'player', 'jogador',
      safeText(t('player.defaultName')).toLowerCase()
    ]);
    return defaults.has(lower) || /^(?:jugador|player|jogador)\s*\d+$/i.test(value);
  }

  function collectPubPlayerNames() {
    const names = new Map();
    const add = value => {
      const name = safeText(String(value ?? ''));
      if (isPlaceholderPlayerName(name)) return;
      const key = name.toLowerCase();
      if (!names.has(key)) names.set(key, name);
    };
    for (const value of Object.values(data?.names || {})) add(value);
    for (const list of [report?.playerNames, data?.playerNames, data?.players, report?.players]) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === 'string') add(item);
        else if (item && typeof item === 'object') add(item.name || item.nick || item.playerName);
      }
    }
    for (const event of pubEvents) {
      add(event.name);
      add(event.actorName);
    }
    for (const message of chatMessages) {
      if (message.kind === 'player') add(message.name);
      else if (message.name) add(message.name);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  function renderPubPanel() {
    const active = isPubMode();
    if (pubPanel) pubPanel.classList.toggle('hidden', !active);
    if (viewer) viewer.classList.toggle('is-pub', active);
    if (!active) return;
    const sorted = collectPubPlayerNames();
    if (pubSelectedPlayer && !sorted.includes(pubSelectedPlayer)) pubSelectedPlayer = '';
    if (pubPlayerFilter) {
      pubPlayerFilter.replaceChildren();
      const all = document.createElement('option');
      all.value = '';
      all.textContent = t('pub.allPlayers');
      pubPlayerFilter.append(all);
      for (const name of sorted) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        pubPlayerFilter.append(option);
      }
      pubPlayerFilter.value = pubSelectedPlayer;
    }
    renderPubSummary();
    renderPubPlayerSummary();
    renderPubAudit();
    renderPubActivity();
    if (pubMessageSearch) pubMessageSearch.hidden = !pubSelectedPlayer;
    if (!pubSelectedPlayer) clearPubMessageSearch();
    pubEvidenceText = buildPubEvidenceText();
    if (pubCopyButton) pubCopyButton.disabled = !pubEvidenceText.trim();
  }

  function pubEvidenceActivityRows() {
    if (pubSelectedPlayer) {
      return buildPubActivity().map(row => ({
        tick: row.tick,
        kind: row.kind === 'chat' ? (row.context ? 'context' : 'chat') : pubEventKindClass(row),
        label: row.label,
        text: row.text,
        toxic: Boolean(row.toxic)
      }));
    }
    return pubEvents.map(event => ({
      tick: event.tick,
      kind: pubEventKindClass(event),
      label: pubKindLabel(event),
      text: pubEventText(event),
      toxic: Boolean(event.toxic)
    }));
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const lines = [];
    for (const rawLine of String(text || '').split(/\n/)) {
      const words = rawLine.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        continue;
      }
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(candidate).width > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) lines.push(line);
    }
    return lines.length ? lines : [''];
  }

  function canvasRoundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function pubCardBadgeColor(kind) {
    if (kind === 'toxic') return { fill: 'rgba(255, 77, 79, .18)', border: '#ff6b6b', text: '#ffd5d5' };
    if (kind === 'og') return { fill: 'rgba(232, 191, 106, .16)', border: '#e8bf6a', text: '#ffe7b0' };
    if (kind === 'kick' || kind === 'ban' || kind === 'quit') return { fill: 'rgba(255, 145, 77, .16)', border: '#ff9d57', text: '#ffe0c6' };
    if (kind === 'admin' || kind === 'pause' || kind === 'team') return { fill: 'rgba(120, 170, 255, .14)', border: '#7aa8ff', text: '#d9e7ff' };
    return { fill: 'rgba(76, 214, 202, .14)', border: '#5edbd2', text: '#d5fffb' };
  }

  function buildPubEvidenceCanvas() {
    const rows = pubEvidenceActivityRows();
    const match = report?.match || {};
    const redName = safeText(match.customRedName) || safeText(match.redName) || t('pub.card.redTeam');
    const blueName = safeText(match.customBlueName) || safeText(match.blueName) || t('pub.card.blueTeam');
    const redScore = Math.max(0, Number(match.redScore) || 0);
    const blueScore = Math.max(0, Number(match.blueScore) || 0);
    const filename = safeText(match.filename) || safeText(data?.filename) || t('pub.card.unknownFile');
    const hashSource = safeText(match.fileSha256 || report?.file?.sha256 || data?.fileSha256);
    const shortHash = hashSource ? hashSource.slice(0, 16).toUpperCase().replace(/(.{4})/g, '$1 ').trim() : t('pub.card.noHash');
    const duration = Math.max(0, Number(match.duration) || 0);
    const audited = pubSelectedPlayer || t('pub.allPlayers');
    const scale = 2;
    const width = 900;
    const padding = 44;
    const bodyWidth = width - padding * 2;
    const footerDate = new Date().toLocaleString();

    const measureCanvas = document.createElement('canvas');
    const measure = measureCanvas.getContext('2d');
    measure.font = '500 14px "DM Sans", Arial, sans-serif';
    const badgeFont = '700 10px "Orbitron", Arial, sans-serif';
    measure.font = badgeFont;
    let headerHeight = 236;
    const laidOut = rows.map(row => {
      const badge = row.label;
      const badgeWidth = Math.min(150, Math.max(72, measure.measureText(badge).width + 22));
      measure.font = '500 14px "DM Sans", Arial, sans-serif';
      const textWidth = bodyWidth - 28 - badgeWidth - 12;
      const lines = wrapCanvasText(measure, row.text, textWidth);
      const height = Math.max(42, 12 + lines.length * 18);
      return { ...row, badgeWidth, lines, height };
    });
    const bodyHeight = 28 + laidOut.reduce((sum, row) => sum + row.height + 7, 0);
    const emptyHeight = laidOut.length ? 0 : 58;
    const footerHeight = 94;
    const height = headerHeight + bodyHeight + emptyHeight + footerHeight + padding + 18;

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = Math.ceil(height) * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    const background = ctx.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, '#070c16');
    background.addColorStop(.55, '#0c1424');
    background.addColorStop(1, '#111c2f');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(width * .82, 0, 20, width * .82, 0, 420);
    glow.addColorStop(0, 'rgba(232, 191, 106, .18)');
    glow.addColorStop(1, 'rgba(232, 191, 106, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, 420);

    // Marca de agua diagonal anti-falsificación.
    ctx.save();
    ctx.globalAlpha = .045;
    ctx.fillStyle = '#d7e9ff';
    ctx.font = '700 20px "Orbitron", Arial, sans-serif';
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    for (let y = -height; y < height; y += 150) {
      for (let x = -width; x < width; x += 410) {
        ctx.fillText('VIVET REPLAYS · ACTA DE AUDITORÍA VERIFICADA', x, y);
      }
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(232, 191, 106, .74)';
    ctx.lineWidth = 2;
    canvasRoundedRect(ctx, 12, 12, width - 24, height - 24, 18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(94, 219, 210, .3)';
    ctx.lineWidth = 1;
    canvasRoundedRect(ctx, 19, 19, width - 38, height - 38, 14);
    ctx.stroke();

    // Encabezado oficial.
    const logoX = padding + 16;
    const logoY = 55;
    ctx.save();
    ctx.strokeStyle = '#e8bf6a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const angle = Math.PI / 6 + (Math.PI / 3) * i;
      const px = logoX + Math.cos(angle) * 20;
      const py = logoY + Math.sin(angle) * 20;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#f7dfad';
    ctx.font = '700 16px "Orbitron", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('V', logoX, logoY + 1);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f4f7fc';
    ctx.font = '700 18px "Orbitron", Arial, sans-serif';
    ctx.fillText(t('pub.card.title'), padding + 48, 52);
    ctx.fillStyle = '#7f93ad';
    ctx.font = '600 10px "Orbitron", Arial, sans-serif';
    ctx.fillText('VIVET REPLAYS · VERIFIED AUDIT RECORD', padding + 48, 70);
    ctx.fillStyle = '#e8bf6a';
    ctx.font = '600 11px "DM Sans", Arial, sans-serif';
    ctx.fillText(t('pub.card.subtitle'), padding + 48, 91);

    // Ficha de metadatos.
    ctx.fillStyle = 'rgba(255, 255, 255, .035)';
    canvasRoundedRect(ctx, padding, 112, bodyWidth, 100, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, .08)';
    ctx.lineWidth = 1;
    canvasRoundedRect(ctx, padding, 112, bodyWidth, 100, 12);
    ctx.stroke();

    const metadata = [
      [t('pub.card.file'), filename, 0, 28],
      ['SHA-256', shortHash, 0, 58],
      [t('pub.card.match'), `${redName} ${redScore} – ${blueScore} ${blueName}`, 1, 28],
      [t('pub.card.duration'), formatTime(duration), 1, 58],
      [t('pub.card.player'), audited, 2, 28],
      [t('pub.card.date'), footerDate, 2, 58]
    ];
    const columnWidth = bodyWidth / 3;
    metadata.forEach(([label, value, columnIndex, topOffset]) => {
      const x = padding + 16 + columnIndex * columnWidth;
      const y = 112 + topOffset;
      ctx.fillStyle = '#7f93ad';
      ctx.font = '700 9px "Orbitron", Arial, sans-serif';
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#e8eef8';
      ctx.font = '600 13px "DM Sans", Arial, sans-serif';
      ctx.fillText(String(value).slice(0, 62), x, y + 20);
    });

    // Cabecera del cuerpo cronológico.
    let y = headerHeight + 6;
    ctx.fillStyle = '#e8bf6a';
    ctx.font = '700 11px "Orbitron", Arial, sans-serif';
    ctx.fillText(t('pub.card.timeline'), padding, y);
    y += 12;
    ctx.fillStyle = 'rgba(255, 255, 255, .07)';
    ctx.fillRect(padding, y, bodyWidth, 1);
    y += 14;

    if (!laidOut.length) {
      ctx.fillStyle = '#9aabc0';
      ctx.font = '500 14px "DM Sans", Arial, sans-serif';
      ctx.fillText(t('pub.noActivity'), padding, y + 24);
      y += emptyHeight;
    }

    for (const row of laidOut) {
      const badgeColor = pubCardBadgeColor(row.kind);
      ctx.fillStyle = 'rgba(255, 255, 255, .025)';
      canvasRoundedRect(ctx, padding, y - 12, bodyWidth, row.height, 7);
      ctx.fill();
      const timeText = formatTime(matchRelativeTick(row.tick) / 60);
      ctx.fillStyle = '#8ea1b8';
      ctx.font = '600 11px "DM Sans", Arial, sans-serif';
      ctx.fillText(timeText, padding + 12, y + 8);

      const badgeX = padding + 58;
      const badgeY = y - 4;
      ctx.fillStyle = badgeColor.fill;
      canvasRoundedRect(ctx, badgeX, badgeY, row.badgeWidth, 21, 5);
      ctx.fill();
      ctx.strokeStyle = badgeColor.border;
      ctx.lineWidth = 1;
      canvasRoundedRect(ctx, badgeX, badgeY, row.badgeWidth, 21, 5);
      ctx.stroke();
      ctx.fillStyle = badgeColor.text;
      ctx.font = badgeFont;
      ctx.fillText(row.label, badgeX + 10, badgeY + 14);

      ctx.fillStyle = row.toxic ? '#ffb0b0' : '#e7edf7';
      ctx.font = '500 14px "DM Sans", Arial, sans-serif';
      const textX = badgeX + row.badgeWidth + 12;
      row.lines.forEach((line, index) => {
        ctx.fillText(line, textX, y + 12 + index * 18);
      });
      y += row.height + 7;
    }

    // Pie verificable.
    const footerY = height - footerHeight - padding + 10;
    ctx.fillStyle = 'rgba(232, 191, 106, .09)';
    canvasRoundedRect(ctx, padding, footerY, bodyWidth, 68, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 191, 106, .35)';
    ctx.lineWidth = 1;
    canvasRoundedRect(ctx, padding, footerY, bodyWidth, 68, 10);
    ctx.stroke();
    ctx.fillStyle = '#e8bf6a';
    ctx.font = '700 11px "Orbitron", Arial, sans-serif';
    ctx.fillText('VIVET REPLAYS', padding + 16, footerY + 25);
    ctx.fillStyle = '#c5d3e3';
    ctx.font = '500 11px "DM Sans", Arial, sans-serif';
    ctx.fillText(t('pub.card.footer'), padding + 16, footerY + 43);
    ctx.fillStyle = '#7f93ad';
    ctx.font = '500 10px "DM Sans", Arial, sans-serif';
    ctx.fillText(`${footerDate} · ${t('pub.card.watermark')}`, padding + 16, footerY + 59);
    return { canvas, filename: `vivet-evidencia-${canvasSafeName(pubSelectedPlayer || 'todos')}.png` };
  }

  function canvasSafeName(value) {
    return String(value || 'todos')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .toLowerCase() || 'todos';
  }

  function downloadBlobFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function canvasToPngBlob(canvas) {
    return new Promise(resolve => {
      try {
        canvas.toBlob(blob => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    });
  }

  async function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* se intenta con el método heredado */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.append(area);
    try {
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      return copied;
    } catch {
      area.remove();
      return false;
    }
  }

  async function copyPubEvidence() {
    if (!pubEvidenceText) {
      if (pubCopyStatus) pubCopyStatus.textContent = t('pub.copyEmpty');
      return;
    }
    let copied = false;
    let downloaded = false;
    let imageCopied = false;
    try {
      const { canvas, filename } = buildPubEvidenceCanvas();
      const blob = await canvasToPngBlob(canvas);
      if (blob) {
        try {
          if (navigator.clipboard?.write && window.ClipboardItem) {
            await navigator.clipboard.write([new ClipboardItem({
              'text/plain': new Blob([pubEvidenceText], { type: 'text/plain' }),
              'image/png': blob
            })]);
            copied = true;
            imageCopied = true;
          }
        } catch { /* el portapapeles de imagen es opcional */ }
        downloadBlobFile(blob, filename);
        downloaded = true;
      }
    } catch { /* la evidencia textual sigue siendo el respaldo */ }
    if (!copied) copied = await copyTextToClipboard(pubEvidenceText);
    if (pubCopyStatus) {
      const key = copied && downloaded
        ? 'pub.copyDownloaded'
        : imageCopied
          ? 'pub.copyImageOk'
          : copied ? 'pub.copyOk' : 'pub.copyError';
      pubCopyStatus.textContent = t(key);
      pubCopyStatus.classList.toggle('is-error', !copied);
    }
    window.clearTimeout(pubCopyTimer);
    pubCopyTimer = window.setTimeout(() => {
      if (pubCopyStatus) {
        pubCopyStatus.textContent = '';
        pubCopyStatus.classList.remove('is-error');
      }
    }, 3600);
  }

  function startScore() {
    const start = report?.match?.startScore;
    if (Array.isArray(start)) {
      return { red: Math.max(0, Number(start[0]) || 0), blue: Math.max(0, Number(start[1]) || 0) };
    }
    return {
      red: Math.max(0, Number(start?.red) || 0),
      blue: Math.max(0, Number(start?.blue) || 0)
    };
  }

  function scoreAtTick(tick) {
    const score = startScore();
    let resetIndex = 0;
    let hasReset = false;
    for (const pair of goalPairs) {
      if (pair.tick > tick) break;
      while (resetIndex < scoreResetTicks.length && scoreResetTicks[resetIndex] <= pair.tick) {
        score.red = 0;
        score.blue = 0;
        hasReset = true;
        resetIndex += 1;
      }
      if (!hasReset && pair.event?.score) {
        score.red = Math.max(0, Number(pair.event.score.red) || 0);
        score.blue = Math.max(0, Number(pair.event.score.blue) || 0);
      } else if ((pair.event?.team || pair.team) === 'Blue') {
        score.blue += 1;
      } else {
        score.red += 1;
      }
    }
    // El marcador debe quedar en 0-0 desde el mismo !rr, aunque el siguiente
    // gol tarde en llegar.
    while (resetIndex < scoreResetTicks.length && scoreResetTicks[resetIndex] <= tick) {
      score.red = 0;
      score.blue = 0;
      resetIndex += 1;
    }
    return score;
  }

  function processSounds(fromTick, toTick) {
    if (paused || scrubbing || !playing) return;
    let kickCount = 0;
    let lastKickAt = -Infinity;
    const now = performance.now();
    while (soundCursor < timeline.length && Number(timeline[soundCursor].tick || 0) <= toTick) {
      const event = timeline[soundCursor++];
      if (Number(event.tick || 0) <= fromTick) continue;
      if (event.type === 'goal') {
        playSample('goal', 0.95);
        announceGoal(event);
      } else if (event.type === 'hit' && kickCount < 5 && now - lastKickAt > 35) {
        playSample('kick', 0.6, 0.94 + Math.random() * 0.12);
        kickFxAt = now;
        lastKickAt = now;
        kickCount += 1;
      }
    }
  }

  function announceGoal(event) {
    if (viewMode === 'original') return;
    const eventInfo = event?.event || null;
    const team = eventInfo?.team || event?.team || null;
    const score = scoreAtTick(event.tick);
    if (!$('viewerGoalTeam') || !$('viewerGoalDetail')) return;

    const teamLabel = I18N.teamName(team === 'Blue' ? 'blue' : 'red', report);
    $('viewerGoalTeam').textContent = t('viewer.teamScore', { team: teamLabel, red: score.red, blue: score.blue });
    const goalDetail = eventInfo
      ? `${safeText(eventInfo.player, t('viewer.goalPlayerFallback'))}${eventInfo.ownGoal ? t('viewer.ownGoal') : ''}${eventInfo.assist ? t('viewer.assist', { name: eventInfo.assist }) : ''}`
      : t('viewer.goalFallback');
    $('viewerGoalDetail').textContent = goalDetail;

    goalBanner?.classList.remove('show', 'red', 'blue');
    stage?.classList.remove('goal-flash');
    if (goalBanner) {
      goalBanner.classList.add('show');
      if (team === 'Blue') goalBanner.classList.add('blue');
      else goalBanner.classList.add('red');
    }
    if (stage) {
      void stage.offsetWidth;
      stage.classList.add('goal-flash');
    }
    clearTimeout(goalFlashTimer);
    goalFlashTimer = window.setTimeout(() => {
      goalBanner?.classList.remove('show');
      stage?.classList.remove('goal-flash');
    }, 2100);
  }

  function hideGoal() {
    clearTimeout(goalFlashTimer);
    goalBanner?.classList.remove('show', 'red', 'blue');
    stage?.classList.remove('goal-flash');
  }

  // ----------------------------------------------------- TEXTURAS DE HAXBALL
  // Texturas originales del mapa: césped y pista de hielo.
  // Rutas absolutas: la página compartida vive en /r/<token>, donde una ruta
  // relativa "assets/..." se resolvería como /r/assets/... y no cargaría.
  const HAX_TEXTURE_SOURCES = {
    grass: '/assets/hax-grass.png',
    concrete: '/assets/hax-concrete.png',
    concrete2: '/assets/hax-concrete2.png'
  };
  const haxTextures = {};
  let haxTexturesLoading = false;

  function preloadHaxTextures() {
    if (haxTexturesLoading) return;
    haxTexturesLoading = true;
    Object.entries(HAX_TEXTURE_SOURCES).forEach(([name, url]) => {
      const image = new Image();
      image.onload = () => {
        haxTextures[name] = image;
        if (Object.keys(haxTextures).length === Object.keys(HAX_TEXTURE_SOURCES).length) {
          backgroundKey = '';
          if (data && viewMode === 'original' && !viewer.classList.contains('hidden')) draw();
        }
      };
      image.src = url;
    });
  }
  preloadHaxTextures();

  function haxPattern(g, name) {
    const image = haxTextures[name];
    return image ? g.createPattern(image, 'repeat') : null;
  }

  // El fondo real de HaxBall se define en `stadium.bg` (tipo, medidas, color,
  // radio del saque, esquinas y línea de gol). Las repeticiones anteriores a
  // este dato no lo traen. El servidor intenta recuperar el fondo real de otro
  // análisis del mismo mapa; si no lo consigue, usamos un fondo oscuro neutro
  // en lugar de imponer césped a todos los mapas.
  function stadiumBackground(stadium) {
    const bg = stadium?.bg;
    if (bg && typeof bg === 'object') {
      const type = bg.type === 'hockey' ? 'hockey' : bg.type === 'none' ? 'none' : 'grass';
      return {
        type,
        width: Number(bg.width) > 0 ? Number(bg.width) : Number(stadium.w) || 570,
        height: Number(bg.height) > 0 ? Number(bg.height) : Number(stadium.h) || 240,
        color: /^#[0-9a-f]{6}$/i.test(bg.color || '') ? bg.color : (type === 'grass' ? '#718c5a' : '#262e36'),
        kickOffRadius: Math.max(0, Number(bg.kickOffRadius) || 0),
        cornerRadius: Math.max(0, Number(bg.cornerRadius) || 0),
        goalLine: Math.max(0, Number(bg.goalLine) || 0)
      };
    }
    return {
      type: 'none',
      width: Number(stadium?.w) > 0 ? Number(stadium.w) : 570,
      height: Number(stadium?.h) > 0 ? Number(stadium.h) : 240,
      color: '#262e36',
      kickOffRadius: Math.max(0, Number(stadium?.r) || 0),
      cornerRadius: 0,
      goalLine: 0
    };
  }

  // ------------------------------------------------------------ VISUAL SCENE
  // HaxBall guarda la superficie visible en w/h, pero la zona de juego real
  // puede ser mayor (width/height). El modo avanzado usa ese perímetro físico
  // para que los jugadores siempre queden dentro del mapa; el modo original
  // conserva exactamente su encuadre clásico con w/h.
  function pitchDimensions(stadium, fieldW, fieldH) {
    const fallback = { pitchW: fieldW, pitchH: fieldH };
    const segments = Array.isArray(stadium?.segments) ? stadium.segments : [];
    const horizontal = [];
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 4) continue;
      const [x1, y1, x2, y2] = segment.slice(0, 4).map(Number);
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
      const dx = Math.abs(x2 - x1);
      const dy = Math.abs(y2 - y1);
      if (dx < fieldW * 0.35 || dx < dy * 4) continue;
      horizontal.push({ x1, x2, y1, y2, length: dx });
    }
    if (horizontal.length < 2) return fallback;
    const longest = Math.max(...horizontal.map(line => line.length));
    const frame = horizontal.filter(line => line.length >= longest * 0.6);
    if (frame.length < 2) return fallback;
    const pitchW = Math.min(fieldW, Math.max(...frame.flatMap(line => [Math.abs(line.x1), Math.abs(line.x2)])));
    const pitchH = Math.min(fieldH, Math.max(...frame.flatMap(line => [Math.abs(line.y1), Math.abs(line.y2)])));
    if (pitchW < fieldW * 0.45 || pitchH < fieldH * 0.45) return fallback;
    return { pitchW, pitchH };
  }

  function fieldBounds(stadium) {
    const visibleW = Math.max(160, Number(stadium?.w || 570));
    const visibleH = Math.max(90, Number(stadium?.h || 240));
    // Original y Avanzada comparten exactamente el mismo encuadre para que
    // porterías, redes y líneas exteriores queden completas y proporcionales.
    return {
      fieldW: Math.max(visibleW, Number(stadium?.width || 0)),
      fieldH: Math.max(visibleH, Number(stadium?.height || 0))
    };
  }

  function buildScene(stadium) {
    const { fieldW, fieldH } = fieldBounds(stadium);
    const { pitchW, pitchH } = pitchDimensions(stadium, fieldW, fieldH);
    const goalHalf = Math.max(22, fieldH * 0.34);
    const goalDepth = Math.max(28, fieldW * 0.073);
    // El marco de Avanzada sirve de referencia. Original acerca un 9 % el
    // encuadre, conservando siempre la profundidad mínima de las porterías.
    const baseMarginX = Math.max(82, fieldW * 0.19);
    const baseMarginY = Math.max(72, fieldH * 0.38);
    const original = viewMode === 'original';
    const marginX = original
      ? Math.max(goalDepth + 2, (fieldW + baseMarginX) / 1.09 - fieldW)
      : baseMarginX;
    const marginY = original
      ? Math.max(2, (fieldH + baseMarginY) / 1.09 - fieldH)
      : baseMarginY;
    return {
      stadium,
      fieldW,
      fieldH,
      pitchW,
      pitchH,
      marginX,
      marginY,
      goalHalf,
      goalDepth,
      sceneW: 2 * (fieldW + marginX),
      sceneH: 2 * (fieldH + marginY),
      centerRadius: Math.max(35, Number(stadium?.r) || 80)
    };
  }

  function ensureScene(stadium) {
    if (!stadium) return;
    const bg = stadium?.bg || {};
    const { fieldW, fieldH } = fieldBounds(stadium);
    const { pitchW, pitchH } = pitchDimensions(stadium, fieldW, fieldH);
    const key = `${viewMode}:${stadium.w}:${stadium.h}:${stadium.width || ''}:${stadium.height || ''}:${stadium.r}:${stadium.segments?.length || 0}:${bg.type || ''}:${bg.color || ''}:${bg.width || ''}:${bg.height || ''}:${pitchW}:${pitchH}`;
    const detectedSize = detectMapSize(stadium);
    if (scene && sceneKey === key) {
      if (detectedSize !== mapSizeLevel) {
        mapSizeLevel = detectedSize;
        camReady = false;
        camTickPrev = null;
        syncCamUi();
      }
      return;
    }
    scene = buildScene(stadium);
    sceneKey = key;
    mapSizeLevel = detectMapSize(stadium);
    camReady = false;
    camTickPrev = null;
    syncCamUi();
    backgroundKey = '';
    if (visual) visual.style.aspectRatio = `${scene.sceneW} / ${scene.sceneH}`;
  }

  function resizeCanvas() {
    if (!visual) return false;
    const rect = visual.getBoundingClientRect();
    const cssW = Math.round(rect.width);
    const cssH = Math.round(rect.height);
    if (cssW < 2 || cssH < 2) return false;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.round(cssW * ratio);
    const pxH = Math.round(cssH * ratio);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
      backgroundKey = '';
    }
    if (!background) background = document.createElement('canvas');
    if (background.width !== pxW || background.height !== pxH) {
      background.width = pxW;
      background.height = pxH;
      backgroundKey = '';
    }
    metrics = { cssW, cssH, pxW, pxH, ratio };
    return true;
  }

  function roundRectPath(context, x, y, width, height, radius) {
    const r = Math.max(0, Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2));
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function randomAt(index) {
    const value = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
    return value - Math.floor(value);
  }

  function backgroundSignature() {
    return `${sceneKey}|${viewMode}|${canvas.width}x${canvas.height}`;
  }

  // Los segmentos guardados por el grabador son la geometría real del mapa
  // (paredes, líneas y porterías). En el modo original se dibujan tal cual,
  // sin las gradas, luces ni vallas publicitarias del visor VIVET.
  function drawStadiumSegments(g, stadium) {
    const segments = Array.isArray(stadium?.segments) ? stadium.segments : [];
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 4) continue;
      const x1 = Number(segment[0]);
      const y1 = Number(segment[1]);
      const x2 = Number(segment[2]);
      const y2 = Number(segment[3]);
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
      const curve = Number(segment[4]) || 0;
      const color = typeof segment[5] === 'string' && /^#[0-9a-f]{6}$/i.test(segment[5]) ? segment[5] : '#000000';
      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.hypot(dx, dy);
      if (length < 0.5) continue;
      g.beginPath();
      g.moveTo(x1, y1);
      if (Math.abs(curve) > 0.0002) {
        const bend = Math.sign(curve) * Math.min(0.9, Math.abs(curve)) * length * 0.75;
        g.quadraticCurveTo(
          (x1 + x2) / 2 - (dy / length) * bend,
          (y1 + y2) / 2 + (dx / length) * bend,
          x2,
          y2
        );
      } else {
        g.lineTo(x2, y2);
      }
      g.strokeStyle = color;
      g.lineWidth = color.toLowerCase() === '#000000' ? 2.4 : 2;
      g.stroke();
    }
    g.restore();
  }

  // Segmentos con la geometría exacta de HaxBall: rectas y arcos definidos por
  // el radio de curvatura guardado, color real de cada segmento y grosor 3.
  function drawHaxballSegments(g, stadium) {
    const segments = Array.isArray(stadium?.segments) ? stadium.segments : [];
    g.save();
    g.lineCap = 'butt';
    g.lineJoin = 'miter';
    g.lineWidth = 3;
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 4) continue;
      const x1 = Number(segment[0]);
      const y1 = Number(segment[1]);
      const x2 = Number(segment[2]);
      const y2 = Number(segment[3]);
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
      const curve = Number(segment[4]) || 0;
      const color = typeof segment[5] === 'string' && /^#[0-9a-f]{6}$/i.test(segment[5]) ? segment[5] : '#000000';
      g.beginPath();
      if (curve === 0) {
        if (Math.hypot(x2 - x1, y2 - y1) < 0.01) continue;
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
      } else {
        // Mismo centro de arco que usa HaxBall para un segmento curvo.
        const cx = (x1 + x2) / 2 - ((y2 - y1) / 2) * curve;
        const cy = (y1 + y2) / 2 + ((x2 - x1) / 2) * curve;
        const radius = Math.hypot(x1 - cx, y1 - cy);
        if (!Number.isFinite(radius) || radius <= 0) continue;
        g.arc(cx, cy, radius, Math.atan2(y1 - cy, x1 - cx), Math.atan2(y2 - cy, x2 - cx));
      }
      g.strokeStyle = color;
      g.stroke();
    }
    g.restore();
  }

  // Fondo literal de una partida de HaxBall (réplica del renderizador oficial):
  // césped, pista de hielo o color plano, con sus líneas, texturas y segmentos
  // reales del mapa. Nada de gradas, focos ni publicidad del visor VIVET.
  function rebuildClassicBackground() {
    if (!scene || !background || !resizeCanvas()) return;
    const g = background.getContext('2d');
    const { pxW, pxH } = metrics;
    const { sceneW, sceneH, stadium, fieldW, fieldH } = scene;
    const bg = stadiumBackground(stadium);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pxW, pxH);
    g.setTransform(pxW / sceneW, 0, 0, pxH / sceneH, 0, 0);
    g.translate(sceneW / 2, sceneH / 2);

    const left = -sceneW / 2;
    const top = -sceneH / 2;

    // Sin marco exterior: el gris oscuro de la cancha llena todo el canvas,
    // de borde a borde, como en el estilo clásico original.
    g.fillStyle = '#4d4d4d';
    g.fillRect(left, top, sceneW, sceneH);

    drawHaxballSegments(g, stadium);
    backgroundKey = backgroundSignature();
  }

  function rebuildBackground() {
    if (viewMode === 'original') {
      rebuildClassicBackground();
      return;
    }
    if (!scene || !background || !resizeCanvas()) return;
    const g = background.getContext('2d');
    const { pxW, pxH } = metrics;
    const { fieldW, fieldH, marginX, marginY, sceneW, sceneH, goalHalf, goalDepth, centerRadius } = scene;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pxW, pxH);
    g.setTransform(pxW / sceneW, 0, 0, pxH / sceneH, 0, 0);
    g.translate(sceneW / 2, sceneH / 2);

    const sky = g.createRadialGradient(0, -fieldH * 0.15, 40, 0, 0, sceneW * 0.68);
    sky.addColorStop(0, '#10263c');
    sky.addColorStop(0.48, '#091625');
    sky.addColorStop(1, '#030910');
    g.fillStyle = sky;
    g.fillRect(-sceneW / 2, -sceneH / 2, sceneW, sceneH);

    // Entorno limpio de VIVET: solo el degradado oscuro alrededor del césped,
    // sin tribunas, focos ni vallas publicitarias.

    // Sombra y césped cubren toda la zona de juego real del mapa, incluido
    // el margen exterior que HaxBall permite recorrer.
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, .8)';
    g.shadowBlur = 42;
    g.shadowOffsetY = 16;
    roundRectPath(g, -fieldW, -fieldH, fieldW * 2, fieldH * 2, 8);
    g.fillStyle = '#0c2a1e';
    g.fill();
    g.restore();

    g.save();
    roundRectPath(g, -fieldW, -fieldH, fieldW * 2, fieldH * 2, 8);
    g.clip();
    const grass = g.createLinearGradient(0, -fieldH, 0, fieldH);
    grass.addColorStop(0, '#3c8d5c');
    grass.addColorStop(0.5, '#2b7550');
    grass.addColorStop(1, '#216244');
    g.fillStyle = grass;
    g.fillRect(-fieldW, -fieldH, fieldW * 2, fieldH * 2);
    const stripeCount = 16;
    const stripeWidth = (fieldW * 2) / stripeCount;
    for (let i = 0; i < stripeCount; i += 1) {
      g.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, .035)' : 'rgba(0, 20, 12, .07)';
      g.fillRect(-fieldW + i * stripeWidth, -fieldH, stripeWidth + 0.5, fieldH * 2);
    }
    const fieldVignette = g.createRadialGradient(0, 0, fieldH * 0.25, 0, 0, fieldW * 0.92);
    fieldVignette.addColorStop(0, 'rgba(255, 255, 255, .04)');
    fieldVignette.addColorStop(1, 'rgba(0, 12, 8, .34)');
    g.fillStyle = fieldVignette;
    g.fillRect(-fieldW, -fieldH, fieldW * 2, fieldH * 2);
    g.restore();

    // Perímetro físico real del mapa: una línea negra gruesa sobre el límite
    // de colisión, con un halo tenue para que no se pierda sobre el fondo.
    g.save();
    const perimeterWidth = Math.max(10, Math.min(18, fieldH * 0.045));
    const haloWidth = perimeterWidth + 7;
    g.lineJoin = 'round';
    // Ambos trazos nacen en el borde del césped y crecen hacia afuera, de modo
    // que la línea negra queda libre y ningún jugador puede taparla.
    g.strokeStyle = 'rgba(222, 237, 250, .34)';
    g.lineWidth = haloWidth;
    g.strokeRect(
      -(fieldW + haloWidth / 2),
      -(fieldH + haloWidth / 2),
      (fieldW + haloWidth / 2) * 2,
      (fieldH + haloWidth / 2) * 2
    );
    g.strokeStyle = '#02060a';
    g.lineWidth = perimeterWidth;
    g.strokeRect(
      -(fieldW + perimeterWidth / 2),
      -(fieldH + perimeterWidth / 2),
      (fieldW + perimeterWidth / 2) * 2,
      (fieldH + perimeterWidth / 2) * 2
    );
    g.restore();

    // Si el mapa trae segmentos reales (paredes, líneas y porterías), se usan
    // como geometría visible para que coincidan con la física del replay.
    // Las líneas genéricas son solo un respaldo para mapas sin segmentos.
    const hasStadiumGeometry = Array.isArray(scene.stadium?.segments) && scene.stadium.segments.some(segment =>
      Array.isArray(segment) && segment.length >= 4 && [0, 1, 2, 3].every(i => Number.isFinite(Number(segment[i])))
    );
    if (!hasStadiumGeometry) {
      // Líneas del campo.
      g.save();
      g.strokeStyle = 'rgba(239, 247, 240, .76)';
      g.lineWidth = 3.2;
      g.lineJoin = 'round';
      g.strokeRect(-fieldW, -fieldH, fieldW * 2, fieldH * 2);
      g.beginPath();
      g.moveTo(0, -fieldH);
      g.lineTo(0, fieldH);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, centerRadius, 0, TAU);
      g.stroke();
      g.fillStyle = 'rgba(239, 247, 240, .76)';
      g.beginPath();
      g.arc(0, 0, 3.4, 0, TAU);
      g.fill();

      const boxDepth = fieldW * 0.31;
      const boxHalf = fieldH * 0.62;
      const areaDepth = fieldW * 0.11;
      const areaHalf = fieldH * 0.30;
      for (const side of [-1, 1]) {
        const lineX = side * fieldW;
        const boxX = lineX - side * boxDepth;
        g.beginPath();
        g.moveTo(lineX, -boxHalf);
        g.lineTo(boxX, -boxHalf);
        g.lineTo(boxX, boxHalf);
        g.lineTo(lineX, boxHalf);
        g.stroke();
        const areaX = lineX - side * areaDepth;
        g.beginPath();
        g.moveTo(lineX, -areaHalf);
        g.lineTo(areaX, -areaHalf);
        g.lineTo(areaX, areaHalf);
        g.lineTo(lineX, areaHalf);
        g.stroke();
      }

      const cornerRadius = Math.max(12, fieldH * 0.075);
      const corners = [
        [-fieldW, -fieldH, 0, Math.PI / 2],
        [fieldW, -fieldH, Math.PI / 2, Math.PI],
        [fieldW, fieldH, Math.PI, Math.PI * 1.5],
        [-fieldW, fieldH, Math.PI * 1.5, TAU]
      ];
      for (const [x, y, start, end] of corners) {
        g.beginPath();
        g.arc(x, y, cornerRadius, start, end);
        g.stroke();
      }
      g.restore();

      // Porterías: red y marcos.
      const netColor = 'rgba(228, 240, 253, .17)';
      for (const side of [-1, 1]) {
        const goalX = side * fieldW;
        const outerX = goalX + side * goalDepth;
        g.save();
        g.beginPath();
        g.rect(Math.min(goalX, outerX), -goalHalf, goalDepth, goalHalf * 2);
        g.fillStyle = 'rgba(223, 238, 252, .055)';
        g.fill();
        g.clip();
        g.strokeStyle = netColor;
        g.lineWidth = 1.1;
        for (let i = -goalHalf; i <= goalHalf; i += 14) {
          g.beginPath();
          g.moveTo(goalX, i);
          g.lineTo(outerX, i);
          g.stroke();
        }
        for (let i = 0; i <= goalDepth; i += 11) {
          g.beginPath();
          g.moveTo(goalX + side * i, -goalHalf);
          g.lineTo(goalX + side * i, goalHalf);
          g.stroke();
        }
        g.restore();
        g.strokeStyle = side < 0 ? '#ff6a5e' : '#54a0ff';
        g.lineWidth = 4.8;
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(goalX, -goalHalf);
        g.lineTo(outerX, -goalHalf);
        g.lineTo(outerX, goalHalf);
        g.lineTo(goalX, goalHalf);
        g.stroke();
        g.strokeStyle = side < 0 ? 'rgba(255, 106, 94, .5)' : 'rgba(84, 160, 255, .5)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(goalX, -goalHalf);
        g.lineTo(goalX, goalHalf);
        g.stroke();
      }

    }
    if (hasStadiumGeometry) drawHaxballSegments(g, scene.stadium);

    backgroundKey = backgroundSignature();
  }

  // --------------------------------------------------------------- DRAWING
  function interpolatePosition(a, b, t, limit = 105) {
    if (!Number.isFinite(b)) return a;
    return Math.abs(b - a) <= limit ? a + (b - a) * t : a;
  }

  function interpolateLinear(a, b, t) {
    const left = Number(a);
    const right = Number(b);
    if (!Number.isFinite(left)) return Number.isFinite(right) ? right : 0;
    if (!Number.isFinite(right)) return left;
    return left + (right - left) * t;
  }

  function physicsNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  // Copia directa del estado que HaxBall usa como origen en `wk(a, b)`
  // (`packages/replay-core/src/haxball.js`, MIT). La velocidad se toma tal
  // como está en el replay; no se reconstruye ni se aproxima.
  function makePhysicsDisc(raw) {
    if (!Array.isArray(raw)) return null;
    return {
      x: Number(raw[0]) || 0,
      y: Number(raw[1]) || 0,
      radius: Math.max(0, physicsNumber(raw[2], 10)),
      vx: physicsNumber(raw[4], 0),
      vy: physicsNumber(raw[5], 0),
      damping: physicsNumber(raw[6], 1),
      bCoef: physicsNumber(raw[7], 0.5),
      invMass: physicsNumber(raw[8], 0),
      mask: physicsNumber(raw[9], 0),
      group: physicsNumber(raw[10], 0),
      gravityX: physicsNumber(raw[11], 0),
      gravityY: physicsNumber(raw[12], 0),
      kickable: (physicsNumber(raw[10], 0) & 64) !== 0
    };
  }

  // Las filas de jugador de HBR2/HBR tienen su propio esquema:
  // [id, x, y, team, radius, vx, vy, damping, bCoef, invMass, jersey,
  //  avatar, number, cMask, cGroup, ...]. Leerlas como si fueran discos del
  // estadio mezclaba el radio con la velocidad y desactivaba sus máscaras.
  function makePlayerPhysicsDisc(raw) {
    if (!Array.isArray(raw)) return null;
    return {
      id: Number(raw[0]),
      team: Number(raw[3]) || 0,
      isPlayer: true,
      x: Number(raw[1]) || 0,
      y: Number(raw[2]) || 0,
      radius: Math.max(0, physicsNumber(raw[4], 15)),
      vx: physicsNumber(raw[5], 0),
      vy: physicsNumber(raw[6], 0),
      damping: physicsNumber(raw[7], 1),
      bCoef: physicsNumber(raw[8], 0),
      invMass: physicsNumber(raw[9], 0.5),
      mask: physicsNumber(raw[13], 39),
      group: physicsNumber(raw[14], 2),
      gravityX: physicsNumber(raw[15], 0),
      gravityY: physicsNumber(raw[16], 0),
      // Estado de entrada de HaxBall: ob bit 16 = chutar; Wb = la patada
      // está armada; Sc/yc = recarga y retardo de la siguiente patada.
      input: physicsNumber(raw[17], 0),
      wantsKick: Boolean(physicsNumber(raw[18], 0)),
      kickCooldown: physicsNumber(raw[19], 0),
      kickDelay: physicsNumber(raw[20], 0)
    };
  }

  // Física de extrapolación portada de haxball-replay-analyzer
  // (MIT, Copyright (c) 2020 kpias760). Incluye la patada real del disco
  // (impulso, kickback, recarga y retardo), los mandos de movimiento, el
  // rozamiento, la gravedad, las colisiones disco-disco y contra el estadio.
  // Se conserva el orden de ejecución de HaxBall para no mover la pelota
  // hacia atrás justo después de un chute.
  function applyPhysicsStep(discs, stadium, stepTicks = 1) {
    const physics = stadium?.playerPhysics || {};
    const planes = Array.isArray(stadium?.planes) ? stadium.planes : [];
    const segments = Array.isArray(stadium?.collisionSegments)
      ? stadium.collisionSegments
      : (Array.isArray(stadium?.segments) ? stadium.segments : []);
    const vertices = Array.isArray(stadium?.vertices) ? stadium.vertices : [];
    const acceleration = physicsNumber(physics.acceleration, 0.1);
    const kickingAcceleration = physicsNumber(physics.kickingAcceleration, 0.07);
    const normalDamping = physicsNumber(physics.damping, 0.96);
    const kickingDamping = physicsNumber(physics.kickingDamping, 0.96);
    const kickStrength = physicsNumber(physics.kickStrength, 5);
    const kickback = physicsNumber(physics.kickback, 0);
    const kickRate = physicsNumber(physics.kickRate, 0);
    const kickCooldown = physicsNumber(physics.kickCooldown, 0);
    const kickDelayStep = physicsNumber(physics.kickDelayStep, 0);

    // 1) Patada y mandos de cada jugador, antes de integrar posiciones.
    for (const disc of discs) {
      if (!disc.isPlayer) continue;
      if (!(disc.input & 16)) disc.wantsKick = false;
      if (disc.kickCooldown > 0) disc.kickCooldown -= 1;
      if (disc.kickDelay < kickRate) disc.kickDelay += 1;
      if (disc.wantsKick && disc.kickCooldown <= 0 && disc.kickDelay >= 0) {
        let kicked = false;
        for (const target of discs) {
          if (!target.kickable || target === disc) continue;
          const dx = target.x - disc.x;
          const dy = target.y - disc.y;
          const distance = Math.hypot(dx, dy);
          if (!(distance > 1e-9)) continue;
          // Mismo umbral que HaxBall: 4 unidades entre superficies.
          if (!(4 > distance - target.radius - disc.radius)) continue;
          const nx = dx / distance;
          const ny = dy / distance;
          target.vx += nx * kickStrength * target.invMass;
          target.vy += ny * kickStrength * target.invMass;
          disc.vx += nx * -kickback * disc.invMass;
          disc.vy += ny * -kickback * disc.invMass;
          disc.wantsKick = false;
          disc.kickCooldown = kickCooldown;
          disc.kickDelay -= kickDelayStep;
          kicked = true;
        }
        if (kicked) disc.wantsKick = false;
      }
      if ((disc.input & 16) === 0) disc.wantsKick = false;

      let moveX = 0;
      let moveY = 0;
      if (disc.input & 1) moveY -= 1;
      if (disc.input & 2) moveY += 1;
      if (disc.input & 4) moveX -= 1;
      if (disc.input & 8) moveX += 1;
      if (moveX !== 0 && moveY !== 0) {
        const length = Math.hypot(moveX, moveY);
        moveX /= length;
        moveY /= length;
      }
      const playerAcceleration = disc.wantsKick ? kickingAcceleration : acceleration;
      disc.vx += moveX * playerAcceleration;
      disc.vy += moveY * playerAcceleration;
      disc.damping = disc.wantsKick ? kickingDamping : normalDamping;
    }

    for (const disc of discs) {
      disc.x += disc.vx * stepTicks;
      disc.y += disc.vy * stepTicks;
      // HaxBall aplica primero la gravedad y después el rozamiento. El orden
      // importa: invertirlo cambiaría la trayectoria de la pelota.
      disc.vx = (disc.vx + (disc.gravityX || 0)) * disc.damping;
      disc.vy = (disc.vy + (disc.gravityY || 0)) * disc.damping;
    }

    for (let i = 0; i < discs.length; i += 1) {
      const a = discs[i];
      for (let j = i + 1; j < discs.length; j += 1) {
        const b = discs[j];
        if (!(b.mask & a.group) || !(b.group & a.mask)) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const r = b.radius + a.radius;
        const d2 = dx * dx + dy * dy;
        if (!(d2 > 0) || d2 > r * r) continue;
        const dist = Math.sqrt(d2);
        const nx = dx / dist;
        const ny = dy / dist;
        const f = a.invMass / (a.invMass + b.invMass);
        if (!Number.isFinite(f)) continue;
        const penetration = r - dist;
        const pa = penetration * f;
        const pb = penetration - pa;
        a.x += nx * pa;
        a.y += ny * pa;
        b.x -= nx * pb;
        b.y -= ny * pb;
        const rvx = a.vx - b.vx;
        const rvy = a.vy - b.vy;
        let dot = nx * rvx + ny * rvy;
        if (dot < 0) {
          const bounce = a.bCoef * b.bCoef;
          dot *= bounce + 1;
          const impulse = dot * f;
          a.vx -= nx * impulse;
          a.vy -= ny * impulse;
          const inverse = dot - impulse;
          b.vx += nx * inverse;
          b.vy += ny * inverse;
        }
      }
    }

    for (const a of discs) {
      if (a.invMass === 0) continue;

      for (const plane of planes) {
        if (!Array.isArray(plane) || plane.length < 6) continue;
        const px = Number(plane[0]) || 0;
        const py = Number(plane[1]) || 0;
        const planeDist = Number(plane[2]) || 0;
        const bCoef = physicsNumber(plane[3], 0.5);
        const mask = Number(plane[4]) || 0;
        const group = Number(plane[5]) || 0;
        if (!(mask & a.group) || !(group & a.mask)) continue;
        const dist = planeDist - (px * a.x + py * a.y) + a.radius;
        if (dist > 0) {
          a.x += px * dist;
          a.y += py * dist;
          let vdot = a.vx * px + a.vy * py;
          if (vdot < 0) {
            vdot *= a.bCoef * bCoef + 1;
            a.vx -= px * vdot;
            a.vy -= py * vdot;
          }
        }
      }

      for (const segment of segments) {
        if (!Array.isArray(segment) || segment.length < 6) continue;
        const x1 = Number(segment[0]) || 0;
        const y1 = Number(segment[1]) || 0;
        const x2 = Number(segment[2]) || 0;
        const y2 = Number(segment[3]) || 0;
        const curve = physicsNumber(segment[4], 0);
        const mask = Number(segment[5]) || 0;
        const group = Number(segment[6]) || 0;
        const bCoef = physicsNumber(segment[7], 0.5);
        if (!(mask & a.group) || !(group & a.mask)) continue;

        if (!curve) {
          let nx = x2 - x1;
          let ny = y2 - y1;
          let dx = a.x - x1;
          let dy = a.y - y1;
          let inRange = false;
          if (dx * nx + dy * ny > 0) {
            const ex = a.x - x2;
            const ey = a.y - y2;
            inRange = (ex * nx + ey * ny) < 0;
            dx = ex;
            dy = ey;
          }
          if (inRange) {
            const len = Math.hypot(nx, ny);
            if (!(len > 0)) continue;
            nx /= len;
            ny /= len;
            const temp = nx;
            nx = -ny;
            ny = temp;
            let pnx = nx;
            let pny = ny;
            let dist = pnx * dx + pny * dy;
            if (dist < 0) {
              dist = -dist;
              pnx = -pnx;
              pny = -pny;
            }
            if (dist < a.radius) {
              const penetration = a.radius - dist;
              a.x += pnx * penetration;
              a.y += pny * penetration;
              let vdot = pnx * a.vx + pny * a.vy;
              if (vdot < 0) {
                vdot *= a.bCoef * bCoef + 1;
                a.vx -= pnx * vdot;
                a.vy -= pny * vdot;
              }
            }
          }
        } else {
          const tx = (x2 - x1) * 0.5;
          const ty = (y2 - y1) * 0.5;
          const cx = x1 + tx - ty * curve;
          const cy = y1 + ty + tx * curve;
          const cdx = a.x - cx;
          const cdy = a.y - cy;
          let t3x = x1 - cx;
          let t3y = y1 - cy;
          const side0 = (-t3y * cdx + t3x * cdy) > 0;
          t3x = x2 - cx;
          t3y = y2 - cy;
          const side1 = (-t3y * cdx + t3x * cdy) > 0;
          const inArc = curve > 0 ? (side0 ? !side1 : false) : (!side0 ? !side1 : true);
          if (inArc) {
            const arcRadius = Math.hypot(t3x, t3y);
            let distance = Math.hypot(cdx, cdy) - arcRadius;
            let nx = cdx;
            let ny = cdy;
            if (distance < 0) {
              distance = -distance;
              nx = -nx;
              ny = -ny;
            }
            if (distance < a.radius) {
              const len = Math.hypot(nx, ny);
              if (!(len > 0)) continue;
              nx /= len;
              ny /= len;
              const penetration = a.radius - distance;
              a.x += nx * penetration;
              a.y += ny * penetration;
              let vdot = nx * a.vx + ny * a.vy;
              if (vdot < 0) {
                vdot *= a.bCoef * bCoef + 1;
                a.vx -= nx * vdot;
                a.vy -= ny * vdot;
              }
            }
          }
        }
      }

      for (const vertex of vertices) {
        if (!Array.isArray(vertex) || vertex.length < 5) continue;
        const vx = Number(vertex[0]) || 0;
        const vy = Number(vertex[1]) || 0;
        const bCoef = physicsNumber(vertex[2], 0.5);
        const mask = Number(vertex[3]) || 0;
        const group = Number(vertex[4]) || 0;
        if (!(mask & a.group) || !(group & a.mask)) continue;
        const dx = a.x - vx;
        const dy = a.y - vy;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0 && d2 <= a.radius * a.radius) {
          const dist = Math.sqrt(d2);
          const nx = dx / dist;
          const ny = dy / dist;
          const penetration = a.radius - dist;
          a.x += nx * penetration;
          a.y += ny * penetration;
          let vdot = nx * a.vx + ny * a.vy;
          if (vdot < 0) {
            vdot *= a.bCoef * bCoef + 1;
            a.vx -= nx * vdot;
            a.vy -= ny * vdot;
          }
        }
      }
    }

  }

  // Extrapolación tomada de `wk(a, b)` de haxball-replay-analyzer
  // `packages/replay-core/src/haxball.js` (MIT, Copyright (c) 2020 kpias760):
  // parte del estado exacto del replay, aplica ticks completos y ejecuta el
  // último tramo con la fracción de tick, sin inventar una interpolación de
  // posiciones ni reconstruir velocidades. 0.06 ticks/ms es el mismo factor
  // `Ac` que usa el motor de HaxBall.
  function simulateExtrapolation(frame, nextFrame, t, stadium, milliseconds, previousFrame) {
    if (!(milliseconds > 0) || !frame || !stadium) return null;
    const collisionSegments = Array.isArray(stadium.collisionSegments)
      ? stadium.collisionSegments
      : [];
    if (!Array.isArray(frame.d) || !Array.isArray(frame.p)
        || !collisionSegments.length || !Array.isArray(stadium.planes)
        || !Array.isArray(stadium.vertices)) return null;
    const dtTicks = Math.max(1, (Number(frame.tick) - Number(previousFrame?.tick)) || 1);
    const ball = makePhysicsDisc(frame.d[0]);
    if (!ball) return null;
    const discs = [ball];
    const statics = new Map();
    const players = new Map();
    for (let i = 1; i < frame.d.length; i += 1) {
      const disc = makePhysicsDisc(frame.d[i]);
      if (!disc) continue;
      statics.set(i, disc);
      discs.push(disc);
    }
    for (const raw of frame.p) {
      if (!Array.isArray(raw)) continue;
      const disc = makePlayerPhysicsDisc(raw);
      if (!disc) continue;
      players.set(Number(raw[0]), disc);
      discs.push(disc);
    }
    // `wk` avanza g hasta l con pasos de 1 tick y usa `a - k` en el último.
    // La extrapolación visual parte del 60 % del delta bruto y aplica una
    // ganancia de 1.75x solo al tramo extrapolado, para que 50/100/150/200 ms
    // se perciban claramente sin acelerar la interpolación entre fotogramas.
    // El avance sigue pasando por la física: colisiones, postes y límites se
    // resuelven igual que antes y no se dibuja ninguna proyección sin simular.
    const EXTRAPOLATION_VISUAL_SCALE = 0.6;
    const EXTRAPOLATION_VISUAL_GAIN = 1.75;
    const visualTicks = Math.max(0, Math.min(1, Number(t) || 0)) * dtTicks;
    const extrapolationTicks = (Number(milliseconds) || 0) * 0.06
      * EXTRAPOLATION_VISUAL_SCALE * EXTRAPOLATION_VISUAL_GAIN;
    const exactTicks = visualTicks + extrapolationTicks;
    const wholeTicks = Math.floor(exactTicks);
    const fraction = exactTicks - wholeTicks;
    for (let step = 0; step < wholeTicks; step += 1) applyPhysicsStep(discs, stadium, 1);
    if (fraction > 1e-9) applyPhysicsStep(discs, stadium, fraction);
    return { ball, statics, players };
  }

  const avatarCache = new Map();
  let avatarRedrawScheduled = false;

  function getAvatarImage(source) {
    const src = typeof source === 'string' ? source.trim() : '';
    if (!src) return null;
    let entry = avatarCache.get(src);
    if (entry) return entry;
    entry = { image: new Image(), ready: false, failed: false };
    entry.image.decoding = 'async';
    if (/^https?:/i.test(src)) entry.image.crossOrigin = 'anonymous';
    entry.image.onload = () => {
      entry.ready = entry.image.naturalWidth > 0;
      if (data && !avatarRedrawScheduled) {
        avatarRedrawScheduled = true;
        window.requestAnimationFrame(() => {
          avatarRedrawScheduled = false;
          draw();
        });
      }
    };
    entry.image.onerror = () => { entry.failed = true; };
    entry.image.src = src;
    avatarCache.set(src, entry);
    return entry;
  }

  function drawAvatarCover(image, x, y, radius) {
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!(sourceWidth > 0 && sourceHeight > 0)) return;
    const side = Math.min(sourceWidth, sourceHeight);
    const sx = (sourceWidth - side) / 2;
    const sy = (sourceHeight - side) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.clip();
    ctx.drawImage(image, sx, sy, side, side, x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

  function drawPlayerFallbackText(player, x, y, radius) {
    if (!player) return;
    const jersey = typeof player.jersey === 'string' ? player.jersey.trim() : '';
    const fallback = jersey || (Number(player.number) > 0 ? String(player.number) : '');
    if (!fallback) return;
    const text = safeText(fallback).slice(0, 3);
    if (!text) return;
    ctx.save();
    ctx.font = `800 ${Math.max(7, radius * 0.82)}px "DM Sans", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0, 0, 0, .58)';
    ctx.lineWidth = Math.max(1.2, radius * 0.12);
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y + radius * 0.04);
    ctx.fillText(text, x, y + radius * 0.04);
    ctx.restore();
  }

  function drawPlayerShadow(x, y, radius) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, .38)';
    ctx.beginPath();
    ctx.ellipse(x, y + radius * 0.72, radius * 0.95, radius * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer(x, y, radius, team, player = null) {
    const red = team === 1;
    const light = red ? '#ff9b7e' : '#8ac1ff';
    const mid = red ? '#e34d49' : '#3475ea';
    const dark = red ? '#8e1d25' : '#163c9e';
    const avatar = getAvatarImage(player?.avatar);
    const hasAvatar = Boolean(avatar?.ready);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    if (!hasAvatar) {
      const gradient = ctx.createRadialGradient(x - radius * 0.38, y - radius * 0.46, radius * 0.12, x, y, radius * 1.08);
      gradient.addColorStop(0, light);
      gradient.addColorStop(0.42, mid);
      gradient.addColorStop(1, dark);
      ctx.fillStyle = gradient;
      ctx.fill();
    } else {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = dark;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      drawAvatarCover(avatar.image, x, y, radius);
      ctx.restore();
    }
    if (!hasAvatar) drawPlayerFallbackText(player, x, y, radius);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.lineWidth = Math.max(1, radius * 0.065);
    ctx.strokeStyle = 'rgba(255, 255, 255, .72)';
    ctx.stroke();
    if (!hasAvatar) {
      ctx.beginPath();
      ctx.arc(x - radius * 0.16, y - radius * 0.18, radius * 0.58, Math.PI * 1.04, Math.PI * 1.72);
      ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
      ctx.lineWidth = Math.max(1, radius * 0.08);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPlayerLabel(x, y, name, team, fontSize, bounds) {
    const label = safeText(name).slice(0, 14);
    if (!label) return;
    const paddingX = fontSize * 0.48;
    const height = fontSize * 1.55;
    ctx.save();
    ctx.font = `700 ${fontSize}px "DM Sans", Arial, sans-serif`;
    const width = ctx.measureText(label).width + paddingX * 2;
    if (bounds && width < bounds.w * 2 - 4) {
      x = Math.max(-bounds.w + 2 + width / 2, Math.min(bounds.w - 2 - width / 2, x));
    }
    if (bounds && height < bounds.h * 2 - 4) {
      y = Math.max(-bounds.h + 2 + height / 2, Math.min(bounds.h - 2 - height / 2, y));
    }
    const pillY = y - height / 2;
    roundRectPath(ctx, x - width / 2, pillY, width, height, height / 2);
    ctx.fillStyle = 'rgba(3, 10, 18, .82)';
    ctx.fill();
    ctx.strokeStyle = team === 1 ? 'rgba(255, 130, 108, .55)' : 'rgba(112, 174, 255, .55)';
    ctx.lineWidth = Math.max(1, fontSize * 0.09);
    ctx.stroke();
    ctx.fillStyle = '#f5f8fc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, pillY + height / 2 + fontSize * 0.04);
    ctx.restore();
  }

  // Discos como en HaxBall: color plano del equipo, contorno negro y nada más.
  function drawClassicPlayer(x, y, radius, team, player = null) {
    const avatar = getAvatarImage(player?.avatar);
    const hasAvatar = Boolean(avatar?.ready);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = team === 1 ? '#e56e56' : '#5689e5';
    ctx.fill();
    if (hasAvatar) {
      ctx.save();
      ctx.clip();
      drawAvatarCover(avatar.image, x, y, radius);
      ctx.restore();
    } else {
      drawPlayerFallbackText(player, x, y, radius);
    }
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    // HaxBall dibuja el contorno dentro de la escena: 2 unidades de mundo.
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.restore();
  }

  function drawClassicPlayerLabel(x, y, name, team, fontSize) {
    const label = safeText(name).slice(0, 16);
    if (!label) return;
    ctx.save();
    ctx.font = `600 ${fontSize}px "DM Sans", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, .82)';
    ctx.shadowBlur = Math.max(1.5, fontSize * 0.18);
    ctx.shadowOffsetY = Math.max(0.6, fontSize * 0.07);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x, y);
    ctx.restore();
  }

  function originalBallColor(color) {
    const value = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color.trim())
      ? color.trim().toLowerCase()
      : '';
    // El balón blanco por defecto se resalta en amarillo como en
    // haxball-replay-analyzer; los colores personalizados del mapa se respetan.
    return !value || value === '#ffffff' ? '#ffff00' : value;
  }

  function drawClassicBall(x, y, radius, color) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = originalBallColor(color);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.restore();
  }

  function drawBall(x, y, radius, previousX, previousY) {
    const visualRadius = radius;
    const hasPrevious = Number.isFinite(previousX) && Number.isFinite(previousY);
    if (hasPrevious && Math.hypot(x - previousX, y - previousY) < 115 && Math.hypot(x - previousX, y - previousY) > 2.5) {
      const trail = ctx.createLinearGradient(previousX, previousY, x, y);
      trail.addColorStop(0, 'rgba(255, 255, 255, 0)');
      trail.addColorStop(1, 'rgba(255, 255, 255, .24)');
      ctx.save();
      ctx.strokeStyle = trail;
      ctx.lineWidth = visualRadius * 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(previousX, previousY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, .36)';
    ctx.beginPath();
    ctx.ellipse(x, y + visualRadius * 0.95, visualRadius * 0.94, visualRadius * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, visualRadius, 0, TAU);
    ctx.clip();
    const ballGradient = ctx.createRadialGradient(x - visualRadius * 0.38, y - visualRadius * 0.44, visualRadius * 0.1, x, y, visualRadius * 1.15);
    ballGradient.addColorStop(0, '#ffffff');
    ballGradient.addColorStop(0.65, '#e7edf4');
    ballGradient.addColorStop(1, '#aab5c4');
    ctx.fillStyle = ballGradient;
    ctx.fillRect(x - visualRadius, y - visualRadius, visualRadius * 2, visualRadius * 2);

    const drawPentagon = (cx, cy, r, rotation) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i += 1) {
        const angle = rotation + (i / 5) * TAU;
        const px = cx + Math.cos(angle) * r;
        const py = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = 'rgba(10, 16, 24, .86)';
    drawPentagon(x, y, visualRadius * 0.38, -Math.PI / 2);
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + (i / 5) * TAU;
      drawPentagon(x + Math.cos(angle) * visualRadius * 0.86, y + Math.sin(angle) * visualRadius * 0.86, visualRadius * 0.27, angle + Math.PI / 5);
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, visualRadius, 0, TAU);
    ctx.strokeStyle = 'rgba(8, 13, 20, .78)';
    ctx.lineWidth = Math.max(1, visualRadius * 0.1);
    ctx.stroke();
    ctx.restore();

    const sinceKick = performance.now() - kickFxAt;
    if (sinceKick >= 0 && sinceKick < 320) {
      const progress = sinceKick / 320;
      const ringRadius = visualRadius + 8 + progress * 34;
      ctx.save();
      ctx.globalAlpha = (1 - progress) * 0.65;
      ctx.strokeStyle = '#ffe6a3';
      ctx.lineWidth = Math.max(1.5, (1 - progress) * 4.5);
      ctx.beginPath();
      ctx.arc(x, y, ringRadius, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function chatTeamKey(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === '1' || raw === 'red' || raw === 'rojo') return 'red';
    if (raw === '2' || raw === 'blue' || raw === 'azul') return 'blue';
    return '';
  }

  function classifyChatText(text) {
    const raw = String(text || '').trim();
    if (/^(auto)?gol\b|^gol de\b|^own goal\b|^goal\b/i.test(raw)) return 'goal';
    if (/^\[?\s*(pausa|pause)\b/i.test(raw) || /^(pausado|reanudado|paused|resumed)\b/i.test(raw)) return 'pause';
    if (/^(el equipo .*(ganó|gano|won)|verificado|verified|rec finalizada|resumen del partido|match summary|final\b)/i.test(raw)) return 'system';
    return 'info';
  }

  function parseLegacyChatLine(text) {
    const raw = String(text || '').replace(/\r/g, '');
    const match = raw.match(/^\[([^\]\r\n]{1,24})\]\s+(.+?)\s*(?:\((@[^)\s]+)\))?\s*(?:\[(\d+)\])?\s*:\s*([\s\S]*)$/);
    if (!match) return null;
    const [, role, name, handle = '', number = '', message = ''] = match;
    return {
      kind: 'player',
      role: role.trim(),
      channel: role.trim(),
      name: name.trim(),
      playerName: name.trim(),
      handle: handle.trim(),
      playerNumber: Number(number) || null,
      message,
      team: chatTeamKey(role) === 'red' ? 1 : (chatTeamKey(role) === 'blue' ? 2 : null),
      text: raw,
      color: null
    };
  }

  function normalizeChatMessage(message) {
    if (!message) return null;
    const raw = String(message.text || message.message || '').replace(/\r/g, '');
    if (message.kind === 'player' || message.playerName) {
      const name = safeText(message.name || message.playerName, t('player.defaultName'));
      return {
        kind: 'player',
        role: safeText(message.role || message.channel),
        name,
        handle: safeText(message.handle),
        playerNumber: Number(message.playerNumber) || null,
        message: String(message.message ?? message.text ?? ''),
        toxic: isToxicText(message.message ?? message.text ?? ''),
        team: message.team ?? null,
        text: raw,
        color: message.color || null,
        tick: Number(message.tick || 0)
      };
    }
    if (message.role && message.message) {
      const parsed = parseLegacyChatLine(message.text || `[${message.role}] ${message.name || 'Jugador'} (${message.handle || ''}) [${message.playerNumber || 0}]: ${message.message}`);
      if (parsed) return { ...parsed, tick: Number(message.tick || 0), color: message.color || null };
    }
    const parsed = parseLegacyChatLine(raw);
    if (parsed) return { ...parsed, tick: Number(message.tick || 0), color: message.color || null };
    const kind = message.kind || classifyChatText(raw);
    const teamKey = chatTeamKey(message.team) || (/\b(azul|blue)\b/i.test(raw) ? 'blue' : (/\b(rojo|red)\b/i.test(raw) ? 'red' : ''));
    return {
      kind,
      role: '',
      name: '',
      handle: '',
      playerNumber: null,
      message: raw,
      team: teamKey === 'blue' ? 2 : (teamKey === 'red' ? 1 : null),
      text: raw,
      color: null,
      tick: Number(message.tick || 0)
    };
  }

  function buildChatNode(message) {
    const teamKey = chatTeamKey(message.team);
    if (message.kind === 'player') {
      const card = document.createElement('article');
      card.className = `viewer-chat-card team-${teamKey || 'neutral'}${message.toxic ? ' is-toxic' : ''}`;
      const avatar = document.createElement('span');
      avatar.className = 'viewer-chat-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = safeText(message.name, '?').charAt(0).toUpperCase() || '?';
      const body = document.createElement('div');
      body.className = 'viewer-chat-body';
      const head = document.createElement('div');
      head.className = 'viewer-chat-meta';
      const name = document.createElement('strong');
      name.className = 'viewer-chat-name';
      name.textContent = safeText(message.name, t('player.defaultName'));
      head.append(name);
      const role = I18N.roleLabel(message.role);
      if (role) head.append(Object.assign(document.createElement('span'), {
        className: 'viewer-chat-role',
        textContent: role
      }));
      if (message.handle) head.append(Object.assign(document.createElement('span'), {
        className: 'viewer-chat-handle',
        textContent: message.handle
      }));
      if (message.playerNumber) head.append(Object.assign(document.createElement('span'), {
        className: 'viewer-chat-number',
        textContent: `#${message.playerNumber}`
      }));
      if (message.toxic) head.append(Object.assign(document.createElement('span'), {
        className: 'viewer-chat-toxic',
        textContent: t('pub.event.toxic')
      }));
      const time = document.createElement('time');
      time.className = 'viewer-chat-time';
      time.textContent = formatTime(matchRelativeTick(message.tick) / 60);
      head.append(time);
      const text = document.createElement('p');
      text.className = 'viewer-chat-text';
      text.textContent = message.message || '';
      body.append(head, text);
      card.append(avatar, body);
      return card;
    }

    const row = document.createElement('div');
    row.className = `viewer-chat-system kind-${message.kind || 'info'}${teamKey ? ` team-${teamKey}` : ''}`;
    const marker = document.createElement('span');
    marker.className = 'viewer-chat-system-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = message.kind === 'goal' ? '⚽' : (message.kind === 'pause' ? 'Ⅱ' : (message.kind === 'system' ? '✦' : '•'));
    const text = document.createElement('span');
    text.className = 'viewer-chat-system-text';
    text.textContent = message.message || message.text || '';
    const time = document.createElement('time');
    time.className = 'viewer-chat-time';
    time.textContent = formatTime(matchRelativeTick(message.tick) / 60);
    row.append(marker, text, time);
    return row;
  }

  function buildChatOverlayRows() {
    const rows = [];
    for (const message of chatMessages) {
      const isChat = message.kind === 'player';
      const text = isChat
        ? `${message.name || t('player.defaultName')}: ${message.message || ''}`
        : (message.message || message.text || '');
      rows.push({
        tick: Number(message.tick || 0),
        kind: isChat ? 'chat' : 'system',
        team: chatTeamKey(message.team),
        name: isChat ? (message.name || t('player.defaultName')) : '',
        text: isChat ? (message.message || '') : text,
        flatText: text,
        toxic: Boolean(message.toxic)
      });
    }
    for (const event of pubEvents) {
      if (event.kind === 'toxic') continue;
      rows.push({
        tick: Number(event.tick || 0),
        kind: 'system',
        team: '',
        name: '',
        text: pubEventText(event),
        flatText: pubEventText(event),
        toxic: false
      });
    }
    rows.sort((a, b) => Number(a.tick || 0) - Number(b.tick || 0));
    const seen = new Set();
    return rows.filter(row => {
      const key = [
        Math.floor(matchRelativeTick(row.tick) / 60),
        row.flatText
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function buildChatOverlayNode(row) {
    const node = document.createElement('div');
    node.className = `viewer-chat-overlay-row${row.kind === 'system' ? ' is-system' : ''}`
      + `${row.toxic ? ' is-toxic' : ''}${row.team ? ` team-${row.team}` : ''}`;
    if (row.kind === 'system') {
      const text = document.createElement('span');
      text.className = 'viewer-chat-overlay-text';
      text.textContent = row.text;
      node.append(text);
      return node;
    }
    const name = document.createElement('strong');
    name.className = 'viewer-chat-overlay-name';
    name.textContent = row.name;
    const text = document.createElement('span');
    text.className = 'viewer-chat-overlay-text';
    text.textContent = row.text;
    node.append(name, document.createTextNode(': '), text);
    return node;
  }

  function updateChatOverlay(tick) {
    if (!chatOverlay || !chatOverlayList) return;
    if (!chatOverlayVisible || !data) {
      chatOverlay.hidden = true;
      return;
    }
    chatOverlay.hidden = false;
    const rows = buildChatOverlayRows().filter(row => Number(row.tick || 0) <= tick);
    const visible = rows.slice(-6);
    const last = visible[visible.length - 1];
    const signature = [
      chatRenderVersion,
      chatOverlayVisible ? 1 : 0,
      visible.length,
      last?.tick || '',
      visible.map(row => `${row.toxic ? 1 : 0}${row.flatText}`).join('|')
    ].join('||');
    if (signature === lastChatOverlaySignature) return;
    lastChatOverlaySignature = signature;
    chatOverlayList.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'viewer-chat-overlay-empty';
      empty.textContent = t('viewer.chatOverlayEmpty');
      chatOverlayList.append(empty);
      return;
    }
    for (const row of visible) chatOverlayList.append(buildChatOverlayNode(row));
    chatOverlayList.scrollTop = chatOverlayList.scrollHeight;
  }

  function setChatOverlayVisible(visible) {
    chatOverlayVisible = Boolean(visible);
    if (viewer) viewer.classList.toggle('is-chat-overlay-open', chatOverlayVisible);
    if (chatOverlay) chatOverlay.hidden = !chatOverlayVisible;
    if (chatOverlayToggle) {
      chatOverlayToggle.setAttribute('aria-pressed', String(chatOverlayVisible));
      const label = t(chatOverlayVisible ? 'viewer.chatOverlayHide' : 'viewer.chatOverlayShow');
      chatOverlayToggle.title = label;
      chatOverlayToggle.setAttribute('aria-label', label);
    }
    lastChatOverlaySignature = '';
    updateChatOverlay(data?.frames?.length ? frameTick(Math.floor(pos)) : 0);
  }

  function updateChat(tick) {
    updateChatOverlay(tick);
    if (!chatBox) return;
    const base = chatMessages.filter(message => Number(message?.tick || 0) <= tick);
    const visible = chatFilter === 'players' ? base.filter(message => message.kind === 'player') : base;
    const last = visible[visible.length - 1];
    const signature = [
      chatRenderVersion,
      chatFilter,
      visible.length,
      last?.tick || '',
      last?.kind || '',
      last?.name || '',
      last?.message || '',
      visible.length ? chatMessages.map(item => item.toxic ? 1 : 0).join('') : ''
    ].join('|');
    if (signature === lastChatSignature) return;
    lastChatSignature = signature;
    const count = $('viewerChatCount');
    if (count) count.textContent = String(visible.length);
    const nearBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 48;
    const previousScrollTop = chatBox.scrollTop;
    const hadMessages = chatBox.childElementCount > 0;
    chatBox.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'viewer-chat-empty';
      empty.textContent = t(chatFilter === 'players' ? 'viewer.chatPlayersEmpty' : 'viewer.chatEmpty');
      chatBox.append(empty);
    } else {
      for (const message of visible.slice(-6)) chatBox.append(buildChatNode(message));
    }
    chatBox.scrollTop = !hadMessages || nearBottom ? chatBox.scrollHeight : previousScrollTop;
  }

  function setHudLogo(id, source, alt) {
    const image = $(id);
    if (!image) return;
    if (source) {
      image.src = source;
      image.alt = alt;
      image.classList.remove('hidden');
    } else {
      image.classList.add('hidden');
      image.removeAttribute('src');
      image.alt = '';
    }
  }

  function syncHudIdentity() {
    const redName = $('hudRedName');
    const blueName = $('hudBlueName');
    const redLabel = I18N.teamName('red', report);
    const blueLabel = I18N.teamName('blue', report);
    if (redName) redName.textContent = redLabel;
    if (blueName) blueName.textContent = blueLabel;
    setHudLogo('hudRedLogo', I18N.teamLogo('red', report), redLabel);
    setHudLogo('hudBlueLogo', I18N.teamLogo('blue', report), blueLabel);
  }

  function syncModeUi() {
    const original = viewMode === 'original';
    viewer.classList.toggle('is-original', original);
    for (const button of modeButtons) {
      const active = button.dataset.viewMode === viewMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const note = $('viewerModeNote');
    if (note) {
      const key = original ? 'viewer.noteOriginal' : 'viewer.noteAdvanced';
      note.setAttribute('data-i18n', key);
      note.textContent = t(key);
    }
    if (original) hideGoal();
  }

  function setViewMode(mode, { persist = true, redraw = true } = {}) {
    const next = mode === 'original' ? 'original' : 'advanced';
    if (next === viewMode) {
      syncModeUi();
      return;
    }
    viewMode = next;
    if (persist) writeViewMode();
    syncModeUi();
    backgroundKey = '';
    if (redraw && data) draw();
  }

  // ------------------------------------------------------------- MODO DT
  // Los trazos se guardan en coordenadas normalizadas (0..1) para que la
  // pizarra sobreviva a cambios de tamaño y de cámara sin tocar el replay.
  function coachPoint(event) {
    const rect = coachCanvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)))
    };
  }

  function coachCircleRadius(from, to) {
    const rect = coachCanvas.getBoundingClientRect();
    return Math.hypot((to.x - from.x) * rect.width, (to.y - from.y) * rect.height) / Math.max(1, rect.width);
  }

  function resizeCoachCanvas() {
    if (!coachCanvas || !coachCtx) return null;
    const rect = coachCanvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(rect.width * ratio));
    const pxH = Math.max(1, Math.round(rect.height * ratio));
    if (coachCanvas.width !== pxW || coachCanvas.height !== pxH) {
      coachCanvas.width = pxW;
      coachCanvas.height = pxH;
    }
    return { width: rect.width, height: rect.height, ratio };
  }

  function paintCoachStroke(g, stroke, width, height) {
    g.strokeStyle = stroke.color;
    g.fillStyle = stroke.color;
    g.lineWidth = stroke.width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (stroke.type === 'pen') {
      const points = stroke.points || [];
      if (!points.length) return;
      g.beginPath();
      g.moveTo(points[0].x * width, points[0].y * height);
      if (points.length === 1) {
        g.lineTo(points[0].x * width + 0.01, points[0].y * height + 0.01);
      } else {
        for (let i = 1; i < points.length; i += 1) {
          g.lineTo(points[i].x * width, points[i].y * height);
        }
      }
      g.stroke();
      return;
    }
    if (stroke.type === 'arrow') {
      const ax = stroke.from.x * width;
      const ay = stroke.from.y * height;
      const bx = stroke.to.x * width;
      const by = stroke.to.y * height;
      const angle = Math.atan2(by - ay, bx - ax);
      const head = Math.max(10, stroke.width * 3.4);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx - Math.cos(angle - 0.5) * head, by - Math.sin(angle - 0.5) * head);
      g.lineTo(bx - Math.cos(angle + 0.5) * head, by - Math.sin(angle + 0.5) * head);
      g.closePath();
      g.fill();
      return;
    }
    if (stroke.type === 'circle') {
      g.beginPath();
      g.arc(stroke.center.x * width, stroke.center.y * height, stroke.radius * width, 0, TAU);
      g.stroke();
    }
  }

  function redrawCoach() {
    if (!coachCtx || !coachEnabled) return;
    const m = resizeCoachCanvas();
    if (!m) return;
    coachCtx.setTransform(1, 0, 0, 1, 0, 0);
    coachCtx.clearRect(0, 0, coachCanvas.width, coachCanvas.height);
    coachCtx.setTransform(m.ratio, 0, 0, m.ratio, 0, 0);
    for (const stroke of coachStrokes) paintCoachStroke(coachCtx, stroke, m.width, m.height);
    if (coachDraft) paintCoachStroke(coachCtx, coachDraft, m.width, m.height);
  }

  function distanceToSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }

  function coachStrokeHit(stroke, point, width, height) {
    const p = { x: point.x * width, y: point.y * height };
    const scale = Math.max(1, width / 900);
    const tolerance = 10 * scale + stroke.width * 0.8;
    if (stroke.type === 'pen') {
      const points = stroke.points || [];
      for (let i = 1; i < points.length; i += 1) {
        const a = { x: points[i - 1].x * width, y: points[i - 1].y * height };
        const b = { x: points[i].x * width, y: points[i].y * height };
        if (distanceToSegment(p, a, b) <= tolerance) return true;
      }
      if (points.length === 1) {
        return Math.hypot(p.x - points[0].x * width, p.y - points[0].y * height) <= tolerance;
      }
      return false;
    }
    if (stroke.type === 'arrow') {
      const a = { x: stroke.from.x * width, y: stroke.from.y * height };
      const b = { x: stroke.to.x * width, y: stroke.to.y * height };
      return distanceToSegment(p, a, b) <= tolerance;
    }
    if (stroke.type === 'circle') {
      const center = { x: stroke.center.x * width, y: stroke.center.y * height };
      return Math.abs(Math.hypot(p.x - center.x, p.y - center.y) - stroke.radius * width) <= tolerance;
    }
    return false;
  }

  function eraseCoachAt(point) {
    const m = resizeCoachCanvas();
    if (!m) return false;
    for (let i = coachStrokes.length - 1; i >= 0; i -= 1) {
      if (coachStrokeHit(coachStrokes[i], point, m.width, m.height)) {
        coachStrokes.splice(i, 1);
        redrawCoach();
        return true;
      }
    }
    return false;
  }

  function syncCoachUi() {
    const pubActive = isPubMode();
    viewer.classList.toggle('is-coach', coachEnabled && !pubActive);
    viewer.classList.toggle('is-pub', pubActive);
    if (coachToggle) {
      coachToggle.classList.toggle('active', coachEnabled && !pubActive);
      coachToggle.setAttribute('aria-pressed', String(coachEnabled && !pubActive));
      coachToggle.hidden = pubActive;
      coachToggle.disabled = pubActive;
    }
    if (coachToolbar) coachToolbar.hidden = pubActive || !coachEnabled;
    if (coachCanvas) {
      coachCanvas.hidden = pubActive || !coachEnabled;
      coachCanvas.dataset.tool = coachTool;
    }
    for (const button of coachToolButtons) {
      const active = button.dataset.coachTool === coachTool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    for (const button of coachColorButtons) {
      const active = button.dataset.coachColor === coachColor;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    if (coachWidthInput) coachWidthInput.value = String(coachWidth);
    redrawCoach();
  }

  function setCoachEnabled(value) {
    const next = Boolean(value);
    if (next === coachEnabled) {
      syncCoachUi();
      return;
    }
    coachEnabled = next;
    if (coachEnabled) {
      if (playing && !exportSession) setPlaying(false);
      coachDraft = null;
      coachPointer = null;
    }
    syncCoachUi();
  }

  function clearCoachStrokes() {
    coachStrokes = [];
    coachDraft = null;
    coachPointer = null;
    redrawCoach();
  }

  function setCoachTool(tool) {
    coachTool = ['pen', 'arrow', 'circle', 'eraser'].includes(tool) ? tool : 'pen';
    coachDraft = null;
    coachPointer = null;
    syncCoachUi();
  }

  function setCoachColor(color) {
    coachColor = COACH_COLORS.includes(color) ? color : COACH_COLORS[0];
    syncCoachUi();
  }

  function gamePauseAtTick(tick) {
    const messages = Array.isArray(data?.chat) ? data.chat : [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if ((Number(message?.tick) || 0) > tick || message?.kind !== 'system') continue;
      const pause = parsePauseChatMessage(message.message ?? message.text ?? '');
      if (!pause) continue;
      return pause.paused ? { tick: Number(message.tick) || 0, actor: pause.actor } : null;
    }
    return null;
  }

  function hideGamePauseAlert() {
    if (!gamePauseAlert) return;
    gamePauseAlert.classList.add('hidden');
    gamePauseAlertKey = '';
  }

  function syncGamePauseAlert(tick) {
    if (!gamePauseAlert) return;
    const pause = gamePauseAtTick(tick);
    const key = pause ? `${pause.tick}:${pause.actor}:${I18N.language || ''}` : '';
    if (key === gamePauseAlertKey) return;
    gamePauseAlertKey = key;
    gamePauseAlert.classList.toggle('hidden', !pause);
    if (!pause) {
      if (gamePauseAlertText) gamePauseAlertText.textContent = '';
      return;
    }
    if (gamePauseAlertText) {
      gamePauseAlertText.textContent = pause.actor ? t('viewer.gamePausedBy', { name: pause.actor }) : '';
      gamePauseAlertText.hidden = !pause.actor;
    }
  }

  function leagueAlertAtTick(tick) {
    if (!report?.league?.enabled || report.leagueReset) return null;
    const allEvents = Array.isArray(report.league.events) ? report.league.events : [];
    // Los eventos de partidos anteriores de la repetición se listan en el panel,
    // pero el visor solo avisa de los del partido analizado (o del que lo abre).
    const events = allEvents.filter(event => event.selected !== false || event.startsMatch);
    if (!events.length) return null;
    // El aviso de confirmación de !swap fue retirado de la interfaz. El
    // intercambio automático de marcadores sigue funcionando en el informe.
    // Un cambio manual de un solo jugador se sigue avisando, pero no reinicia
    // estadísticas: solo el !swap o el intercambio masivo lo hacen.
    const manualChange = [...events].reverse().find(event => (
      event.type === 'change' && event.tick <= tick && tick - event.tick <= 450
    ));
    if (manualChange) {
      const key = `change:${manualChange.tick}:${manualChange.time || ''}`;
      if (leagueAlertDismissedKey !== key) {
        return { kind: 'change', event: manualChange, key, canReset: false };
      }
    }
    const boundary = [...events].reverse().find(event => (
      (event.type === 'rr' || event.type === 'stop')
      && event.tick <= tick
      && tick - event.tick <= (event.startsMatch ? 900 : 600)
    ));
    if (boundary) {
      const key = `${boundary.type}:${boundary.tick}:${boundary.time || ''}`;
      if (leagueAlertDismissedKey !== key) {
        const canReset = boundary.type === 'rr'
          && report.league.reset?.type === 'rr'
          && report.league.reset?.tick === boundary.tick;
        return {
          kind: boundary.type,
          event: boundary,
          key,
          canReset
        };
      }
    }
    const pause = [...events].reverse().find(event => (
      event.type === 'pause' && event.tick <= tick && tick - event.tick <= 450
    ));
    if (pause) {
      const key = `pause:${pause.tick}:${pause.time || ''}`;
      if (leagueAlertDismissedKey !== key) {
        return { kind: 'pause', event: pause, key, canReset: false };
      }
    }
    return null;
  }

  function hideLeagueAlert() {
    if (!leagueAlert) return;
    leagueAlert.classList.add('hidden');
    leagueAlertKey = '';
    leagueAlertSignature = '';
  }

  function syncLeagueAlert(tick) {
    if (!leagueAlert) return;
    const alert = leagueAlertAtTick(tick);
    if (!alert) {
      if (leagueAlertKey) hideLeagueAlert();
      return;
    }
    const signature = `${alert.kind}:${alert.key}:${alert.canReset ? 'decision' : 'info'}:${I18N.language || ''}`;
    if (signature === leagueAlertSignature) return;
    leagueAlertSignature = signature;
    leagueAlertKey = alert.key;
    const alertStyle = {
      rr: ['↻', 'league.rr', alert.canReset ? 'league.rrPromptViewer' : 'league.rrDetail'],
      stop: ['🛑', 'league.stopTitle', 'league.stopViewer'],
      pause: ['⏸', 'league.pauseTitle', 'league.pauseViewer'],
      change: ['↔', 'league.changeShort', 'league.changeViewer'],
      swap: ['⇄', 'league.swapShort', 'league.swapViewer']
    }[alert.kind] || ['↻', 'league.rr', 'league.rrDetail'];
    leagueAlert.classList.remove('hidden', 'is-rr', 'is-swap', 'is-stop', 'is-pause', 'is-change');
    leagueAlert.classList.add(`is-${alert.kind}`);
    if (leagueAlertIcon) leagueAlertIcon.textContent = alertStyle[0];
    if (leagueAlertTitle) leagueAlertTitle.textContent = t(alertStyle[1]);
    if (leagueAlertText) leagueAlertText.textContent = t(alertStyle[2]);
    if (leagueAlertReset) {
      leagueAlertReset.classList.toggle('hidden', !alert.canReset);
      leagueAlertReset.textContent = t(alert.kind === 'rr' ? 'league.rrYesViewer' : 'league.swapYesViewer');
    }
    if (leagueAlertKeep) {
      leagueAlertKeep.classList.toggle('hidden', !alert.canReset);
      leagueAlertKeep.textContent = t(alert.kind === 'rr' ? 'league.rrNoViewer' : 'league.swapNoViewer');
    }
    if (leagueAlertDismiss) {
      leagueAlertDismiss.classList.toggle('hidden', alert.canReset);
      leagueAlertDismiss.setAttribute('aria-label', t('league.dismiss'));
    }
  }

  if (leagueAlertReset) {
    leagueAlertReset.addEventListener('click', () => {
      if (typeof window.applyLeagueResetView !== 'function' || !window.applyLeagueResetView()) {
        leagueAlertDismissedKey = leagueAlertKey;
        syncLeagueAlert(frameTick(Math.floor(pos)));
      }
    });
  }
  if (leagueAlertKeep) {
    leagueAlertKeep.addEventListener('click', () => {
      leagueAlertDismissedKey = leagueAlertKey;
      hideLeagueAlert();
    });
  }
  if (leagueAlertDismiss) {
    leagueAlertDismiss.addEventListener('click', () => {
      leagueAlertDismissedKey = leagueAlertKey;
      hideLeagueAlert();
    });
  }

  function timelineSecondsForFrame(frame) {
    if (!frame) return 0;
    const clockSeconds = frameGameClockSeconds(frame);
    return clockSeconds !== null ? clockSeconds : Math.max(0, (Number(frame.tick) || 0) / 60);
  }

  function syncTimelineDuration() {
    if (!timeTotalLabel) return;
    const frames = data?.frames;
    if (!frames?.length) {
      timeTotalLabel.textContent = '0:00';
      return;
    }
    timeTotalLabel.textContent = formatTime(timelineSecondsForFrame(frames[frames.length - 1]));
  }

  function updateTimelineProgress(index) {
    if (!seekInput) return;
    const max = Math.max(0, (data?.frames?.length || 1) - 1);
    const progress = max > 0 ? Math.max(0, Math.min(1, Number(index) / max)) : 0;
    seekInput.style.setProperty('--seek-progress', `${progress * 100}%`);
  }

  function updateSeekPreview(clientX) {
    if (!seekPreview || !seekWrap || !seekInput || !data?.frames?.length) return;
    const rect = seekWrap.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const frameIndex = Math.round(ratio * (data.frames.length - 1));
    seekPreview.textContent = formatTime(timelineSecondsForFrame(data.frames[frameIndex]));
    seekPreview.style.left = `${ratio * 100}%`;
    seekPreview.classList.add('is-visible');
  }

  function syncHud(tick, frame) {
    syncLeagueAlert(tick);
    syncGamePauseAlert(tick);
    const score = scoreAtTick(tick);
    const clockSeconds = frameGameClockSeconds(frame);
    const seconds = clockSeconds !== null ? clockSeconds : Math.max(0, tick / 60);
    const signature = `${score.red}:${score.blue}:${Math.floor(seconds)}`;
    if (signature === lastHudSignature) return;
    lastHudSignature = signature;
    const redEl = $('hudRedScore');
    const blueEl = $('hudBlueScore');
    const clockEl = $('hudClock');
    if (redEl) redEl.textContent = String(score.red);
    if (blueEl) blueEl.textContent = String(score.blue);
    if (clockEl) clockEl.textContent = formatTime(seconds);
    if (timeLabel) timeLabel.textContent = formatTime(seconds);
  }

  function draw() {
    if (!data?.frames?.length) return;
    const i = Math.max(0, Math.min(Math.floor(pos), data.frames.length - 1));
    const frame = data.frames[i];
    const followingFrame = data.frames[i + 1] || frame;
    const sameStadium = followingFrame.s === frame.s;
    // No mezclar posiciones de dos mapas distintos en el fotograma de cambio.
    const nextFrame = sameStadium ? followingFrame : frame;
    const rawPreviousFrame = data.frames[i - 1] || null;
    const previousFrame = rawPreviousFrame && rawPreviousFrame.s === frame.s ? rawPreviousFrame : null;
    const t = nextFrame === frame ? 0 : Math.max(0, Math.min(1, pos - i));
    const stadium = data.stadiums?.[frame.s];
    if (!stadium) return;

    ensureScene(stadium);
    if (!resizeCanvas()) return;
    if (backgroundKey !== backgroundSignature()) rebuildBackground();
    if (!background) return;
    const original = viewMode === 'original';
    const tick = frameTick(i);

    const { fieldW, fieldH, sceneW, marginY } = scene;
    const simulation = extrapolationMs > 0
      ? simulateExtrapolation(frame, nextFrame, t, stadium, extrapolationMs, previousFrame)
      : null;

    // Cámara: centrada en el balón en el instante actual (con extrapolación).
    const ball = frame.d?.[0];
    const nextBall = nextFrame.d?.[0];
    const interpolatedBallX = interpolatePosition(Number(ball?.[0]), Number(nextBall?.[0]), t, 70);
    const interpolatedBallY = interpolatePosition(Number(ball?.[1]), Number(nextBall?.[1]), t, 70);
    const camTargetX = simulation?.ball?.x ?? interpolatedBallX;
    const camTargetY = simulation?.ball?.y ?? interpolatedBallY;
    // Ligera anticipación hacia la velocidad del balón (unidades por tick).
    const ballVx = simulation?.ball?.vx ?? interpolateLinear(ball?.[4], nextBall?.[4], t);
    const ballVy = simulation?.ball?.vy ?? interpolateLinear(ball?.[5], nextBall?.[5], t);
    const lookAhead = 4;
    const camera = updateCamera(
      camTargetX + Math.max(-80, Math.min(80, ballVx * lookAhead)),
      camTargetY + Math.max(-80, Math.min(80, ballVy * lookAhead)),
      tick,
      Math.hypot(ballVx, ballVy)
    );

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (camera.zoom > 1) {
      const zx = (metrics.pxW / sceneW) * camera.zoom;
      const zy = (metrics.pxH / scene.sceneH) * camera.zoom;
      const halfW = metrics.pxW / (2 * zx);
      const halfH = metrics.pxH / (2 * zy);
      const limX = Math.max(0, sceneW / 2 - halfW);
      const limY = Math.max(0, scene.sceneH / 2 - halfH);
      const ccx = Math.max(-limX, Math.min(limX, camera.cx));
      const ccy = Math.max(-limY, Math.min(limY, camera.cy));
      // El fondo y los objetos comparten el mismo origen: el centro del campo
      // (0, 0) se desplaza a (halfW - ccx, halfH - ccy). Antes se pintaba el
      // fondo con un origen distinto y quedaba negro casi todo el visor.
      ctx.setTransform(zx, 0, 0, zy, 0, 0);
      ctx.translate(halfW - ccx, halfH - ccy);
      ctx.drawImage(background, -sceneW / 2, -scene.sceneH / 2, sceneW, scene.sceneH);
    } else {
      ctx.drawImage(background, 0, 0);
      ctx.setTransform(metrics.pxW / sceneW, 0, 0, metrics.pxH / scene.sceneH, 0, 0);
      ctx.translate(sceneW / 2, scene.sceneH / 2);
    }

    // Objetos estáticos del estadio (postes interiores, etc.).
    if (Array.isArray(frame.d)) {
      for (let k = 1; k < frame.d.length; k += 1) {
        const disc = frame.d[k];
        if (!disc) continue;
        const nextDisc = nextFrame.d?.[k];
        const simulatedDisc = simulation?.statics?.get(k);
        const x = simulatedDisc?.x ?? interpolatePosition(Number(disc[0]), Number(nextDisc?.[0]), t, 70);
        const y = simulatedDisc?.y ?? interpolatePosition(Number(disc[1]), Number(nextDisc?.[1]), t, 70);
        const radius = Number(disc[2]) || 5;
        if (!original && Math.abs(x) >= fieldW - 1) continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, TAU);
        ctx.fillStyle = disc[3] || '#ffffff';
        ctx.fill();
        if (original) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#000000';
        } else {
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = 'rgba(0, 0, 0, .4)';
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    const nextPlayers = new Map((nextFrame.p || []).map(player => [player[0], player]));
    const players = [];
    for (const raw of frame.p || []) {
      const [id, x, y, team, radius, , , , , , jersey, avatar, number] = raw;
      const next = nextPlayers.get(id);
      const simulated = simulation?.players?.get(id);
      const px = simulated?.x ?? interpolatePosition(Number(x), Number(next?.[1]), t, 100);
      const py = simulated?.y ?? interpolatePosition(Number(y), Number(next?.[2]), t, 100);
      players.push({
        id,
        x: px,
        y: py,
        team,
        radius: Math.max(1, Number(radius) || 15),
        jersey: typeof jersey === 'string' ? jersey : '',
        avatar: typeof avatar === 'string' ? avatar : '',
        number: Number(number) || 0,
        name: data.names?.[id] || ''
      });
    }
    // Contenemos solo el dibujo en el perímetro avanzado, sin agrandar el disco
    // real: el radio visual es exactamente el radio de HaxBall.
    if (!original) {
      for (const player of players) {
        const limitX = Math.max(0, fieldW - player.radius);
        const limitY = Math.max(0, fieldH - player.radius);
        player.x = Math.max(-limitX, Math.min(limitX, player.x));
        player.y = Math.max(-limitY, Math.min(limitY, player.y));
      }
    }
    players.sort((a, b) => a.y - b.y);

    // Orden de capas de HaxBall: primero las sombras, encima todos los nombres,
    // después los discos de jugador y al final el balón. Así el disco de un
    // jugador inferior tapa el nombre del jugador superior, como en el juego.
    if (!original) {
      for (const player of players) drawPlayerShadow(player.x, player.y, player.radius);
    }

    const labelScreenPx = original ? 12.5 : 10.5;
    const labelWorldPx = labelScreenPx * (sceneW / Math.max(1, metrics.cssW));
    const labelFont = (original ? labelWorldPx : Math.min(28, Math.max(11, labelWorldPx))) / camera.zoom;
    for (const player of players) {
      if (Math.abs(player.x) <= fieldW && Math.abs(player.y) <= fieldH + 20) {
        if (original) {
          drawClassicPlayerLabel(
            player.x,
            player.y + player.radius + labelFont * 1.12,
            player.name,
            player.team,
            labelFont
          );
        } else {
          let labelY = player.y + player.radius + labelFont * 1.08;
          const labelHeight = labelFont * 1.55;
          if (labelY + labelHeight / 2 > fieldH - 2) {
            labelY = player.y - player.radius - labelHeight / 2 - labelFont * 0.18;
          }
          drawPlayerLabel(player.x, labelY, player.name, player.team, labelFont, { w: fieldW, h: fieldH });
        }
      }
    }

    if (original) {
      for (const player of players) drawClassicPlayer(player.x, player.y, player.radius, player.team, player);
    } else {
      for (const player of players) drawPlayer(player.x, player.y, player.radius, player.team, player);
    }

    let ballX = 0;
    let ballY = 0;
    if (ball) {
      ballX = simulation?.ball?.x ?? interpolatedBallX;
      ballY = simulation?.ball?.y ?? interpolatedBallY;
      const previousX = interpolatedBallX;
      const previousY = interpolatedBallY;
      if (original) drawClassicBall(ballX, ballY, Math.max(0.5, Number(ball[2]) || 5.8), ball[3]);
      else drawBall(ballX, ballY, Math.max(0.5, Number(ball[2]) || 5.8), previousX, previousY);
    }

    syncHud(tick, frame);
    updateChat(tick);
    if (seekInput) {
      seekInput.value = String(i);
      updateTimelineProgress(i);
    }
    void marginY;
  }

  // -------------------------------------------------------------- PLAYBACK
  function updatePlayButton() {
    if (!playButton) return;
    const atEnd = data?.frames?.length && pos >= data.frames.length - 1;
    if (playLabel) playLabel.textContent = playing ? t('viewer.pause') : (atEnd ? t('viewer.replay') : t('viewer.play'));
    playButton.classList.toggle('is-playing', playing);
    playButton.setAttribute('aria-label', playing ? t('viewer.pauseAria') : t('viewer.playAria'));
  }

  function updatePauseOverlay() {
    if (pauseOverlay) {
      const visible = Boolean(data?.frames?.length)
        && paused
        && !exportSession?.active;
      pauseOverlay.classList.toggle('is-visible', visible);
      pauseOverlay.setAttribute('aria-hidden', String(!visible));
    }
  }

  function setPlaying(value) {
    playing = Boolean(value) && Boolean(data);
    paused = !playing;
    viewer.classList.toggle('is-paused', paused);
    updatePlayButton();
    updatePauseOverlay();
    if (playing) lastFrameTime = performance.now();
    else stopAllViewerAudio();
    applyMix();
  }

  function resetPlaybackCursor(index = 0) {
    soundCursor = upperBoundTick(frameTick(index));
    lastHudSignature = '';
    kickFxAt = -Infinity;
  }

  function loop(now) {
    if (!paused && playing && data?.frames?.length) {
      const delta = Math.min(Math.max(0, now - lastFrameTime), 100) / 1000;
      lastFrameTime = now;
      const before = pos;
      const speed = Math.max(0.25, Number(speedSelect?.value) || 1);
      pos += delta * 60 / Math.max(1, Number(data.every) || 1) * speed;
      if (pos >= data.frames.length - 1) {
        pos = data.frames.length - 1;
        setPlaying(false);
      }
      const previousTick = frameTick(Math.floor(before));
      const currentTick = frameTick(Math.floor(pos));
      if (!scrubbing && currentTick >= previousTick) processSounds(previousTick, currentTick);
      draw();
    }
    requestAnimationFrame(loop);
  }

  async function togglePlayback() {
    if (!data) return;
    if (!muted && audio?.state !== 'running') unlockViewerAudio();
    if (pos >= data.frames.length - 1) {
      pos = 0;
      hideGoal();
      resetPlaybackCursor(0);
      draw();
    }
    setPlaying(!playing);
  }

  // ----------------------------------------------------------------- EVENTS
  for (const button of modeButtons) {
    button.addEventListener('click', () => setViewMode(button.dataset.viewMode));
  }

  if (coachToggle) coachToggle.addEventListener('click', () => setCoachEnabled(!coachEnabled));
  for (const button of coachToolButtons) {
    button.addEventListener('click', () => setCoachTool(button.dataset.coachTool));
  }
  for (const button of coachColorButtons) {
    button.addEventListener('click', () => setCoachColor(button.dataset.coachColor));
  }
  if (coachWidthInput) {
    coachWidthInput.addEventListener('input', () => {
      coachWidth = Math.max(1, Math.min(16, Number(coachWidthInput.value) || 4));
    });
  }
  if (coachClearButton) {
    coachClearButton.addEventListener('click', () => { clearCoachStrokes(); });
  }

  if (coachCanvas && coachCtx) {
    coachCanvas.addEventListener('pointerdown', event => {
      if (!coachEnabled) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      const point = coachPoint(event);
      if (coachTool === 'eraser') {
        eraseCoachAt(point);
        return;
      }
      coachPointer = event.pointerId;
      if (coachTool === 'pen') {
        coachDraft = { type: 'pen', color: coachColor, width: coachWidth, points: [point] };
      } else if (coachTool === 'arrow') {
        coachDraft = { type: 'arrow', color: coachColor, width: coachWidth, from: point, to: point };
      } else {
        coachDraft = { type: 'circle', color: coachColor, width: coachWidth, center: point, radius: 0 };
      }
      try { coachCanvas.setPointerCapture(event.pointerId); } catch { /* sin captura */ }
      redrawCoach();
    });

    coachCanvas.addEventListener('pointermove', event => {
      if (!coachEnabled || coachPointer !== event.pointerId || !coachDraft) return;
      event.preventDefault();
      const point = coachPoint(event);
      if (coachDraft.type === 'pen') {
        const last = coachDraft.points[coachDraft.points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.0015) {
          coachDraft.points.push(point);
        }
      } else if (coachDraft.type === 'arrow') {
        coachDraft.to = point;
      } else {
        coachDraft.radius = coachCircleRadius(coachDraft.center, point);
      }
      redrawCoach();
    });

    const finishCoachStroke = event => {
      if (coachPointer !== event.pointerId) return;
      const draft = coachDraft;
      coachPointer = null;
      coachDraft = null;
      if (event.type === 'pointerup' && draft) {
        if (draft.type === 'pen') {
          if (draft.points.length) coachStrokes.push(draft);
        } else if (draft.type === 'arrow') {
          const rect = coachCanvas.getBoundingClientRect();
          const length = Math.hypot((draft.to.x - draft.from.x) * rect.width, (draft.to.y - draft.from.y) * rect.height);
          if (length > 4) coachStrokes.push(draft);
        } else if (draft.type === 'circle') {
          if (draft.radius * Math.max(1, coachCanvas.getBoundingClientRect().width) > 4) coachStrokes.push(draft);
        }
      }
      try { coachCanvas.releasePointerCapture(event.pointerId); } catch { /* sin captura */ }
      redrawCoach();
    };
    coachCanvas.addEventListener('pointerup', finishCoachStroke);
    coachCanvas.addEventListener('pointercancel', finishCoachStroke);
  }

  for (const button of chatFilterButtons) {
    button.addEventListener('click', () => {
      const next = button.dataset.chatFilter === 'players' ? 'players' : 'all';
      if (chatFilter === next) return;
      chatFilter = next;
      for (const item of chatFilterButtons) item.classList.toggle('active', item === button);
      lastChatSignature = '';
      updateChat(frameTick(Math.floor(pos)));
    });
  }

  if (pubPlayerFilter) {
    pubPlayerFilter.addEventListener('change', () => {
      pubSelectedPlayer = pubPlayerFilter.value || '';
      clearPubMessageSearch();
      renderPubPanel();
    });
  }
  if (pubMessageSearch) {
    pubMessageSearch.addEventListener('submit', event => {
      event.preventDefault();
      searchPubPlayerMessage();
    });
  }
  if (pubCopyButton) {
    pubCopyButton.addEventListener('click', () => { copyPubEvidence(); });
  }
  if (pubPanelToggle) {
    pubPanelToggle.addEventListener('click', () => {
      pubPanelCollapsed = !pubPanelCollapsed;
      syncPubPanelCollapse();
    });
    syncPubPanelCollapse();
  }
  if (chatOverlayToggle) {
    chatOverlayToggle.addEventListener('click', () => {
      setChatOverlayVisible(!chatOverlayVisible);
    });
  }

  if (fullscreenButton) {
    const canRequestFullscreen = Boolean(viewer.requestFullscreen || viewer.webkitRequestFullscreen);
    fullscreenButton.hidden = !canRequestFullscreen;
    if (canRequestFullscreen) {
      fullscreenButton.addEventListener('click', toggleViewerFullscreen);
      document.addEventListener('fullscreenchange', syncViewerFullscreen);
      document.addEventListener('webkitfullscreenchange', syncViewerFullscreen);
      syncViewerFullscreen();
    }
  }

  if (seekWrap && seekPreview) {
    seekWrap.addEventListener('pointermove', event => {
      if (!data?.frames?.length) return;
      updateSeekPreview(event.clientX);
    });
    seekWrap.addEventListener('pointerleave', () => {
      seekPreview.classList.remove('is-visible');
    });
    seekWrap.addEventListener('pointercancel', () => {
      seekPreview.classList.remove('is-visible');
    });
  }

  if (playButton) playButton.addEventListener('click', togglePlayback);

  if (seekInput) {
    const beginScrubbing = () => {
      if (scrubbing) return;
      scrubbing = true;
      stopAllViewerAudio();
      applyMix();
    };
    const endScrubbing = () => {
      if (!scrubbing) return;
      scrubbing = false;
      applyMix();
    };
    seekInput.addEventListener('pointerdown', beginScrubbing);
    seekInput.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
        beginScrubbing();
      }
    });
    seekInput.addEventListener('input', () => {
      if (!data?.frames?.length) return;
      beginScrubbing();
      pos = Math.max(0, Math.min(data.frames.length - 1, Number(seekInput.value) || 0));
      resetPlaybackCursor(Math.floor(pos));
      hideGoal();
      if (playing && pos >= data.frames.length - 1) setPlaying(false);
      draw();
    });
    seekInput.addEventListener('change', endScrubbing);
    seekInput.addEventListener('pointerup', endScrubbing);
    seekInput.addEventListener('pointercancel', endScrubbing);
    seekInput.addEventListener('keyup', endScrubbing);
    seekInput.addEventListener('blur', endScrubbing);
    document.addEventListener('pointerup', endScrubbing);
  }

  for (const button of camButtons) {
    button.addEventListener('click', () => setCamLevel(Number(button.dataset.viewCam)));
  }
  if (camAutoButton) {
    camAutoButton.addEventListener('click', () => setCamAuto(!camAuto));
  }
  if (extrapSelect) {
    extrapSelect.addEventListener('change', () => {
      const value = Number(extrapSelect.value);
      extrapolationMs = EXTRAPOLATION_OPTIONS.includes(value) ? value : 0;
      writeNumberPref('vivet:extrapolation', extrapolationMs);
      if (data) draw();
    });
  }
  document.addEventListener('vivet:language', () => {
    syncCamUi();
    updatePlayButton();
    updateAudioUi();
    updatePauseOverlay();
    if (data) draw();
  });

  syncCamUi();

  if (speedSelect) {
    speedSelect.addEventListener('change', () => {
      lastFrameTime = performance.now();
    });
  }

  if (muteButton) muteButton.addEventListener('click', () => { toggleMute(); });

  if (audioHint) {
    audioHint.addEventListener('click', () => { unlockViewerAudio(); });
  }

  if (stage) {
    stage.addEventListener('pointerdown', event => {
      if (event.target?.closest?.('button')) return;
      if (!muted && audio?.state !== 'running') unlockViewerAudio();
    });
  }

  document.addEventListener('keydown', event => {
    if (!data || viewer.classList.contains('hidden')) return;
    if (exportSession?.active) return;
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayback();
    } else if (event.key?.toLowerCase() === 'm') {
      event.preventDefault();
      toggleMute();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (!data.frames?.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowLeft' ? -150 : 150;
      pos = Math.max(0, Math.min(data.frames.length - 1, Math.floor(pos) + step));
      resetPlaybackCursor(Math.floor(pos));
      hideGoal();
      draw();
    }
  });

  if (typeof ResizeObserver !== 'undefined' && visual) {
    const observer = new ResizeObserver(() => {
      if (exportSession?.active) {
        cancelExport();
        showExportNotice('error', t('viewer.export.failed'), t('viewer.export.errorHint'));
        return;
      }
      if (data) draw();
      if (coachEnabled) redrawCoach();
    });
    observer.observe(visual);
  } else {
    window.addEventListener('resize', () => {
      if (data) draw();
      if (coachEnabled) redrawCoach();
    });
  }

  function isViewerFullscreen() {
    return (document.fullscreenElement || document.webkitFullscreenElement || null) === viewer;
  }

  function syncViewerFullscreen() {
    if (!fullscreenButton) return;
    const active = isViewerFullscreen();
    if (!active && exportMenuOpen) closeExportMenu();
    if (exportMenu) {
      if (active) {
        if (exportMenu.parentElement !== viewer) {
          if (!exportMenuHome) exportMenuHome = exportMenu.parentElement;
          viewer.appendChild(exportMenu);
        }
      } else if (exportMenuHome) {
        exportMenuHome.appendChild(exportMenu);
        exportMenuHome = null;
      }
    }
    fullscreenButton.classList.toggle('is-fullscreen', active);
    fullscreenButton.title = t(active ? 'viewer.fullscreenExit' : 'viewer.fullscreen');
    fullscreenButton.setAttribute('aria-label', t(active ? 'viewer.fullscreenExit' : 'viewer.fullscreenAria'));
  }

  async function toggleViewerFullscreen() {
    try {
      if (isViewerFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
        return;
      }
      const request = viewer.requestFullscreen || viewer.webkitRequestFullscreen;
      if (request) await request.call(viewer);
    } catch (error) {
      console.warn('No se pudo activar la pantalla completa:', error);
    }
  }

  document.addEventListener('vivet:language', () => {
    syncModeUi();
    syncHudIdentity();
    updateAudioUi();
    updatePlayButton();
    renderGoalMarkers();
    renderPubPanel();
    syncExportUi();
    if (exportMenuOpen) positionExportMenu();
    lastChatSignature = '';
    updateChat(frameTick(Math.floor(pos)));
    leagueAlertSignature = '';
    syncLeagueAlert(frameTick(Math.floor(pos)));
    gamePauseAlertKey = '';
    syncGamePauseAlert(frameTick(Math.floor(pos)));
    syncViewerFullscreen();
  });

  function seekViewerToTick(tick) {
    if (!data?.frames?.length) return false;
    stopActiveSamples();
    const target = Math.max(0, Number(tick) || 0);
    let low = 0;
    let high = data.frames.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (frameTick(middle) < target) low = middle + 1;
      else high = middle;
    }
    pos = low;
    if (seekInput) seekInput.value = String(low);
    resetPlaybackCursor(low);
    draw();
    updateChat(frameTick(low));
    return true;
  }

  // ----------------------------------------------------------- EXPORT VIDEO
  const EXPORT_MIME_TYPES = [
    // VP8 entrega los bloques finales al instante en Chrome/macOS. El video
    // MP4 por hardware puede retener el búfer ~20 s al llamar a stop().
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1.4d0028',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4'
  ];
  const EXPORT_MAX_WIDTH = 1920;
  const EXPORT_GOAL_BEFORE_TICKS = 5 * 60;
  const EXPORT_GOAL_AFTER_TICKS = 3 * 60;

  function lowerBoundTick(tick) {
    if (!data?.frames?.length) return 0;
    let low = 0;
    let high = data.frames.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (frameTick(middle) < tick) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function exportFormat() {
    if (typeof window.MediaRecorder === 'undefined') return null;
    const supported = typeof window.MediaRecorder.isTypeSupported === 'function'
      ? type => window.MediaRecorder.isTypeSupported(type)
      : () => true;
    const mimeType = EXPORT_MIME_TYPES.find(type => supported(type)) || '';
    if (!mimeType && typeof window.MediaRecorder.isTypeSupported === 'function') return null;
    const isMp4 = mimeType.startsWith('video/mp4');
    return { mimeType, extension: isMp4 ? 'mp4' : 'webm' };
  }

  function exportBaseName() {
    const raw = safeText(report?.match?.filename, t('viewer.export.defaultName'));
    return raw
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || t('viewer.export.defaultName');
  }

  function exportFileName(session, extension) {
    let suffix = '-clip';
    if (session.mode === 'full') suffix = '';
    else if (session.mode === 'goal') suffix = `-gol-${session.goalNumber}`;
    return `${exportBaseName()}${suffix}.${extension}`;
  }

  function downloadExportBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function exportHudText(session) {
    const key = session.mode === 'goal'
      ? 'viewer.export.recordingGoal'
      : session.mode === 'full'
        ? 'viewer.export.recordingFull'
        : 'viewer.export.recordingClip';
    return t(key, { number: session.goalNumber || '' });
  }

  function updateExportHud(session, elapsedMs = 0) {
    if (!exportHud) return;
    const elapsed = Math.max(0, elapsedMs / 1000);
    if (exportLabel) exportLabel.textContent = exportHudText(session);
    if (exportElapsed) exportElapsed.textContent = formatTime(elapsed);
    if (exportRec) exportRec.hidden = false;
    if (exportDetail) {
      exportDetail.hidden = false;
      if (session.status === 'finishing') exportDetail.textContent = t('viewer.export.finishing');
      else if (session.mode === 'now') exportDetail.textContent = t('viewer.export.nowHint');
      else exportDetail.textContent = t('viewer.export.autoHint');
    }
    if (exportStop) {
      exportStop.hidden = false;
      exportStop.disabled = session.status === 'finishing';
      exportStop.textContent = session.status === 'finishing'
        ? t('viewer.export.generating')
        : (session.mode === 'now'
          ? t('viewer.export.stopDownload')
          : t('viewer.export.cancel'));
    }
    if (exportProgress) {
      if (session.mode === 'now' || !session.duration) {
        exportProgress.removeAttribute('value');
      } else {
        exportProgress.max = 100;
        exportProgress.value = Math.min(100, (elapsed / session.duration) * 100);
      }
    }
  }

  function showExportHud(session) {
    if (!exportHud) return;
    exportHud.classList.remove('is-error', 'is-notice');
    exportHud.hidden = false;
    exportHud.setAttribute('aria-live', 'polite');
    if (exportElapsed) exportElapsed.hidden = false;
    if (exportProgress) exportProgress.hidden = false;
    updateExportHud(session);
  }

  function hideExportHud() {
    if (!exportHud) return;
    exportHud.hidden = true;
    exportHud.classList.remove('is-error', 'is-notice');
    if (exportRec) exportRec.hidden = true;
    if (exportElapsed) exportElapsed.hidden = true;
    if (exportProgress) exportProgress.hidden = true;
    if (exportDetail) {
      exportDetail.hidden = true;
      exportDetail.textContent = '';
    }
    if (exportStop) {
      exportStop.hidden = true;
      exportStop.disabled = false;
    }
  }

  function hideExportNotice() {
    hideExportHud();
    exportNotice = null;
  }

  function showExportNotice(kind, message, detail = '', { autoHide = true } = {}) {
    if (!exportHud) return;
    window.clearTimeout(exportNoticeTimer);
    exportNotice = { kind, message, detail };
    exportHud.hidden = false;
    exportHud.classList.toggle('is-error', kind === 'error');
    exportHud.classList.toggle('is-notice', kind !== 'error');
    if (exportLabel) exportLabel.textContent = message;
    if (exportRec) exportRec.hidden = true;
    if (exportElapsed) exportElapsed.hidden = true;
    if (exportProgress) exportProgress.hidden = true;
    if (exportDetail) {
      exportDetail.hidden = !detail;
      exportDetail.textContent = detail;
    }
    if (exportStop) {
      exportStop.hidden = false;
      exportStop.disabled = false;
      exportStop.textContent = t('viewer.export.close');
    }
    if (autoHide && kind !== 'error') {
      exportNoticeTimer = window.setTimeout(() => {
        if (exportNotice?.message === message) hideExportNotice();
      }, 6000);
    }
  }

  function closeExportMenu({ focusToggle = false } = {}) {
    if (!exportMenu || !exportMenuOpen) return;
    exportMenuOpen = false;
    exportMenu.hidden = true;
    exportToggle?.setAttribute('aria-expanded', 'false');
    if (exportGoalToggle) exportGoalToggle.setAttribute('aria-expanded', 'false');
    if (exportGoals) exportGoals.hidden = true;
    if (focusToggle) exportToggle?.focus({ preventScroll: true });
  }

  function positionExportMenu() {
    if (!exportMenu || !exportToggle || exportMenu.hidden) return;
    const margin = 12;
    const gap = 8;
    const button = exportToggle.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - margin * 2);
    exportMenu.style.width = `${Math.max(240, width)}px`;
    const height = Math.min(exportMenu.getBoundingClientRect().height, window.innerHeight - margin * 2);
    let left;
    let top;
    if (isViewerFullscreen()) {
      left = Math.max(margin, (window.innerWidth - width) / 2);
      top = Math.max(margin, (window.innerHeight - height) / 2);
    } else {
      left = Math.max(margin, Math.min(button.right - width, window.innerWidth - width - margin));
      top = button.bottom + gap;
      if (top + height > window.innerHeight - margin) {
        top = button.top - height - gap;
      }
      top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
    }
    exportMenu.style.left = `${left}px`;
    exportMenu.style.top = `${top}px`;
  }

  function renderExportGoals() {
    if (!exportGoals) return;
    exportGoals.replaceChildren();
    if (!goalPairs.length) {
      if (exportGoalHint) exportGoalHint.textContent = t('viewer.export.noGoals');
      return;
    }
    if (exportGoalHint) exportGoalHint.textContent = t('viewer.export.goalHint');
    goalPairs.forEach((pair, index) => {
      const side = goalSide(pair.event?.team || pair.team);
      const goalNumber = index + 1;
      const team = I18N.teamName(side, report);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'viewer-export-goal';
      button.setAttribute('role', 'menuitem');
      const dot = document.createElement('span');
      dot.className = `viewer-export-goal-dot ${side}`;
      dot.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = t('viewer.export.goalOption', {
        number: goalNumber,
        team: `${team}${pair.event?.ownGoal ? t('viewer.ownGoal') : ''}`,
        time: goalClockLabel(pair)
      });
      button.append(dot, label);
      button.addEventListener('click', () => startExport('goal', { goalIndex: index }));
      exportGoals.appendChild(button);
    });
  }

  function openExportMenu() {
    if (!exportMenu || exportSession?.active) return;
    if (!data?.frames?.length) return;
    closeExportMenu();
    renderExportGoals();
    exportMenuOpen = true;
    exportMenu.hidden = false;
    exportToggle?.setAttribute('aria-expanded', 'true');
    positionExportMenu();
    const first = exportMenu.querySelector('button:not(:disabled)');
    first?.focus({ preventScroll: true });
  }

  function toggleExportMenu() {
    if (exportMenuOpen) closeExportMenu();
    else openExportMenu();
  }

  function setExportControlsDisabled(disabled) {
    if (exportToggle) exportToggle.disabled = disabled;
    if (playButton) playButton.disabled = disabled;
    if (seekInput) seekInput.disabled = disabled;
    if (speedSelect) speedSelect.disabled = disabled;
  }

  function syncExportUi() {
    if (exportToggle) exportToggle.disabled = !data?.frames?.length || Boolean(exportSession?.active);
    if (exportFull) exportFull.disabled = !data?.frames?.length || Boolean(exportSession?.active);
    if (exportNow) exportNow.disabled = !data?.frames?.length || Boolean(exportSession?.active);
    const goalsAvailable = data?.frames?.length && goalPairs.length && !exportSession?.active;
    if (exportGoalToggle) exportGoalToggle.disabled = !goalsAvailable;
    if (exportGoalHint) {
      exportGoalHint.textContent = goalPairs.length
        ? t('viewer.export.goalHint')
        : t('viewer.export.noGoals');
    }
    if (!goalsAvailable && exportGoals) {
      exportGoals.hidden = true;
      exportGoalToggle?.setAttribute('aria-expanded', 'false');
    }
    if (exportNotice && !exportHud?.hidden) {
      if (exportLabel) exportLabel.textContent = exportNotice.message;
      if (exportDetail && !exportDetail.hidden) exportDetail.textContent = exportNotice.detail;
      if (exportStop) exportStop.textContent = t('viewer.export.close');
    }
  }

  function startExport(mode, { goalIndex = null } = {}) {
    if (exportSession?.active || !data?.frames?.length) return;
    // Nunca se hereda una sesión ni temporizadores de una grabación anterior.
    if (exportSession) cleanupExportState(exportSession);
    let goalPair = null;
    if (mode === 'goal') {
      const index = Number(goalIndex);
      if (!Number.isInteger(index) || !goalPairs[index]) return;
      goalPair = goalPairs[index];
    }
    closeExportMenu();
    hideExportNotice();
    window.clearTimeout(exportNoticeTimer);
    const capture = canvas.captureStream?.bind(canvas);
    if (typeof window.MediaRecorder === 'undefined' || typeof capture !== 'function') {
      showExportNotice('error', t('viewer.export.unsupported'), t('viewer.export.errorHint'));
      return;
    }
    const format = exportFormat();
    if (!format) {
      showExportNotice('error', t('viewer.export.unsupported'), t('viewer.export.errorHint'));
      return;
    }

    const firstTick = Number(data.frames[0]?.tick) || 0;
    const lastTick = Number(data.frames[data.frames.length - 1]?.tick) || 0;
    const goalNumber = mode === 'goal' ? Number(goalIndex) + 1 : null;
    let startTick = firstTick;
    let endTick = lastTick;
    if (mode === 'goal' && goalPair) {
      const goalTick = Number(goalPair.tick) || 0;
      startTick = Math.max(firstTick, goalTick - EXPORT_GOAL_BEFORE_TICKS);
      endTick = Math.min(lastTick, goalTick + EXPORT_GOAL_AFTER_TICKS);
    } else if (mode === 'now') {
      const currentTick = frameTick(Math.floor(pos));
      startTick = Math.max(firstTick, Math.min(lastTick, currentTick));
    }
    let startIndex = lowerBoundTick(startTick);
    let endIndex = lowerBoundTick(endTick);
    if (mode === 'full') {
      startIndex = 0;
      endIndex = data.frames.length - 1;
    } else if (mode === 'goal') {
      startIndex = lowerBoundTick(startTick);
      endIndex = lowerBoundTick(endTick);
      if (endIndex < data.frames.length && frameTick(endIndex) > endTick) endIndex = Math.max(startIndex, endIndex - 1);
      while (endIndex > startIndex && frameTick(endIndex) > endTick) endIndex -= 1;
    } else {
      endIndex = data.frames.length - 1;
      startIndex = Math.max(0, Math.min(data.frames.length - 1, Math.floor(pos)));
      if (startIndex >= data.frames.length - 1) startIndex = 0;
    }
    if (endIndex <= startIndex) {
      showExportNotice('error', t('viewer.export.failed'), t('viewer.export.errorHint'));
      return;
    }

    // Preparamos el sumidero de audio antes de crear el MediaRecorder. Si el
    // visor está silenciado no añadimos pista: el video sale sin audio.
    if (!muted) {
      ensureAudioGraph();
      ensureExportAudioDestination();
      resumeAudioContext();
    }

    const savedSpeed = speedSelect?.value || '1';
    setPlaying(false);
    hideGoal();
    pos = startIndex;
    if (seekInput) seekInput.value = String(startIndex);
    resetPlaybackCursor(startIndex);
    if (speedSelect) speedSelect.value = '1';
    draw();

    const out = document.createElement('canvas');
    const sourceW = Math.max(1, canvas.width);
    const sourceH = Math.max(1, canvas.height);
    const scale = Math.min(1, EXPORT_MAX_WIDTH / sourceW);
    out.width = Math.max(1, Math.round(sourceW * scale));
    out.height = Math.max(1, Math.round(sourceH * scale));
    const outCtx = out.getContext('2d');
    if (!outCtx) {
      showExportNotice('error', t('viewer.export.failed'), t('viewer.export.errorHint'));
      return;
    }

    const session = {
      active: true,
      mode,
      goalNumber,
      startIndex,
      endIndex,
      startTick: frameTick(startIndex),
      endTick: frameTick(endIndex),
      duration: mode === 'now' ? 0 : Math.max(0, (frameTick(endIndex) - frameTick(startIndex)) / 60),
      canvas: out,
      ctx: outCtx,
      stream: null,
      videoStream: null,
      audioTracks: [],
      requestDataTimer: 0,
      stopTimer: 0,
      recorder: null,
      chunks: [],
      frame: 0,
      startedAt: 0,
      status: 'recording',
      finishRequested: false,
      downloadRequested: false,
      error: null,
      finalized: false,
      savedSpeed,
      sourceW,
      sourceH
    };
    exportSession = session;
    updatePauseOverlay();
    setExportControlsDisabled(true);
    viewer.classList.add('is-exporting');
    showExportHud(session);

    try {
      session.videoStream = out.captureStream(30);
      const audioTracks = !muted && audioDestination
        ? audioDestination.stream.getAudioTracks()
        : [];
      session.audioTracks = audioTracks;
      session.stream = audioTracks.length
        ? new MediaStream([...session.videoStream.getVideoTracks(), ...audioTracks])
        : session.videoStream;
      session.recorder = new window.MediaRecorder(session.stream, format.mimeType ? { mimeType: format.mimeType } : undefined);
      session.mimeType = session.recorder.mimeType || format.mimeType;
      if (!session.mimeType && !format.mimeType) session.mimeType = 'video/webm';
      session.extension = String(session.mimeType || '').startsWith('video/mp4') ? 'mp4' : format.extension;
      session.recorder.ondataavailable = event => {
        if (event.data?.size) session.chunks.push(event.data);
      };
      session.recorder.onerror = event => {
        session.error = event?.error || new Error('MediaRecorder error');
        if (session.active) {
          session.finishRequested = true;
          session.downloadRequested = false;
          requestExportStop(session, false);
        }
      };
      session.recorder.onstop = () => finalizeExport(session);
      composeExportFrame(session);
      session.startedAt = performance.now();
      session.recorder.start(250);
      setPlaying(true);
      if (!muted) void unlockViewerAudio();
      lastFrameTime = performance.now();
      session.frame = requestAnimationFrame(() => exportAnimationFrame(session));
    } catch (error) {
      console.warn('No se pudo iniciar la exportación de video:', error);
      cleanupExportState(session);
      showExportNotice('error', t('viewer.export.failed'), t('viewer.export.errorHint'));
    }
  }

  function drawExportWatermark(ctx, w, h) {
    const fontSize = Math.max(10, Math.round(w * 0.011));
    const margin = Math.max(12, Math.round(Math.min(w, h) * 0.026));
    ctx.save();
    ctx.font = `600 ${fontSize}px "DM Sans", Arial, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,0.30)';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.25));
    ctx.fillText('VIVET INTELLIGENCE REPLAYS', w - margin, h - margin);
    ctx.restore();
  }

  function composeExportFrame(session) {
    if (!session || !session.ctx) return;
    const w = session.canvas.width;
    const h = session.canvas.height;
    session.ctx.setTransform(1, 0, 0, 1, 0, 0);
    session.ctx.fillStyle = '#030a12';
    session.ctx.fillRect(0, 0, w, h);
    session.ctx.drawImage(canvas, 0, 0, w, h);
    if (coachEnabled && coachCanvas && coachCanvas.width && coachCanvas.height) {
      session.ctx.drawImage(coachCanvas, 0, 0, w, h);
    }
    // La marca solo se estampa en el canvas temporal de exportación, nunca en
    // el visor ni en el lienzo de reproducción.
    drawExportWatermark(session.ctx, w, h);
  }

  function exportAnimationFrame(session) {
    if (!session || !session.active) return;
    if (!session.startedAt) return;
    composeExportFrame(session);
    const elapsedMs = performance.now() - session.startedAt;
    updateExportHud(session, elapsedMs);
    if (session.finishRequested || (session.mode !== 'now' && session.startedAt && pos >= session.endIndex)) {
      if (!session.finishRequested) requestExportStop(session, true);
      else session.frame = 0;
      return;
    }
    session.frame = requestAnimationFrame(() => exportAnimationFrame(session));
  }

  function requestExportStop(session, download) {
    if (!session || !session.active || session.status === 'finishing') return;
    session.finishRequested = true;
    session.downloadRequested = Boolean(download);
    session.status = 'finishing';
    if (session.frame) {
      cancelAnimationFrame(session.frame);
      session.frame = 0;
    }
    setPlaying(false);
    // El clic para detener sigue siendo una activación de usuario: aprovechamos
    // para asegurar que el contexto de audio siga activo tras la grabación.
    resumeAudioContext();
    updateExportHud(session, performance.now() - session.startedAt);
    const recorder = session.recorder;
    if (recorder && recorder.state !== 'inactive') {
      // No pedimos datos antes de stop(): el bloque final llega con el propio
      // stop y pedirlo antes puede retrasar el cierre en grabaciones sucesivas.
      try { recorder.stop(); } catch (error) { console.warn('No se pudo detener la grabación:', error); }
      window.clearTimeout(session.requestDataTimer);
      session.requestDataTimer = window.setTimeout(() => {
        if (!session.active || session.finalized) return;
        const pending = session.recorder;
        if (!pending || pending.state === 'inactive') return;
        // Red de seguridad para navegadores que dejan el grabador activo tras
        // stop(): solicitamos el último bloque y volvemos a cerrar.
        try { pending.requestData?.(); } catch { /* sin datos parciales */ }
        try { pending.stop(); } catch { /* ya detenido */ }
      }, 60);
      // Con VP8 + bloques de 250 ms el cierre debe llegar de inmediato; esto
      // evita que un navegador lento deje la exportación esperando más de 200 ms.
      window.clearTimeout(session.stopTimer);
      session.stopTimer = window.setTimeout(() => {
        if (session.active && !session.finalized) finalizeExport(session);
      }, 190);
    } else {
      window.clearTimeout(session.stopTimer);
      session.stopTimer = window.setTimeout(() => finalizeExport(session), 0);
    }
  }

  function finalizeExport(session) {
    if (!session || session.finalized) return;
    session.finalized = true;
    const mimeType = session.mimeType || 'video/webm';
    const blob = new Blob(session.chunks, { type: mimeType.split(';')[0] });
    const download = session.downloadRequested && !session.error && blob.size > 0;
    const extension = String(mimeType).startsWith('video/mp4') ? 'mp4' : (session.extension || 'webm');
    const name = exportFileName(session, extension);
    cleanupExportState(session);
    if (session.error) {
      showExportNotice('error', t('viewer.export.failed'), t('viewer.export.errorHint'));
    } else if (!download) {
      hideExportHud();
    } else {
      downloadExportBlob(blob, name);
      showExportNotice('notice', t('viewer.export.downloaded'), name);
    }
  }

  function cleanupExportState(session) {
    if (!session) return;
    session.active = false;
    session.finalized = true;
    window.clearTimeout(session.requestDataTimer);
    session.requestDataTimer = 0;
    window.clearTimeout(session.stopTimer);
    session.stopTimer = 0;
    if (session.frame) {
      cancelAnimationFrame(session.frame);
      session.frame = 0;
    }
    const recorder = session.recorder;
    session.recorder = null;
    if (recorder) {
      // Soltamos todos los listeners antes de cualquier parada para que una
      // sesión vieja no pueda finalizar ni descargar durante la siguiente.
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.onstart = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch { /* ya detenido */ }
    }
    try {
      // La pista de audio pertenece al AudioContext y se reutiliza en la
      // siguiente exportación: solo detenemos las pistas de video.
      session.videoStream?.getVideoTracks?.().forEach(track => { track.stop(); });
    } catch { /* sin pistas */ }
    session.stream = null;
    session.videoStream = null;
    session.audioTracks = [];
    session.chunks = [];
    session.canvas = null;
    session.ctx = null;
    if (exportSession === session) exportSession = null;
    setPlaying(false);
    if (speedSelect) speedSelect.value = session.savedSpeed || '1';
    if (seekInput) seekInput.disabled = false;
    if (speedSelect) speedSelect.disabled = false;
    if (playButton) playButton.disabled = false;
    viewer.classList.remove('is-exporting');
    hideExportHud();
    syncExportUi();
    // La rama de exportación y la salida principal son independientes. Aquí
    // solo se reanuda el contexto si el navegador lo suspendió; nunca se
    // desconecta ni se cierra audio.destination.
    resumeAudioContext();
    applyMix();
    updateAudioUi();
  }

  // Se conserva el nombre anterior para no romper llamadas existentes.
  function cleanupExportSession(session) {
    cleanupExportState(session);
  }

  function cancelExport() {
    if (!exportSession) return;
    const session = exportSession;
    session.downloadRequested = false;
    requestExportStop(session, false);
    // Cancelar no necesita el bloque final; la sesión se libera de inmediato.
    cleanupExportState(session);
  }

  function handleExportMenuNavigation(event) {
    if (!exportMenuOpen || !exportMenu) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeExportMenu({ focusToggle: true });
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const items = Array.from(exportMenu.querySelectorAll('button:not(:disabled)'));
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next = 0;
    if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[next]?.focus({ preventScroll: true });
  }

  function setupExportUi() {
    if (exportToggle) {
      exportToggle.addEventListener('click', () => {
        if (exportSession?.active) return;
        toggleExportMenu();
      });
    }
    if (exportMenu) {
      exportMenu.addEventListener('keydown', handleExportMenuNavigation);
    }
    if (exportNow) exportNow.addEventListener('click', () => startExport('now'));
    if (exportFull) exportFull.addEventListener('click', () => startExport('full'));
    if (exportGoalToggle) {
      exportGoalToggle.addEventListener('click', () => {
        if (!exportGoals || exportGoalToggle.disabled) return;
        const nextOpen = exportGoals.hidden;
        renderExportGoals();
        exportGoals.hidden = !nextOpen;
        exportGoalToggle.setAttribute('aria-expanded', String(nextOpen));
        if (nextOpen) {
          exportMenu?.querySelector('.viewer-export-goal')?.focus({ preventScroll: true });
        }
        positionExportMenu();
      });
    }
    if (exportStop) {
      exportStop.addEventListener('click', () => {
        if (exportSession?.active) {
          const session = exportSession;
          if (session.mode === 'now') {
            requestExportStop(session, true);
          } else {
            cancelExport();
          }
          return;
        }
        hideExportNotice();
      });
    }
    document.addEventListener('pointerdown', event => {
      if (!exportMenuOpen) return;
      if (exportMenu?.contains(event.target) || exportToggle?.contains(event.target)) return;
      closeExportMenu();
    });
    window.addEventListener('resize', () => {
      if (exportSession?.active) return;
      if (exportMenuOpen) positionExportMenu();
    });
    window.addEventListener('scroll', () => {
      if (exportMenuOpen) closeExportMenu();
    }, { passive: true });
    window.addEventListener('blur', () => {
      if (exportMenuOpen) closeExportMenu();
    });
  }

  // ------------------------------------------------------------------- API
  window.unlockViewerAudio = unlockViewerAudio;
  window.seekViewerToTick = seekViewerToTick;

  window.loadViewer = (nextViewer, nextReport = null) => {
    // Cada repetición abre el panel de moderación plegado; el usuario decide
    // cuándo desplegarlo.
    pubPanelCollapsed = true;
    syncPubPanelCollapse();
    if (exportSession?.active) cancelExport();
    hideExportNotice();
    closeExportMenu();
    window.clearTimeout(exportNoticeTimer);
    exportNotice = null;
    hideGoal();
    stopAllViewerAudio();
    scrubbing = false;
    clearCoachStrokes();
    if (!nextViewer?.frames?.length) {
      setCoachEnabled(false);
      setPlaying(false);
      data = null;
      report = null;
      leagueAlertSignature = '';
      leagueAlertKey = '';
      leagueAlertDismissedKey = '';
      hideLeagueAlert();
      hideGamePauseAlert();
      timeline = [];
      goalPairs = [];
      if (goalTrack) goalTrack.replaceChildren();
      chatMessages = [];
      pubEvents = [];
      pubSelectedPlayer = '';
      pubEvidenceText = '';
      renderPubPanel();
      lastChatSignature = '';
      pos = 0;
      playing = false;
      paused = true;
      viewer.classList.toggle('is-paused', paused);
      setChatOverlayVisible(false);
      updatePauseOverlay();
      applyMix();
      updateAudioUi();
      syncExportUi();
      viewer.classList.add('hidden');
      return;
    }

    data = nextViewer;
    report = nextReport || null;
    leagueAlertSignature = '';
    leagueAlertKey = '';
    leagueAlertDismissedKey = '';
    hideLeagueAlert();
    hideGamePauseAlert();
    viewer.classList.remove('hidden');
    const firstStadium = data.stadiums?.[data.frames[0]?.s];
    if (firstStadium) ensureScene(firstStadium);
    pos = 0;
    playing = false;
    paused = true;
    viewer.classList.toggle('is-paused', paused);
    camReady = false;
    camTickPrev = null;
    camZoomCurrent = 1;
    lastChatSignature = '';
    lastHudSignature = '';
    chatRenderVersion += 1;
    chatMessages = (data.chat || []).map(normalizeChatMessage).filter(Boolean);
    if (chatBox) chatBox.replaceChildren();
    if (seekInput) {
      seekInput.max = String(data.frames.length - 1);
      seekInput.value = '0';
    }
    if (timeLabel) timeLabel.textContent = '0:00';
    syncTimelineDuration();
    updateTimelineProgress(0);
    document.querySelectorAll('.hud-red, .hud-blue').forEach(node => node.classList.remove('goal-team'));
    syncHudIdentity();
    syncModeUi();
    if (isPubMode() && coachEnabled) setCoachEnabled(false);
    buildTimeline();
    renderPubPanel();
    setChatOverlayVisible(isPubMode());
    if (exportGoalToggle) exportGoalToggle.disabled = !goalPairs.length;
    syncExportUi();
    resetPlaybackCursor(0);
    if (backgroundKey && background) {
      // Forzar la medida correcta cuando el visor acaba de salir de hidden.
      backgroundKey = '';
    }
    draw();
    window.requestAnimationFrame(() => {
      draw();
      setPlaying(true);
    });
    updateAudioUi();
  };

  setupExportUi();
  syncModeUi();
  syncCoachUi();
  syncHudIdentity();
  updatePlayButton();
  updateAudioUi();
  syncExportUi();
  requestAnimationFrame(loop);
})();
