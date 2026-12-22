import { syncFileToSupabase } from "./supabaseSync.js";
import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gunzip = promisify(zlib.gunzip);
const BACKGROUND_TYPES = new Set(['grass', 'hockey', 'none']);
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function validBackground(bg) {
  return Boolean(bg)
    && typeof bg === 'object'
    && BACKGROUND_TYPES.has(bg.type)
    && COLOR_RE.test(String(bg.color || ''));
}

function roundNumber(value) {
  return Number.isFinite(Number(value)) ? Number(Number(value).toFixed(3)) : 0;
}

// Dos repeticiones del mismo mapa comparten exactamente esta geometría. La
// firma permite reutilizar el fondo real de un análisis nuevo cuando el mapa
// de una repetición antigua no guardó sus metadatos `bg`.
export function stadiumSignature(stadium) {
  if (!stadium || typeof stadium !== 'object') return '';
  const segments = Array.isArray(stadium.segments)
    ? stadium.segments.map(segment => Array.isArray(segment)
      ? segment.map(value => (typeof value === 'number' ? roundNumber(value) : value))
      : segment)
    : [];
  const canonical = JSON.stringify({
    w: roundNumber(stadium.w),
    h: roundNumber(stadium.h),
    width: roundNumber(stadium.width),
    height: roundNumber(stadium.height),
    r: roundNumber(stadium.r),
    segments
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

// Índice de fondos de mapa (firma del estadio -> bg real). Se guarda en datos
// para no tener que volver a leer las repeticiones guardadas en cada arranque.
export class MapBackgrounds {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'map-backgrounds.json');
    this.map = new Map();
    this.loaded = false;
    this.loading = null;
    this.indexing = null;
    this.indexed = false;
  }

  async load() {
    if (this.loaded) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
        for (const [signature, bg] of Object.entries(data || {})) {
          if (/^[0-9a-f]{64}$/i.test(signature) && validBackground(bg)) this.map.set(signature, bg);
        }
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.warn('[VIVET MapBackgrounds] No se pudo leer el índice de fondos:', error.message);
        }
      } finally {
        this.loaded = true;
        this.loading = null;
      }
    })();
    return this.loading;
  }

  async persist() {
    const data = Object.fromEntries([...this.map.entries()].sort(([a], [b]) => a.localeCompare(b)));
    await fs.writeFile(this.file, JSON.stringify(data), { mode: 0o600 }); await syncFileToSupabase(this.dataDir, this.file);
  }

  rememberViewer(viewer) {
    let changed = false;
    for (const stadium of viewer?.stadiums || []) {
      if (!validBackground(stadium?.bg)) continue;
      const signature = stadiumSignature(stadium);
      if (!signature) continue;
      const previous = this.map.get(signature);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(stadium.bg)) {
        this.map.set(signature, { ...stadium.bg });
        changed = true;
      }
    }
    return changed;
  }

  fillViewer(viewer) {
    let filled = false;
    for (const stadium of viewer?.stadiums || []) {
      if (validBackground(stadium?.bg)) continue;
      const bg = this.map.get(stadiumSignature(stadium));
      if (!bg) continue;
      stadium.bg = { ...bg };
      filled = true;
    }
    return filled;
  }

  // Recorre las repeticiones guardadas una sola vez por proceso para aprender
  // los fondos de mapas que ya se analizaron con la versión nueva del grabador.
  async ensureIndex() {
    if (this.indexed) return;
    if (this.indexing) return this.indexing;
    this.indexing = (async () => {
      let changed = false;
      const matchesRoot = path.join(this.dataDir, 'matches');
      try {
        const directories = await fs.readdir(matchesRoot, { withFileTypes: true });
        for (const directory of directories) {
          if (!directory.isDirectory()) continue;
          const directoryPath = path.join(matchesRoot, directory.name);
          const files = await fs.readdir(directoryPath);
          for (const name of files) {
            if (!name.endsWith('.json.gz')) continue;
            try {
              const stored = JSON.parse((await gunzip(await fs.readFile(path.join(directoryPath, name)))).toString('utf8'));
              if (this.rememberViewer(stored.viewer)) changed = true;
            } catch (error) {
              console.warn(`[VIVET MapBackgrounds] No se pudo indexar ${name}:`, error.message);
            }
          }
        }
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.warn('[VIVET MapBackgrounds] No se pudo crear el índice de fondos:', error.message);
        }
      } finally {
        this.indexed = true;
        this.indexing = null;
      }
      if (changed) {
        try {
          await this.persist();
        } catch (error) {
          console.warn('[VIVET MapBackgrounds] No se pudo guardar el índice de fondos:', error.message);
        }
      }
    })();
    return this.indexing;
  }

  // Completa los fondos que falten y aprende los que ya vengan incluidos.
  async hydrate(viewer) {
    if (!viewer?.stadiums?.length) return;
    await this.load();
    let changed = this.rememberViewer(viewer);
    this.fillViewer(viewer);
    if (viewer.stadiums.some(stadium => !validBackground(stadium?.bg))) {
      await this.ensureIndex();
      this.fillViewer(viewer);
    }
    if (changed) {
      try {
        await this.persist();
      } catch (error) {
        console.warn('[VIVET MapBackgrounds] No se pudo guardar el índice de fondos:', error.message);
      }
    }
  }
}
