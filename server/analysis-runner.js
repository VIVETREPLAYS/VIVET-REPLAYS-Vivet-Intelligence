import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.join(__dirname, 'analysis-worker.js');
export const ANALYSIS_WORKER_HEAP_MB = 320;
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

function codedError(code, message, status = 500) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function workerFailureError(failure = {}) {
  const error = codedError(
    failure.code || 'analysis_failed',
    failure.message || 'No se pudo analizar la repetición.',
    Number(failure.status) || 422
  );
  if (failure.version !== undefined) error.version = failure.version;
  return error;
}

// El análisis corre en un proceso hijo con su propio heap. Al terminar se
// cierra por completo y su memoria vuelve al sistema operativo antes de que
// el servidor web responda. El padre solo conserva el resultado serializado.
export function runAnalysisInWorker(payload, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = fork(workerPath, [], {
        execArgv: [`--max-old-space-size=${ANALYSIS_WORKER_HEAP_MB}`],
        serialization: 'advanced'
      });
    } catch (error) {
      reject(codedError('analysis_worker_failed', `No se pudo iniciar el proceso de análisis: ${error.message}`, 500));
      return;
    }

    let settled = false;
    let gotMessage = false;
    let workerResult = null;
    let workerFailure = null;

    const killChild = () => {
      if (!child || child.exitCode !== null || child.killed) return;
      try { child.kill('SIGKILL'); } catch {}
    };

    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };

    const fail = (code, message, status) => finish(reject, codedError(code, message, status));

    const timer = setTimeout(() => {
      fail('analysis_timeout', 'El análisis tardó demasiado. Prueba con una repetición más corta.', 504);
      killChild();
    }, timeoutMs);

    child.on('message', message => {
      if (settled || gotMessage || !message) return;
      gotMessage = true;
      if (message.type === 'result') {
        workerResult = message.payload ?? null;
      } else if (message.type === 'error') {
        workerFailure = message.error && typeof message.error === 'object'
          ? message.error
          : { message: String(message.error || '') };
      }
    });

    child.on('error', error => {
      fail('analysis_worker_failed', `No se pudo iniciar el proceso de análisis: ${error.message}`, 500);
      killChild();
    });

    child.on('exit', (code, signal) => {
      if (settled) return;
      if (workerResult) {
        finish(resolve, workerResult);
        return;
      }
      if (workerFailure) {
        finish(reject, workerFailureError(workerFailure));
        return;
      }
      const outOfMemory = code === 134 || signal === 'SIGABRT';
      if (outOfMemory) {
        finish(reject, codedError(
          'analysis_out_of_memory',
          `La repetición necesita más de ${ANALYSIS_WORKER_HEAP_MB} MB para analizarse. Prueba con un archivo más corto.`,
          422
        ));
        return;
      }
      finish(reject, codedError(
        'analysis_worker_failed',
        'El proceso de análisis terminó de forma inesperada. Inténtalo de nuevo o prueba con un archivo más corto.',
        500
      ));
    });

    try {
      child.send(payload, error => {
        if (!error) return;
        fail('analysis_worker_failed', `No se pudo enviar la repetición al proceso de análisis: ${error.message}`, 500);
        killChild();
      });
    } catch (error) {
      fail('analysis_worker_failed', `No se pudo enviar la repetición al proceso de análisis: ${error.message}`, 500);
      killChild();
    }
  });
}
