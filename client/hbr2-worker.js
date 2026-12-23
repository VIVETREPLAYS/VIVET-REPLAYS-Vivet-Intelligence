// Entrada del Web Worker que analiza .hbr2 en el navegador.
// Se compila con `npm run build:client-engine` y el bundle resultante se sirve
// desde public/engine/hbr2-worker.js. No se ejecuta directamente en el cliente.

import { analyzeReplay } from '../vendor/haxball-replay-analyzer/packages/replay-core/src/index.js';
import { analyzeHbr2Replay, codedError } from '../shared/hbr2-analysis.js';
import { readTeamIdentity } from '../shared/team-identity.js';

function serializedError(error) {
  return {
    code: error?.code || 'client_analysis_failed',
    message: error?.message || 'No se pudo analizar la repetición en el navegador.',
    status: Number(error?.status) || 500,
    ...(error?.version !== undefined ? { version: error.version } : {})
  };
}

self.onmessage = async event => {
  const data = event.data || {};
  if (data.type !== 'analyze' || !data.id) return;
  const normalizedMode = typeof data.leagueMode === 'string'
    ? data.leagueMode.trim().toLowerCase()
    : data.leagueMode;
  const leagueMode = normalizedMode === true || normalizedMode === 1
    || normalizedMode === '1' || normalizedMode === 'true'
    || normalizedMode === 'liga' || normalizedMode === 'ligas'
    || normalizedMode === 'league';
  const normalizedPubMode = typeof data.pubMode === 'string'
    ? data.pubMode.trim().toLowerCase()
    : data.pubMode;
  const pubMode = normalizedPubMode === true || normalizedPubMode === 1
    || normalizedPubMode === '1' || normalizedPubMode === 'true'
    || normalizedPubMode === 'pub' || normalizedPubMode === 'public'
    || normalizedPubMode === 'público' || normalizedPubMode === 'publico';
  try {
    if (!(data.buffer instanceof ArrayBuffer)) {
      throw codedError('invalid_header', 'No se pudo leer el archivo seleccionado.', 400);
    }
    const bytes = new Uint8Array(data.buffer);
    const hbr2Header = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'HBR2';
    if (!hbr2Header) {
      throw codedError('invalid_header', 'La cabecera no corresponde a una repetición HBR2 válida.', 400);
    }
    const teamIdentity = readTeamIdentity(data.teamIdentity || {});
    if (teamIdentity.invalidLogo) {
      throw codedError('invalid_team_logo', 'La imagen de equipo no es válida. Usa PNG, JPG o WebP de menos de 160 KB.', 400);
    }
    const payload = await analyzeHbr2Replay({
      bytes,
      analyzeReplay,
      filename: data.filename,
      size: data.size,
      teamIdentity,
      leagueMode,
      pubMode,
      lagTest: data.lagTest,
      onProgress: (fraction, phase) => {
        self.postMessage({ id: data.id, type: 'progress', fraction, phase });
      }
    });
    self.postMessage({ id: data.id, type: 'result', payload });
  } catch (error) {
    // El cliente registra este error; también lo dejamos en la consola del
    // worker para saber si falló el recorrido Normal o el de Liga.
    const modeName = pubMode ? 'Pub' : (leagueMode ? 'Liga' : 'Normal');
    console.error(`[VIVET Replays] Falló el análisis .hbr2 en el worker (${modeName}).`, {
      mode: modeName,
      filename: data.filename || '',
      size: data.size,
      code: error?.code || 'client_analysis_failed'
    }, error);
    self.postMessage({ id: data.id, type: 'error', error: serializedError(error) });
  }
};
