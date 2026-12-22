import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
export const supabase = url && key ? createClient(url, key) : null;

export async function restoreFromSupabase(dataDir) {
  if (!supabase) return;
  console.log('[Supabase] Restaurando datos...');
  await fs.mkdir(dataDir, { recursive: true });

  // 1. Restaurar archivos JSON y llaves desde la tabla
  const { data: rows } = await supabase.from('vivet_files').select('*');
  for (const row of rows || []) {
    const fullPath = path.join(dataDir, row.file_path);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, row.content, { mode: 0o600 });
  }

  // 2. Restaurar partidos comprimidos (.json.gz) desde Storage
  const { data: folders } = await supabase.storage.from('replays').list('', { limit: 1000 });
  for (const folder of folders || []) {
    if (!folder.name || folder.id) continue;
    const { data: files } = await supabase.storage.from('replays').list(folder.name, { limit: 1000 });
    for (const file of files || []) {
      const relPath = `${folder.name}/${file.name}`;
      const { data: blob } = await supabase.storage.from('replays').download(relPath);
      if (blob) {
        const fullPath = path.join(dataDir, 'matches', relPath);
        await fs.mkdir(path.dirname(fullPath), { recursive: true });
        await fs.writeFile(fullPath, Buffer.from(await blob.arrayBuffer()), { mode: 0o600 });
      }
    }
  }
  console.log('[Supabase] Datos listos.');
}

export async function syncFileToSupabase(dataDir, targetPath) {
  if (!supabase) return;
  const rel = path.relative(dataDir, targetPath).replace(/\\/g, '/');
  if (rel.startsWith('..') || rel.endsWith('.tmp')) return;

  try {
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
