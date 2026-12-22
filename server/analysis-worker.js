import { analyzeReplayUpload } from './analysis.js';

let finished = false;

function serializeError(error) {
  return {
    code: error?.code || 'analysis_failed',
    message: error?.message || 'No se pudo analizar la repetición.',
    status: Number(error?.status) || 422,
    ...(error?.version !== undefined ? { version: error.version } : {})
  };
}

function respond(message) {
  if (finished) return;
  finished = true;
  if (!process.connected) {
    process.exit(0);
    return;
  }
  try {
    process.send(message, error => {
      try { process.disconnect(); } catch {}
      process.exit(error ? 1 : 0);
    });
  } catch {
    try { process.disconnect(); } catch {}
    process.exit(1);
  }
}

process.once('message', async payload => {
  try {
    const result = await analyzeReplayUpload(payload);
    respond({ type: 'result', payload: result });
  } catch (error) {
    respond({ type: 'error', error: serializeError(error) });
  }
});

// Si el proceso padre desaparece, no dejamos un análisis huérfano consumiendo RAM.
process.once('disconnect', () => {
  if (!finished) process.exit(1);
});
