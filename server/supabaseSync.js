import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
export const supabase = url && key ? createClient(url, key) : null;

function describeSupabaseError(error) {
  if (!error) return 'Error desconocido de Supabase.';
  const parts = [];
  if (error.message) parts.push(error.message);
  if (error.error && error.error !== error.message) parts.push(error.error);
  if (error.code) parts.push(`código=${error.code}`);
  if (error.statusCode) parts.push(`HTTP ${error.statusCode}`);
  if (error.status && String(error.status) !== String(error.statusCode)) parts.push(`HTTP ${error.status}`);
  if (error.details) parts.push(String(error.details));
  if (error.hint) parts.push(`pista=${error.hint}`);
  return parts.join(' | ') || String(error);
}

function reportSupabaseError(action, rel, error) {
  const detail = describeSupabaseError(error);
  const target = rel ? ` (${rel})` : '';
  console.error(`[Supabase] Error al ${action}${target}: ${detail}`);
  const wrapped = new Error(`Supabase: no se pudo ${action}${target}: ${detail}`, { cause: error });
  wrapped.supabaseLogged = true;
  return wrapped;
}

export async function restoreFromSupabase(dataDir) {
  if (!supabase) {
    if (url || key) {
      console.warn('[Supabase] Sincronización desactivada: faltan SUPABASE_URL o SUPABASE_SERVICE_KEY.');
    } else {
      console.log('[Supabase] Sincronización desactivada: no hay credenciales de Supabase.');
    }
    return 0;
  }

  console.log('[Supabase] Restaurando cuentas y ajustes...');
  await fs.mkdir(dataDir, { recursive: true });

  let rows;
  try {
    const { data, error } = await supabase.from('vivet_files').select('*');
    if (error) throw reportSupabaseError('restaurar desde vivet_files', '', error);
    rows = Array.isArray(data) ? data : [];
  } catch (error) {
    if (error?.supabaseLogged) throw error;
    throw reportSupabaseError('restaurar desde vivet_files', '', error);
  }

  for (const row of rows) {
    const rel = String(row?.file_path || '').replace(/\\/g, '/');
    if (!rel || path.isAbsolute(rel) || rel.split('/').includes('..')) {
      console.warn('[Supabase] Se omitió un archivo restaurado con una ruta no válida:', row?.file_path);
      continue;
    }
    try {
      const fullPath = path.join(dataDir, rel);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, row.content, { mode: 0o600 });
    } catch (error) {
      console.error('[Supabase] No se pudo escribir el archivo restaurado:', rel, error.message);
      throw error;
    }
  }

  if (!rows.some(row => row?.file_path === 'users.json')) {
    console.warn('[Supabase] No se encontró users.json en vivet_files; las cuentas restauradas pueden estar vacías.');
  }
  console.log(`[Supabase] Cuentas listas (${rows.length} archivo(s)).`);
  return rows.length;
}

// Las repeticiones de cuenta y las públicas comparten el bucket `replays`.
// Las de cuenta usan solo el UUID (contrato existente); las públicas se
// separan bajo `community/` para que nunca puedan colisionar entre sí.
function replayStoragePath(rel) {
  if (!rel.endsWith('.json.gz')) return null;
  if (rel.startsWith('matches/')) return rel.replace(/^matches\//, '');
  if (rel.startsWith('community/')) return rel;
  return null;
}

export async function downloadMatchIfMissing(dataDir, fullPath) {
  if (!supabase) return false;
  try {
    await fs.access(fullPath);
    return false;
  } catch {
    // El archivo no existe todavía: se intenta recuperar desde Storage.
  }

  const rel = path.relative(dataDir, fullPath).replace(/\\/g, '/');
  const storagePath = replayStoragePath(rel);
  if (!storagePath) return false;

  try {
    const { data: blob, error } = await supabase.storage.from('replays').download(storagePath);
    if (error) {
      const status = String(error.statusCode || error.status || '');
      const detail = `${error.message || ''} ${error.error || ''}`;
      // Un objeto ausente no es un fallo de infraestructura: la ruta debe
      // seguir devolviendo replay_not_stored. Un bucket inexistente sí se
      // registra como error, porque afecta a todos los guardados.
      if (status === '404' && /object not found/i.test(detail)) {
        console.log('[Supabase] La repetición no existe en Storage:', rel);
        return false;
      }
      throw reportSupabaseError('descargar de Storage', rel, error);
    }
    if (!blob) throw reportSupabaseError('descargar de Storage', rel, new Error('Supabase no devolvió el archivo.'));
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, Buffer.from(await blob.arrayBuffer()), { mode: 0o600 });
    console.log('[Supabase] Repetición recuperada desde Storage:', rel);
    return true;
  } catch (error) {
    if (error?.supabaseLogged) throw error;
    throw reportSupabaseError('descargar de Storage', rel, error);
  }
}

export async function syncFileToSupabase(dataDir, targetPath) {
  if (!supabase) return false;
  const rel = path.relative(dataDir, targetPath).replace(/\\/g, '/');
  if (rel.startsWith('..') || rel.endsWith('.tmp')) return false;

  try {
    // Por seguridad, si la ruta apunta a un directorio (p. ej. "matches"),
    // no lo tratamos como un archivo que Supabase pueda leer.
    const stats = await fs.stat(targetPath);
    if (!stats.isFile()) return false;
    const storagePath = replayStoragePath(rel);
    if (storagePath) {
      const buffer = await fs.readFile(targetPath);
      const { error } = await supabase.storage.from('replays').upload(storagePath, buffer, { upsert: true });
      if (error) throw reportSupabaseError('subir a Storage', rel, error);
    } else {
      const content = await fs.readFile(targetPath, 'utf8');
      const { error } = await supabase.from('vivet_files').upsert({
        file_path: rel,
        content,
        updated_at: new Date().toISOString()
      });
      if (error) throw reportSupabaseError('guardar en vivet_files', rel, error);
    }
    if (rel === 'users.json') console.log('[Supabase] users.json sincronizado.');
    return true;
  } catch (error) {
    if (error?.supabaseLogged) throw error;
    throw reportSupabaseError('sincronizar', rel, error);
  }
}

export async function deleteFileFromSupabase(dataDir, targetPath) {
  if (!supabase) return false;
  const rel = path.relative(dataDir, targetPath).replace(/\\/g, '/');
  if (rel.startsWith('..')) return false;

  try {
    const storagePath = replayStoragePath(rel);
    if (storagePath) {
      const { error } = await supabase.storage.from('replays').remove([storagePath]);
      if (error) throw reportSupabaseError('borrar de Storage', rel, error);
    } else {
      const { error } = await supabase.from('vivet_files').delete().eq('file_path', rel);
      if (error) throw reportSupabaseError('borrar de vivet_files', rel, error);
    }
    return true;
  } catch (error) {
    if (error?.supabaseLogged) throw error;
    throw reportSupabaseError('borrar', rel, error);
  }
}
