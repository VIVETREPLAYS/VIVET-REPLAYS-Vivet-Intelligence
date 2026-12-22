import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'vendor', 'haxball-replay-analyzer');
const repo = 'https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io.git';

if (existsSync(path.join(vendor, 'packages', 'replay-core', 'src', 'index.js'))) {
  console.log('Replay Engine ya está instalado.');
  process.exit(0);
}
mkdirSync(path.dirname(vendor), { recursive: true });
if (existsSync(vendor)) rmSync(vendor, { recursive: true, force: true });
console.log('Descargando el motor open-source de HaxBall Replay Analyzer...');
execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', repo, vendor], { stdio: 'inherit' });
execFileSync('git', ['-C', vendor, 'sparse-checkout', 'set', 'packages/replay-core'], { stdio: 'inherit' });
if (!existsSync(path.join(vendor, 'packages', 'replay-core', 'src', 'index.js'))) {
  throw new Error('No se encontró packages/replay-core/src/index.js en el repositorio descargado.');
}
console.log('Motor instalado. Licencia MIT conservada en vendor/haxball-replay-analyzer/LICENSE.MD.');
