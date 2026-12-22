// Puente con el lector nativo de replays .hbr (HaxBall de Flash).
// El binario lo compila scripts/build-legacy.js durante npm install.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const binaryPath = path.join(__dirname, 'legacy', 'bin', process.platform === 'win32' ? 'hbr-export.exe' : 'hbr-export');
const MAX_LEGACY_FRAMES = 12 * 60 * 60 * 60; // 12 h, igual que el motor .hbr2
const MAX_OUTPUT_BYTES = 160 * 1024 * 1024;
const TIMEOUT_MS = 120000;

export function readLegacyHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  if (String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) !== 'HBRP') return null;
  return {
    version: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, false),
    totalFrames: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, false)
  };
}

export function legacyReaderAvailable() {
  return existsSync(binaryPath);
}

function codedError(code, message, status = 422) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

export async function readLegacyReplay(bytes) {
  if (!legacyReaderAvailable()) {
    throw codedError(
      'legacy_engine_unavailable',
      'El lector de replays .hbr no está compilado en este servidor. Ejecuta "npm run setup:engine" (necesita un compilador C y zlib) para habilitarlo.',
      503
    );
  }
  const header = readLegacyHeader(bytes);
  if (!header) throw codedError('not_a_replay', 'El archivo no es una repetición .hbr válida.', 400);
  if (header.totalFrames > MAX_LEGACY_FRAMES) {
    throw codedError('replay_too_long', 'El replay .hbr supera el límite de duración configurado.', 413);
  }

  const directory = mkdtempSync(path.join(os.tmpdir(), 'vivet-hbr-'));
  const filePath = path.join(directory, 'replay.hbr');
  try {
    writeFileSync(filePath, bytes, { mode: 0o600 });
    const output = await new Promise((resolve, reject) => {
      const child = spawn(binaryPath, [filePath], { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks = [];
      let total = 0;
      let stderr = '';
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        callback(value);
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(reject, codedError('legacy_timeout', 'El análisis del replay .hbr tardó demasiado. Prueba con un archivo más corto.', 504));
      }, TIMEOUT_MS);
      child.stdout.on('data', chunk => {
        total += chunk.length;
        if (total > MAX_OUTPUT_BYTES) {
          child.kill('SIGKILL');
          finish(reject, codedError('legacy_replay_too_large', 'El replay .hbr es demasiado largo para reconstruir el visor en una sola página.', 413));
          return;
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', chunk => {
        if (stderr.length < 8192) stderr += chunk.toString('utf8').slice(0, 8192 - stderr.length);
      });
      child.on('error', error => finish(reject, codedError('legacy_engine_unavailable', `No se pudo iniciar el lector .hbr: ${error.message}`, 503)));
      child.on('close', code => {
        if (settled) return;
        if (code !== 0) {
          const detail = stderr.trim().split('\n').pop() || 'No se pudo leer el replay.';
          finish(reject, codedError('corrupt_replay', `El archivo .hbr está dañado o usa una función no soportada: ${detail}`, 422));
          return;
        }
        finish(resolve, Buffer.concat(chunks).toString('utf8'));
      });
    });
    let parsed;
    try {
      parsed = JSON.parse(output);
    } catch {
      throw codedError('corrupt_replay', 'El lector .hbr devolvió datos incompletos.', 422);
    }
    if (parsed?.format !== 'HBR' || !Array.isArray(parsed.frames)) {
      throw codedError('corrupt_replay', 'El lector .hbr devolvió un formato inesperado.', 422);
    }
    return parsed;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
