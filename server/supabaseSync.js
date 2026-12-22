import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
export const supabase = url && key ? createClient(url, key) : null;

export async function restoreFromSupabase(dataDir) {
  if (!supabase) return;
  console.log('[Supabase] Restaurando cuentas y ajustes...');
  await fs.mkdir(dataDir, { recursive: true });

  const { data: rows } = await supabase.from('vivet_files').select('*');
  for (const row of rows || []) {
    const fullPath = path.join(dataDir, row.file_path);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, row.content, { mode: 0o600 });
  }
  console.log('[Supabase] Cuentas listas.');
}

export async function downloadMatchIfMissing(dataDir, fullPath) {
  if (!supabase) return;
  try {
    await fs.access(fullPath);
  } catch {
    const rel = path.relative(dataDir, fullPath).replace(/\\/g, '/');
    if (rel.startsWith('matches/') && rel.endsWith('.json.gz')) {
      const storagePath = rel.replace(/^matches\//, '');
      const { data: blob } = await supabase.storage.from('replays').download(storagePath);
      if (blob) {
        await fs.mkdir(path.dirname(fullPath), { recursive: true });
        await fs.writeFile(fullPath, Buffer.from(await blob.arrayBuffer()), { mode: 0o600 });
      }
    }
  }
}

export async function syncFileToSupabase(dataDir, targetPath) {
  if (!supabase) return;
  const rel = path.relative(dataDir, targetPath).replace(/\\/g, '/');
  if (rel.startsWith('..') || rel.endsWith('.tmp')) return;

  try {
    // El watcher puede avisar de un directorio (p. ej. "matches"). Leerlo
    // como archivo provoca EISDIR; solo sincronizamos archivos reales.
    const stats = await fs.stat(targetPath);
    if (!stats.isFile()) return;
    if (rel.startsWith('matches/') && rel.endsWith('.json.gz')) {
      const storagePath = rel.replace(/^matches\//, '');
      const buffer = await fs.readFile(targetPath);
      await supabase.storage.from('replays').upload(storagePath, buffer, { upsert: true });
    } else {
      const content = await fs.readFile(targetPath, 'utf8');
      await supabase.from('vivet_files').upsert({ file_path: rel, content, updated_at: new Date().toISOString() });
    }
  } catch (err) {
    console.error('[Supabase] Error al sincronizar:', rel, err.message);
  }
}

export async function deleteFileFromSupabase(dataDir, targetPath) {
  if (!supabase) return;
  const rel = path.relative(dataDir, targetPath).replace(/\\/g, '/');
  try {
    if (rel.startsWith('matches/') && rel.endsWith('.json.gz')) {
      await supabase.storage.from('replays').remove([rel.replace(/^matches\//, '')]);
    } else {
      await supabase.from('vivet_files').delete().eq('file_path', rel);
    }
  } catch (err) {
    console.error('[Supabase] Error al borrar:', rel, err.message);
  }
}
