(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const viewer = $('viewer');
  const canvas = $('pitchCanvas');
  if (!viewer || !canvas) return;

  const ctx = canvas.getContext('2d');
  const stage = $('viewerStage');
  const chatBox = $('viewerChat');
  const playButton = $('viewerPlay');
  const seekInput = $('viewerSeek');
  const goalTrack = $('viewerGoalTrack');
  const timeLabel = $('viewerTime');
  const speedSelect = $('viewerSpeed');
  const muteButton = $('viewerMute');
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
  const gamePauseOverlay = $('viewerGamePauseOverlay');
  const goalBanner = $('viewerGoal');
  const leagueAlert = $('viewerLeagueAlert');
  const leagueAlertIcon = $('viewerLeagueIcon');
  const leagueAlertTitle = $('viewerLeagueTitle');
  const leagueAlertText = $('viewerLeagueText');
  const leagueAlertReset = $('viewerLeagueReset');
  const leagueAlertKeep = $('viewerLeagueKeep');
  const leagueAlertDismiss = $('viewerLeagueDismiss');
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
  const CAM_ZOOMS = [1, 1.45, 1.9];
  let camPreference = readNumberPref('vivet:viewer-cam', 1, 1, CAM_ZOOMS.length);
  let camLevel = camPreference;
  let camX = 0;
  let camY = 0;
  let camReady = false;
  const chatFilterButtons = Array.from(document.querySelectorAll('[data-chat-filter]'));
  const TAU = Math.PI * 2;
  // El salto del marcador retrocede dos segundos solo al hacer seek; nunca
  // modifica el tick ni la hora original del gol.
  const GOAL_SEEK_BACK_TICKS = 2 * 60;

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
  let soundCursor = 0;
  let lastChatSignature = '';
  let lastHudSignature = '';
  let chatRenderVersion = 0;
  let chatMessages = [];
  let chatFilter = 'all';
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
  let exportMenuOpen = false;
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

  // Nivel de cámara (1 = vista completa, 3 = cerca siguiendo el balón).
  function camZoom() { return CAM_ZOOMS[camLevel - 1] || 1; }

  function syncCamUi() {
    for (const button of camButtons) {
      const level = Number(button.dataset.viewCam);
      const active = level === camLevel;
      button.disabled = false;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function setCamLevel(level, { persist = true, redraw = true } = {}) {
    const next = Math.max(1, Math.min(CAM_ZOOMS.length, Math.round(Number(level) || 1)));
    if (next === camLevel) { syncCamUi(); return; }
    camLevel = next;
    camPreference = next;
    camReady = false;
    if (persist) writeNumberPref('vivet:viewer-cam', next);
    syncCamUi();
    if (redraw && data) draw();
  }

  // Sigue al balón con suavizado; en cambios bruscos (saltos, pausas) ajusta
  // directo para no arrastrar la cámara por medio campo.
  function updateCamera(ballX, ballY) {
    const zoom = camZoom();
    if (!(zoom > 1) || !Number.isFinite(ballX) || !Number.isFinite(ballY) || !scene) {
      camReady = false;
      return { zoom: 1, cx: 0, cy: 0 };
    }
    const tx = ballX;
    const ty = ballY;
    if (!camReady || Math.hypot(tx - camX, ty - camY) > scene.sceneW * 0.5) {
      camX = tx;
      camY = ty;
      camReady = true;
    } else {
      camX += (tx - camX) * 0.22;
      camY += (ty - camY) * 0.22;
    }
    return { zoom, cx: camX, cy: camY };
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
      muteButton.textContent = muted ? t('viewer.unmute') : t('viewer.mute');
      muteButton.setAttribute('aria-pressed', String(muted));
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
    renderGoalMarkers();
  }

  function goalSide(team) {
    const value = String(team || '').trim().toLowerCase();
    return value === 'blue' || value === 'azul' || value === '2' ? 'blue' : 'red';
  }

  // Marcas rojas y azules en la línea de tiempo: cada gol queda resaltado en
  // su color y se puede pulsar para saltar directamente a ese momento.
  function renderGoalMarkers() {
    if (!goalTrack) return;
    goalTrack.replaceChildren();
    if (!goalPairs.length || !data?.frames?.length) return;
    const firstTick = Number(data.frames[0]?.tick) || 0;
    const lastTick = Number(data.frames[data.frames.length - 1]?.tick) || 0;
    const span = Math.max(1, lastTick - firstTick);
    for (const pair of goalPairs) {
      const tick = Number(pair.tick);
      if (!Number.isFinite(tick)) continue;
      const side = goalSide(pair.event?.team || pair.team);
      const score = pair.event?.score;
      const label = `${I18N.teamName(side, report)}${score ? ` ${Number(score.red) || 0}-${Number(score.blue) || 0}` : ''}`;
      const clock = goalClockLabel(pair);
      const percent = Math.max(0, Math.min(100, ((tick - firstTick) / span) * 100));
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = `viewer-goal-mark ${side}`;
      marker.style.left = `${percent}%`;
      marker.tabIndex = -1;
      marker.title = `${t('viewer.goal')} · ${clock} · ${label} · ${t('viewer.goalJump')}`;
      marker.setAttribute('aria-label', `${t('viewer.goal')} · ${clock} · ${label} · ${t('viewer.goalJump')}`);
      marker.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (!data?.frames?.length) return;
        // El marcador conserva la hora exacta del gol; el retroceso de dos
        // segundos se calcula únicamente como destino del seek.
        hideGoal();
        seekViewerToTick(Math.max(0, tick - GOAL_SEEK_BACK_TICKS));
        if (playing && pos >= data.frames.length - 1) setPlaying(false);
        lastFrameTime = performance.now();
      });
      goalTrack.appendChild(marker);
    }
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
    for (const pair of goalPairs) {
      if (pair.tick > tick) break;
      if (pair.event?.score) {
        score.red = Math.max(0, Number(pair.event.score.red) || 0);
        score.blue = Math.max(0, Number(pair.event.score.blue) || 0);
      } else if ((pair.event?.team || pair.team) === 'Blue') {
        score.blue += 1;
      } else {
        score.red += 1;
      }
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
    if (viewMode === 'original') return { fieldW: visibleW, fieldH: visibleH };
    return {
      fieldW: Math.max(visibleW, Number(stadium?.width || 0)),
      fieldH: Math.max(visibleH, Number(stadium?.height || 0))
    };
  }

  function buildScene(stadium) {
    const { fieldW, fieldH } = fieldBounds(stadium);
    const { pitchW, pitchH } = pitchDimensions(stadium, fieldW, fieldH);
    const marginX = Math.max(82, fieldW * 0.19);
    const marginY = Math.max(72, fieldH * 0.38);
    const goalHalf = Math.max(22, fieldH * 0.34);
    const goalDepth = Math.max(28, fieldW * 0.073);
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
    if (scene && sceneKey === key) return;
    scene = buildScene(stadium);
    sceneKey = key;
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

  function drawAdBoards(g, sceneData, y, height) {
    const boardW = sceneData.fieldW || sceneData.pitchW;
    roundRectPath(g, -boardW, y, boardW * 2, height, 4);
    g.fillStyle = 'rgba(4, 12, 22, .9)';
    g.fill();
    g.strokeStyle = 'rgba(232, 191, 106, .45)';
    g.lineWidth = 1.2;
    g.stroke();
    const blocks = 14;
    const blockWidth = (boardW * 2) / blocks;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 11px Orbitron, Arial, sans-serif';
    for (let i = 0; i < blocks; i += 1) {
      const x = -boardW + i * blockWidth;
      if (i % 2 === 0) {
        g.fillStyle = i % 4 === 0 ? 'rgba(57, 185, 237, .13)' : 'rgba(232, 191, 106, .12)';
        g.fillRect(x + 1, y + 2, blockWidth - 2, height - 4);
      }
      g.fillStyle = i % 4 === 0 ? 'rgba(111, 199, 232, .72)' : 'rgba(232, 191, 106, .72)';
      g.fillText(i % 3 === 0 ? 'VIVET' : (i % 3 === 1 ? 'REPLAY' : 'HAXBALL'), x + blockWidth / 2, y + height / 2 + 0.5);
    }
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
    const { sceneW, sceneH, stadium } = scene;
    const bg = stadiumBackground(stadium);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pxW, pxH);
    g.setTransform(pxW / sceneW, 0, 0, pxH / sceneH, 0, 0);
    g.translate(sceneW / 2, sceneH / 2);

    const left = -sceneW / 2;
    const top = -sceneH / 2;
    const width = bg.width;
    const height = bg.height;

    if (bg.type === 'grass') {
      // El color del mapa llena todo el lienzo; el rectángulo del campo se
      // rellena con la textura real del césped (2 unidades de mapa por texel).
      g.fillStyle = bg.color;
      g.fillRect(left, top, sceneW, sceneH);

      roundRectPath(g, -width, -height, width * 2, height * 2, bg.cornerRadius);
      const grass = haxPattern(g, 'grass');
      if (grass) {
        g.save();
        g.fillStyle = grass;
        g.scale(2, 2);
        g.fill();
        g.restore();
      } else {
        g.fillStyle = 'rgba(78, 122, 72, .95)';
        g.fill();
      }

      // HaxBall dibuja en un mismo trazo el borde del campo y la línea central.
      g.save();
      g.strokeStyle = '#C7E6BD';
      g.lineWidth = 3;
      g.moveTo(0, -height);
      g.lineTo(0, height);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, bg.kickOffRadius, 0, TAU);
      g.stroke();
      g.restore();
    } else if (bg.type === 'hockey') {
      // Pista de hielo: textura del rink alrededor y textura de la pista dentro.
      const ice = haxPattern(g, 'concrete2');
      const concrete = haxPattern(g, 'concrete');
      g.fillStyle = '#7d8186';
      g.fillRect(left, top, sceneW, sceneH);
      if (ice) {
        g.save();
        g.beginPath();
        g.rect(left, top, sceneW, sceneH);
        g.scale(2, 2);
        g.fillStyle = ice;
        g.fill();
        g.restore();
      }

      roundRectPath(g, -width, -height, width * 2, height * 2, bg.cornerRadius);
      if (concrete) {
        g.save();
        g.scale(2, 2);
        g.fillStyle = concrete;
        g.fill();
        g.restore();
      } else {
        g.fillStyle = '#d9dde2';
        g.fill();
      }

      g.save();
      g.strokeStyle = '#E9CC6E';
      g.lineWidth = 3;
      g.stroke();
      g.beginPath();
      g.moveTo(0, -height);
      g.setLineDash([15, 15]);
      g.lineTo(0, height);
      g.stroke();
      g.setLineDash([]);

      const goalLine = bg.goalLine;
      let delta = width - goalLine;
      if (goalLine < bg.cornerRadius) delta = 0;
      const drawKickOff = (color, x, ccw) => {
        g.beginPath();
        g.strokeStyle = color;
        g.arc(0, 0, bg.kickOffRadius, -Math.PI / 2, Math.PI / 2, ccw);
        if (x !== 0) {
          g.moveTo(x, -height);
          g.lineTo(x, height);
        }
        g.stroke();
      };
      drawKickOff('#85ACF3', delta, false);
      drawKickOff('#E18977', -delta, true);
      g.restore();
    } else {
      g.fillStyle = bg.color;
      g.fillRect(left, top, sceneW, sceneH);
    }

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

    // Gradas iluminadas alrededor del campo.
    const standGradient = g.createLinearGradient(0, -fieldH - marginY, 0, fieldH + marginY);
    standGradient.addColorStop(0, '#0b2033');
    standGradient.addColorStop(0.5, '#07121f');
    standGradient.addColorStop(1, '#0b1c2d');
    roundRectPath(g, -fieldW - marginX, -fieldH - marginY, sceneW, sceneH, 30);
    g.fillStyle = standGradient;
    g.fill();
    g.strokeStyle = 'rgba(126, 177, 213, .22)';
    g.lineWidth = 2.4;
    g.stroke();

    // Luces de grada.
    for (let i = 0; i < 160; i += 1) {
      const top = i % 2 === 0;
      const x = -fieldW - marginX * 0.78 + randomAt(i + 5) * (fieldW * 2 + marginX * 1.56);
      const band = marginY - 45;
      const y = top
        ? -fieldH - 39 - randomAt(i + 91) * band
        : fieldH + 39 + randomAt(i + 177) * band;
      const colors = ['#e8bf6a', '#6dbbdc', '#f4f7fb', '#ff8a6d'];
      g.globalAlpha = 0.16 + randomAt(i + 41) * 0.38;
      g.fillStyle = colors[i % colors.length];
      g.beginPath();
      g.arc(x, y, 1.2 + randomAt(i + 63) * 1.6, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;

    // Focos superiores.
    g.save();
    g.shadowColor = 'rgba(255, 230, 163, .8)';
    g.shadowBlur = 18;
    g.fillStyle = 'rgba(255, 240, 199, .9)';
    for (let i = 0; i < 12; i += 1) {
      const x = -fieldW + (i / 11) * fieldW * 2;
      g.beginPath();
      g.arc(x, -fieldH - marginY + 26, 2.8, 0, TAU);
      g.fill();
    }
    g.restore();

    // Valla publicitaria inferior; la superior queda limpia para el marcador.
    drawAdBoards(g, scene, fieldH + 9, 25);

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
    // de colisión, con un halo tenue para que no se pierda sobre las gradas.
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

  function drawPlayerShadow(x, y, radius) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, .38)';
    ctx.beginPath();
    ctx.ellipse(x, y + radius * 0.72, radius * 0.95, radius * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer(x, y, radius, team) {
    const red = team === 1;
    const light = red ? '#ff9b7e' : '#8ac1ff';
    const mid = red ? '#e34d49' : '#3475ea';
    const dark = red ? '#8e1d25' : '#163c9e';
    ctx.save();
    const gradient = ctx.createRadialGradient(x - radius * 0.38, y - radius * 0.46, radius * 0.12, x, y, radius * 1.08);
    gradient.addColorStop(0, light);
    gradient.addColorStop(0.42, mid);
    gradient.addColorStop(1, dark);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, radius * 0.115);
    ctx.strokeStyle = 'rgba(255, 255, 255, .82)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - radius * 0.16, y - radius * 0.18, radius * 0.58, Math.PI * 1.04, Math.PI * 1.72);
    ctx.strokeStyle = 'rgba(255, 255, 255, .26)';
    ctx.lineWidth = Math.max(1, radius * 0.12);
    ctx.stroke();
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
  function drawClassicPlayer(x, y, radius, team) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = team === 1 ? '#e56e56' : '#5689e5';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.restore();
  }

  function drawClassicPlayerLabel(x, y, name, team, fontSize) {
    const label = safeText(name).slice(0, 16);
    if (!label) return;
    ctx.save();
    ctx.font = `700 ${fontSize}px "DM Sans", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, fontSize * 0.26);
    ctx.strokeStyle = '#000000';
    ctx.lineJoin = 'round';
    ctx.strokeText(label, x, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x, y);
    ctx.restore();
  }

  function drawClassicBall(x, y, radius) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.restore();
  }

  function drawBall(x, y, radius, previousX, previousY) {
    const visualRadius = radius * 1.34;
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
    ctx.lineWidth = Math.max(1.2, visualRadius * 0.16);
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
      card.className = `viewer-chat-card team-${teamKey || 'neutral'}`;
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
      const time = document.createElement('time');
      time.className = 'viewer-chat-time';
      time.textContent = formatTime(message.tick / 60);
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
    time.textContent = formatTime(message.tick / 60);
    row.append(marker, text, time);
    return row;
  }

  function updateChat(tick) {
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
      last?.message || ''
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
    viewer.classList.toggle('is-coach', coachEnabled);
    if (coachToggle) {
      coachToggle.classList.toggle('active', coachEnabled);
      coachToggle.setAttribute('aria-pressed', String(coachEnabled));
    }
    if (coachToolbar) coachToolbar.hidden = !coachEnabled;
    if (coachCanvas) {
      coachCanvas.hidden = !coachEnabled;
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

  function leagueAlertAtTick(tick) {
    if (!report?.league?.enabled || report.leagueReset) return null;
    const allEvents = Array.isArray(report.league.events) ? report.league.events : [];
    // Los eventos de partidos anteriores de la repetición se listan en el panel,
    // pero el visor solo avisa de los del partido analizado (o del que lo abre).
    const events = allEvents.filter(event => event.selected !== false || event.startsMatch);
    if (!events.length) return null;
    const swap = [...events].reverse().find(event => event.type === 'swap' && event.tick <= tick);
    if (swap) {
      const recent = tick - swap.tick <= 900;
      const resetMatchesSwap = report.league.reset?.type !== 'rr'
        && report.league.reset?.tick === swap.tick;
      if (recent || resetMatchesSwap) {
        const key = `${swap.type}:${swap.tick}:${swap.time || ''}`;
        if (leagueAlertDismissedKey !== key) {
          return {
            kind: 'swap',
            event: swap,
            key,
            canReset: Boolean(report.league.reset?.report) && resetMatchesSwap
          };
        }
      }
    }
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

  function syncHud(tick, frame) {
    syncLeagueAlert(tick);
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
    const t = nextFrame === frame ? 0 : Math.max(0, Math.min(1, pos - i));
    const stadium = data.stadiums?.[frame.s];
    if (!stadium) return;

    ensureScene(stadium);
    if (!resizeCanvas()) return;
    if (backgroundKey !== backgroundSignature()) rebuildBackground();
    if (!background) return;
    const original = viewMode === 'original';

    const { fieldW, fieldH, sceneW, marginY } = scene;

    // Cámara: centrada en el balón en el instante actual.
    const ball = frame.d?.[0];
    const nextBall = nextFrame.d?.[0];
    const camTargetX = interpolatePosition(Number(ball?.[0]), Number(nextBall?.[0]), t, 70);
    const camTargetY = interpolatePosition(Number(ball?.[1]), Number(nextBall?.[1]), t, 70);
    const camera = updateCamera(camTargetX, camTargetY);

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
        const x = interpolatePosition(Number(disc[0]), Number(nextDisc?.[0]), t, 70);
        const y = interpolatePosition(Number(disc[1]), Number(nextDisc?.[1]), t, 70);
        const radius = Number(disc[2]) || 5;
        if (!original && Math.abs(x) >= fieldW - 1) continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, original ? radius : radius * 1.12, 0, TAU);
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
    for (const [id, x, y, team, radius] of frame.p || []) {
      const next = nextPlayers.get(id);
      const px = interpolatePosition(Number(x), Number(next?.[1]), t, 100);
      const py = interpolatePosition(Number(y), Number(next?.[2]), t, 100);
      players.push({
        id,
        x: px,
        y: py,
        team,
        radius: Math.max(4, Number(radius) || 15),
        name: data.names?.[id] || ''
      });
    }
    // La zona de juego real admite algo de margen exterior. Para que ningún
    // disco se vea fuera del perímetro avanzado, contenemos su dibujo (no el
    // dato del replay) respetando el radio visual del jugador.
    if (!original) {
      for (const player of players) {
        const drawnRadius = player.radius * 1.1;
        const strokeRadius = Math.max(1.2, drawnRadius * 0.115) / 2;
        const limitX = Math.max(0, fieldW - drawnRadius - strokeRadius);
        const limitY = Math.max(0, fieldH - drawnRadius - strokeRadius);
        player.x = Math.max(-limitX, Math.min(limitX, player.x));
        player.y = Math.max(-limitY, Math.min(limitY, player.y));
      }
    }
    players.sort((a, b) => a.y - b.y);

    if (!original) {
      for (const player of players) drawPlayerShadow(player.x, player.y, player.radius * 1.1);
      for (const player of players) drawPlayer(player.x, player.y, player.radius * 1.1, player.team);
    } else {
      for (const player of players) drawClassicPlayer(player.x, player.y, player.radius, player.team);
    }

    let ballX = 0;
    let ballY = 0;
    if (ball) {
      const currentBall = frame.d?.[0];
      const currentNextBall = nextFrame.d?.[0];
      ballX = interpolatePosition(Number(ball[0]), Number(nextBall?.[0]), t, 90);
      ballY = interpolatePosition(Number(ball[1]), Number(nextBall?.[1]), t, 90);
      const previousX = currentBall
        ? interpolatePosition(Number(currentBall[0]), Number(currentNextBall?.[0]), t, 90)
        : NaN;
      const previousY = currentBall
        ? interpolatePosition(Number(currentBall[1]), Number(currentNextBall?.[1]), t, 90)
        : NaN;
      if (original) drawClassicBall(ballX, ballY, Math.max(4.5, Number(ball[2]) || 5.8));
      else drawBall(ballX, ballY, Number(ball[2]) || 5.8, previousX, previousY);
    }

    // El texto se dibuja en unidades de escena. Se divide por el zoom para que
    // conserve el mismo tamaño en pantalla al usar cámara 2/3 (y sea más pequeño
    // que antes, donde el zoom agrandaba además los nombres).
    const labelFont = Math.min(30, Math.max(10, 9 * (sceneW / Math.max(1, metrics.cssW)))) / camera.zoom;
    for (const player of players) {
      if (Math.abs(player.x) <= fieldW && Math.abs(player.y) <= fieldH + 20) {
        if (original) {
          drawClassicPlayerLabel(
            player.x,
            player.y + player.radius + labelFont * 1.35,
            player.name,
            player.team,
            labelFont * 0.92
          );
        } else {
          let labelY = player.y + player.radius * 1.1 + labelFont * 1.3;
          const labelHeight = labelFont * 1.55;
          if (labelY + labelHeight / 2 > fieldH - 2) {
            labelY = player.y - player.radius * 1.1 - labelHeight / 2 - labelFont * 0.2;
          }
          drawPlayerLabel(player.x, labelY, player.name, player.team, labelFont, { w: fieldW, h: fieldH });
        }
      }
    }

    const tick = frameTick(i);
    syncHud(tick, frame);
    updateGamePauseOverlay(tick);
    updateChat(tick);
    if (seekInput) seekInput.value = String(i);
    void marginY;
  }

  // -------------------------------------------------------------- PLAYBACK
  function updatePlayButton() {
    if (!playButton) return;
    const atEnd = data?.frames?.length && pos >= data.frames.length - 1;
    playButton.textContent = playing ? t('viewer.pause') : (atEnd ? t('viewer.replay') : t('viewer.play'));
    playButton.setAttribute('aria-label', playing ? t('viewer.pauseAria') : t('viewer.playAria'));
  }

  // ------------------------------------------------------ PAUSA DEL JUEGO
  // El estado de pausa de la sala no viaja en los fotogramas HBR2 del visor:
  // durante una pausa el balón y los jugadores quedan inmóviles mientras el
  // reloj de la repetición sigue avanzando. Detectamos esos tramos y dejamos
  // fuera el saque inicial y el descanso posterior a un gol, donde el balón
  // también permanece inmóvil en el centro del campo.
  const GAME_PAUSE_MIN_TICKS = 90;
  const GAME_PAUSE_MERGE_TICKS = 12;
  let gamePauseRanges = [];
  let gamePauseOverlayVisible = false;

  function gameStillSignature(frame) {
    const ball = Array.isArray(frame?.d) ? frame.d[0] : null;
    const ballSignature = Array.isArray(ball)
      ? `${Number(ball[0]) || 0},${Number(ball[1]) || 0}`
      : 'none';
    const players = Array.isArray(frame?.p)
      ? frame.p
          .map(player => `${Number(player?.[0]) || 0}:${Number(player?.[1]) || 0}:${Number(player?.[2]) || 0}`)
          .sort()
          .join('|')
      : '';
    return `${ballSignature}#${players}`;
  }

  function buildGamePauseRanges() {
    gamePauseRanges = [];
    const frames = data?.frames;
    if (!Array.isArray(frames) || frames.length < 2) return;
    const every = Math.max(1, Number(data.every) || 1);
    const tickAt = index => Number(frames[index]?.tick ?? index * every);
    const runs = [];
    let startIndex = 0;
    let previousSignature = gameStillSignature(frames[0]);
    for (let index = 1; index < frames.length; index += 1) {
      const signature = gameStillSignature(frames[index]);
      if (signature === previousSignature) continue;
      if (index - startIndex > 1) runs.push([startIndex, index - 1]);
      startIndex = index;
      previousSignature = signature;
    }
    if (frames.length - startIndex > 1) runs.push([startIndex, frames.length - 1]);

    // Unirse solo a saltos mínimos: un jugador que entra o cambia de equipo
    // puede partir un mismo tramo congelado en dos rachas consecutivas.
    const merged = [];
    for (const [fromIndex, toIndex] of runs) {
      const startTick = tickAt(fromIndex);
      const endTick = tickAt(toIndex);
      const ball = Array.isArray(frames[fromIndex]?.d) ? frames[fromIndex].d[0] : null;
      const centered = Array.isArray(ball)
        && Math.abs(Number(ball[0]) || 0) < 0.01
        && Math.abs(Number(ball[1]) || 0) < 0.01;
      const previousRange = merged[merged.length - 1];
      if (previousRange
          && previousRange.centered === centered
          && startTick - previousRange.endTick <= GAME_PAUSE_MERGE_TICKS) {
        previousRange.endTick = endTick;
      } else {
        merged.push({ startTick, endTick, centered });
      }
    }

    gamePauseRanges = merged
      .filter(range => !range.centered && range.endTick - range.startTick >= GAME_PAUSE_MIN_TICKS)
      .map(({ startTick, endTick }) => ({ startTick, endTick }));
  }

  function updateGamePauseOverlay(tick = frameTick(Math.floor(pos))) {
    if (!gamePauseOverlay) return;
    const visible = Boolean(data?.frames?.length)
      && !paused
      && !exportSession?.active
      && gamePauseRanges.some(range => tick >= range.startTick && tick <= range.endTick);
    if (visible === gamePauseOverlayVisible) return;
    gamePauseOverlayVisible = visible;
    gamePauseOverlay.classList.toggle('is-visible', visible);
    gamePauseOverlay.setAttribute('aria-hidden', String(!visible));
  }

  function updatePauseOverlay() {
    if (pauseOverlay) {
      const visible = Boolean(data?.frames?.length) && paused && !exportSession?.active;
      pauseOverlay.classList.toggle('is-visible', visible);
      pauseOverlay.setAttribute('aria-hidden', String(!visible));
    }
    updateGamePauseOverlay();
  }

  function setPlaying(value) {
    playing = Boolean(value) && Boolean(data);
    paused = !playing;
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

  document.addEventListener('vivet:language', () => {
    syncModeUi();
    syncHudIdentity();
    updateAudioUi();
    updatePlayButton();
    renderGoalMarkers();
    syncExportUi();
    if (exportMenuOpen) positionExportMenu();
    lastChatSignature = '';
    updateChat(frameTick(Math.floor(pos)));
    leagueAlertSignature = '';
    syncLeagueAlert(frameTick(Math.floor(pos)));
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
    const left = Math.max(margin, Math.min(button.right - width, window.innerWidth - width - margin));
    let top = button.bottom + gap;
    if (top + height > window.innerHeight - margin) {
      top = button.top - height - gap;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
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
        team,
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
      timeline = [];
      goalPairs = [];
      gamePauseRanges = [];
      if (goalTrack) goalTrack.replaceChildren();
      chatMessages = [];
      lastChatSignature = '';
      pos = 0;
      playing = false;
      paused = true;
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
    viewer.classList.remove('hidden');
    const firstStadium = data.stadiums?.[data.frames[0]?.s];
    if (firstStadium) ensureScene(firstStadium);
    pos = 0;
    playing = false;
    paused = true;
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
    document.querySelectorAll('.hud-red, .hud-blue').forEach(node => node.classList.remove('goal-team'));
    syncHudIdentity();
    syncModeUi();
    buildTimeline();
    buildGamePauseRanges();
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
