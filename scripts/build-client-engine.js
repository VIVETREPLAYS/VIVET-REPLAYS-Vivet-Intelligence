// Genera el Web Worker que analiza .hbr2 en el navegador. El bundle se sirve
// como archivo estático desde public/; en producción no hace falta compilarlo.
import { build } from 'esbuild';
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

console.log(`Worker para navegador generado en ${path.relative(root, outfile)}.`);
