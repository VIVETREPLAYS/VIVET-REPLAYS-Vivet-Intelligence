// Genera el Web Worker que analiza .hbr2 en el navegador. El bundle se sirve
// como archivo estático desde public/; en producción no hace falta compilarlo.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outfile = path.join(root, 'public', 'engine', 'hbr2-worker.js');

await build({
  entryPoints: [path.join(root, 'client', 'hbr2-worker.js')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  legalComments: 'eof',
  banner: {
    js: '/* VIVET Replays · Worker de análisis HBR2 generado desde client/hbr2-worker.js. No editar a mano. */'
  }
});

// El navegador analiza con la RAM del dispositivo. Los límites de heap del
// proceso hijo del servidor (410 MB en la versión actual, 320 MB en versiones
// anteriores) no deben llegar nunca al bundle del worker.
const bundle = await readFile(outfile, 'utf8');
const forbidden = [
  ['ANALYSIS_WORKER_HEAP_MB', /ANALYSIS_WORKER_HEAP_MB/],
  ['--max-old-space-size', /max-old-space-size/],
  ['mensaje de límite de heap del servidor', /necesita más de (?:410|320) MB/]
];
for (const [label, pattern] of forbidden) {
  if (pattern.test(bundle)) {
    throw new Error(`El worker del navegador incluye un límite exclusivo del servidor (${label}).`);
  }
}

console.log(`Worker para navegador generado en ${path.relative(root, outfile)}.`);
