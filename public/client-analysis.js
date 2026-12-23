// Cliente de análisis local de .hbr2. El trabajo pesado se ejecuta en el Web
// Worker de public/engine/hbr2-worker.js, usando la RAM del navegador.
(function () {
  'use strict';

  const WORKER_URL = '/engine/hbr2-worker.js';
  const WORKER_TIMEOUT_MS = 15 * 60 * 1000;
  // El endpoint recibe hasta 80 MB. El cliente apunta a un poco menos para
  // dejar margen a la codificación UTF-8 y evitar peticiones rechazadas.
  const MAX_SAVE_CHARS = 60 * 1024 * 1024;
  const MAX_COMPACTIONS = 16;
  function browserAnalysisError(message, cause) {
    const error = new Error(message || 'No se pudo iniciar el análisis en el navegador.');
    error.code = 'client_analysis_unavailable';
    if (cause) error.cause = cause;
    return error;
  }

  function supportsLocalAnalysis() {
    return typeof Worker !== 'undefined';
  }

  function normalizeLeagueMode(value) {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : value;
    return normalized === true || normalized === 1 || normalized === '1'
      || normalized === 'true' || normalized === 'liga' || normalized === 'ligas'
      || normalized === 'league';
  }

  function normalizePubMode(value) {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : value;
    return normalized === true || normalized === 1 || normalized === '1'
      || normalized === 'true' || normalized === 'pub' || normalized === 'public'
      || normalized === 'público' || normalized === 'publico';
  }

  function analyzeHbr2({ file, teamIdentity, leagueMode, pubMode, lagTest, onProgress }) {
    const league = normalizeLeagueMode(leagueMode);
    const pub = normalizePubMode(pubMode);
    const modeName = pub ? 'Pub' : (league ? 'Liga' : 'Normal');
    const fileMeta = { filename: file?.name || '', size: Number(file?.size) || 0 };
    const logFailure = (stage, error, extra = {}) => {
      console.error(`[VIVET Replays] Falló el análisis HBR2 local en Modo ${modeName}.`, {
        mode: modeName,
        ...fileMeta,
        stage,
        code: error?.code || 'client_analysis_failed',
        ...extra
      }, error);
    };
    const rejectUnavailable = (message, stage) => {
      const error = browserAnalysisError(message);
      logFailure(stage, error);
      return Promise.reject(error);
    };

    if (!file || typeof file.arrayBuffer !== 'function') {
      return rejectUnavailable('El archivo no se puede leer en el navegador.', 'read-file');
    }
    if (!supportsLocalAnalysis()) {
      return rejectUnavailable('Este navegador no soporta Web Workers.', 'worker-support');
    }

    return new Promise((resolve, reject) => {
      let worker = null;
      let settled = false;
      let timer = null;
      const id = `hbr2-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (worker) {
          worker.onmessage = null;
          worker.onerror = null;
          worker.onmessageerror = null;
          worker.terminate();
          worker = null;
        }
      };

      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        callback(value);
      };

      const fail = (error, stage = 'worker') => {
        // Los .hbr2 nunca se reenvían al servidor: cualquier fallo del worker
        // se registra y se muestra al usuario.
        logFailure(stage, error);
        return finish(reject, error);
      };

      try {
        worker = new Worker(WORKER_URL, { type: 'module', name: 'vivet-hbr2-analysis' });
      } catch (error) {
        fail(error, 'worker-create');
        return;
      }

      worker.onmessage = event => {
        const message = event.data;
        if (!message || message.id !== id) return;
        if (message.type === 'progress') {
          const fraction = Number(message.fraction);
          if (Number.isFinite(fraction) && typeof onProgress === 'function') {
            try { onProgress(Math.max(0, Math.min(1, fraction)), message.phase); } catch {}
          }
          return;
        }
        if (message.type === 'error') {
          const data = message.error || {};
          const error = new Error(data.message || 'No se pudo analizar la repetición en el navegador.');
          error.code = data.code || 'client_analysis_failed';
          error.status = Number(data.status) || 500;
          if (data.version !== undefined) error.version = data.version;
          fail(error, 'analysis');
          return;
        }
        if (message.type === 'result') {
          if (!message.payload || !message.payload.ok || !message.payload.report) {
            fail(new Error('El motor no devolvió un informe válido.'), 'invalid-result');
            return;
          }
          finish(resolve, message.payload);
        }
      };

      worker.onerror = event => {
        const detail = event?.message || 'No se pudo cargar el motor de análisis local.';
        fail(new Error(detail), 'worker-error');
      };
      worker.onmessageerror = () => {
        fail(new Error('No se pudo leer la respuesta del motor local.'), 'worker-message');
      };

      timer = setTimeout(() => {
        fail(new Error('El análisis local tardó demasiado.'), 'timeout');
      }, WORKER_TIMEOUT_MS);

      file.arrayBuffer().then(buffer => {
        if (settled) return;
        worker.postMessage({
          id,
          type: 'analyze',
          buffer,
          filename: file.name,
          size: file.size,
          teamIdentity: {
            redName: teamIdentity?.redName || '',
            blueName: teamIdentity?.blueName || '',
            redLogo: teamIdentity?.redLogo || '',
            blueLogo: teamIdentity?.blueLogo || ''
          },
          leagueMode: league ? '1' : '0',
          pubMode: pub ? '1' : '0',
          lagTest: lagTest || 'yes'
        }, [buffer]);
      }).catch(error => {
        fail(error, 'read-file');
      });
    });
  }

  // Misma compactación que aplica el servidor al guardar si el payload supera
  // su límite histórico, pero el navegador la hace antes de enviarlo para que
  // el endpoint ligero nunca reciba un JSON gigantesco.
  function compactViewer(viewer, factor = 2) {
    if (!viewer || !Array.isArray(viewer.frames) || viewer.frames.length < 3) return viewer;
    const compacted = [];
    for (let index = 0; index < viewer.frames.length; index += factor) compacted.push(viewer.frames[index]);
    if (compacted[compacted.length - 1] !== viewer.frames[viewer.frames.length - 1]) {
      compacted.push(viewer.frames[viewer.frames.length - 1]);
    }
    return {
      ...viewer,
      frames: compacted,
      every: Math.max(1, Math.trunc(Number(viewer.every) || 1)) * factor,
      downsampled: Math.max(0, Math.trunc(Number(viewer.downsampled) || 0)) + 1
    };
  }

  function saveEnvelope(payload, viewer) {
    return {
      report: payload.report,
      viewer,
      file: payload.file,
      engine: payload.engine,
      engineVersion: payload.engineVersion,
      analysis: payload.analysis,
      totalMatches: payload.totalMatches
    };
  }

  function prepareSavePayload(payload) {
    let viewer = payload.viewer;
    let serialized = JSON.stringify(saveEnvelope(payload, viewer));
    let compaction = 0;
    while (serialized.length > MAX_SAVE_CHARS && compaction < MAX_COMPACTIONS) {
      viewer = compactViewer(viewer, 2);
      serialized = JSON.stringify(saveEnvelope(payload, viewer));
      compaction += 1;
    }
    return {
      serialized,
      chars: serialized.length,
      compaction,
      tooLarge: serialized.length > MAX_SAVE_CHARS
    };
  }

  window.VIVET_CLIENT_ANALYSIS = {
    supportsLocalAnalysis,
    analyzeHbr2,
    prepareSavePayload,
    MAX_SAVE_CHARS
  };
})();
