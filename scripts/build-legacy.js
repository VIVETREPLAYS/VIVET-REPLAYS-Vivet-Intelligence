// Compila el lector nativo de replays .hbr. Es un paso opcional: si no hay
// compilador, la web sigue funcionando con .hbr2 y muestra un error claro al
// intentar abrir un .hbr.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const legacySourceDir = path.join(root, 'server', 'legacy', 'hbr');
export const legacyBinaryPath = path.join(root, 'server', 'legacy', 'bin', process.platform === 'win32' ? 'hbr-export.exe' : 'hbr-export');

export function buildLegacy() {
  const sources = [
    'hbr_export.c', 'parse.c', 'physics.c', 'game.c', 'stream_reader.c'
  ].map(file => path.join(legacySourceDir, file));
  for (const source of sources) {
    if (!existsSync(source)) throw new Error(`Falta el archivo fuente del lector .hbr: ${path.relative(root, source)}`);
  }
  if (!existsSync(path.join(legacySourceDir, 'default_stadiums.h'))) {
    throw new Error('Falta server/legacy/hbr/default_stadiums.h. Ejecuta: node scripts/generate-legacy-stadiums.mjs');
  }
  mkdirSync(path.dirname(legacyBinaryPath), { recursive: true });
  const temporary = `${legacyBinaryPath}.${process.pid}.tmp`;
  const compiler = process.env.CC || 'cc';
  try {
    execFileSync(compiler, [
      '-O2', '-std=c11', `-I${legacySourceDir}`,
      ...sources, '-lz', '-lm', '-o', temporary
    ], { stdio: 'inherit' });
    chmodSync(temporary, 0o755);
    renameSync(temporary, legacyBinaryPath);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw new Error(`No se pudo compilar el lector .hbr con "${compiler}". Instala un compilador C y zlib (libc6-dev zlib1g-dev en Debian/Ubuntu) y vuelve a ejecutar "npm run setup:engine". Detalle: ${error.message}`);
  }
  return legacyBinaryPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const binary = buildLegacy();
    console.log(`Lector .hbr compilado en ${path.relative(root, binary)}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
