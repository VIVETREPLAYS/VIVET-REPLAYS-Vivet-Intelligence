import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import express from 'express';
import { syncFileToSupabase, deleteFileFromSupabase, downloadMatchIfMissing } from './supabaseSync.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

export const COMMUNITY_SAVE_PATH = '/api/community/matches';
const COMMUNITY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_COMMUNITY_MATCHES = 40;
const MAX_COMMUNITY_PAYLOAD_BYTES = 160 * 1024 * 1024;
const MAX_COMMUNITY_BODY_BYTES = 80 * 1024 * 1024;
const INDEX_VERSION = 1;

function safeText(value, fallback = '', max = 80) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

function clampInt(value, min, max = Number.MAX_SAFE_INTEGER) {
  return Math.max(min, Math.min(max, Math.trunc(Number(value) || 0)));
}

function publicEntry(entry) {
  return {
    id: entry.id,
    filename: entry.filename,
    redName: entry.redName,
    blueName: entry.blueName,
    customRedName: entry.customRedName === true,
    customBlueName: entry.customBlueName === true,
    redScore: entry.redScore,
    blueScore: entry.blueScore,
    goals: entry.goals,
    part: entry.part,
    duration: entry.duration,
    mvpName: entry.mvpName,
    mvpRating: entry.mvpRating,
    leagueMode: entry.leagueMode === true,
    leagueEvents: entry.leagueEvents,
    hasReplay: entry.hasReplay === true,
    author: entry.author || null,
    analyzedAt: entry.analyzedAt
  };
}

function compactViewer(viewer, factor = 2) {
  if (!viewer || !Array.isArray(viewer.frames) || viewer.frames.length < 3) return viewer;
  const original = viewer.frames;
  const frames = [];
  for (let i = 0; i < original.length; i += factor) frames.push(original[i]);
  if (frames[frames.length - 1] !== original[original.length - 1]) frames.push(original[original.length - 1]);
  return {
    ...viewer,
    frames,
    every: Math.max(1, Math.trunc(Number(viewer.every) || 1)) * factor,
    downsampled: Math.max(0, Math.trunc(Number(viewer.downsampled) || 0)) + 1
  };
}

function replayEnvelope(payload) {
  return {
    version: 1,
    report: payload.report,
    viewer: payload.viewer,
    file: payload.file,
    engine: payload.engine,
    engineVersion: payload.engineVersion,
    analysis: payload.analysis,
    totalMatches: payload.totalMatches
  };
}

export async function setupCommunity(app, { dataDir, currentUser, mapBackgrounds }) {
  await fs.mkdir(dataDir, { recursive: true });
  const indexFile = path.join(dataDir, 'community_matches.json');
  const replayDirectory = path.join(dataDir, 'community');
  let matches = [];
  let saveChain = Promise.resolve();

  function normalizeStoredEntry(raw) {
    if (!raw || typeof raw !== 'object' || !COMMUNITY_ID_RE.test(String(raw.id || ''))) return null;
    return {
      ...publicEntry(raw),
      id: String(raw.id),
      filename: safeText(raw.filename, 'Replay'),
      redName: safeText(raw.redName, 'EQUIPO ROJO'),
      blueName: safeText(raw.blueName, 'EQUIPO AZUL'),
      redScore: clampInt(raw.redScore, 0),
      blueScore: clampInt(raw.blueScore, 0),
      goals: clampInt(raw.goals, 0),
      part: clampInt(raw.part, 1),
      duration: Math.max(0, Number(raw.duration) || 0),
      mvpName: safeText(raw.mvpName, '—'),
      mvpRating: Number.isFinite(Number(raw.mvpRating)) ? Number(raw.mvpRating) : null,
      leagueEvents: clampInt(raw.leagueEvents, 0),
      author: raw.author ? safeText(raw.author, '', 24) : null,
      analyzedAt: safeText(raw.analyzedAt, new Date(0).toISOString(), 40),
      hasReplay: raw.hasReplay === true
    };
  }

  try {
    const parsed = JSON.parse(await fs.readFile(indexFile, 'utf8'));
    const list = Array.isArray(parsed) ? parsed : parsed?.matches;
    matches = (Array.isArray(list) ? list : [])
      .map(normalizeStoredEntry)
      .filter(Boolean)
      .slice(0, MAX_COMMUNITY_MATCHES);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn('[VIVET Community] No se pudo leer community_matches.json; se empieza con una lista vacía.', error.message);
    }
  }

  function serializeIndex(entries) {
    return JSON.stringify({ version: INDEX_VERSION, matches: entries }, null, 2);
  }

  async function writeIndexLocal(entries) {
    await fs.writeFile(indexFile, serializeIndex(entries), { mode: 0o600 });
  }

  async function persistIndex(entries) {
    // Escritura atómica en disco y sincronización duradera en vivet_files.
    const temporary = `${indexFile}.${process.pid}.tmp`;
    await fs.writeFile(temporary, serializeIndex(entries), { mode: 0o600 });
    await fs.rename(temporary, indexFile);
    await syncFileToSupabase(dataDir, indexFile);
  }

  function enqueue(task) {
    const run = saveChain.then(task);
    saveChain = run.catch(error => {
      console.error('[VIVET Community] Error en la cola de guardado:', error.message);
    });
    return run;
  }

  async function removeReplayFile(id) {
    const filePath = path.join(replayDirectory, `${id}.json.gz`);
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('[VIVET Community] No se pudo borrar una repetición local:', error.message);
    }
    try {
      await deleteFileFromSupabase(dataDir, filePath);
    } catch (error) {
      console.warn('[VIVET Community] No se pudo borrar una repetición de Supabase:', error.message);
    }
  }

  async function saveReplay(payload) {
    let viewer = payload.viewer;
    let serialized = JSON.stringify(replayEnvelope(payload));
    let compaction = 0;
    while (serialized.length > MAX_COMMUNITY_PAYLOAD_BYTES && compaction < 8) {
      viewer = compactViewer(viewer, 2);
      compaction += 1;
      serialized = JSON.stringify(replayEnvelope({ ...payload, viewer }));
    }
    if (serialized.length > MAX_COMMUNITY_PAYLOAD_BYTES) return null;

    const id = crypto.randomUUID();
    await fs.mkdir(replayDirectory, { recursive: true });
    const replayFilePath = path.join(replayDirectory, `${id}.json.gz`);
    const compressed = await gzip(Buffer.from(serialized, 'utf8'), { level: 6 });
    await fs.writeFile(replayFilePath, compressed, { mode: 0o600 });
    try {
      await syncFileToSupabase(dataDir, replayFilePath);
    } catch (error) {
      try {
        await fs.unlink(replayFilePath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.warn('[VIVET Community] No se pudo limpiar la repetición local fallida:', cleanupError.message);
      }
      try {
        await deleteFileFromSupabase(dataDir, replayFilePath);
      } catch { /* la copia remota nunca llegó a confirmarse */ }
      throw error;
    }
    if (compaction > 0) {
      console.warn(`[VIVET Community] La repetición ${id} se publicó con menos muestras de video (${viewer.every} ticks).`);
    }
    return id;
  }

  async function recordMatch(req, summary, replayPayload) {
    const user = currentUser(req);
    return enqueue(async () => {
      if (!replayPayload || typeof replayPayload !== 'object' || !replayPayload.report || !replayPayload.viewer) {
        throw new Error('community_replay_payload_required');
      }
      let viewer = replayPayload.viewer;
      try {
        if (mapBackgrounds) {
          await mapBackgrounds.hydrate(viewer);
          viewer = replayPayload.viewer;
        }
      } catch (error) {
        console.warn('[VIVET Community] No se pudo completar el fondo del mapa:', error.message);
      }

      const id = await saveReplay({ ...replayPayload, viewer });
      if (!id) {
        console.warn('[VIVET Community] La repetición supera el tamaño máximo; no se publicó.');
        return false;
      }

      const author = user?.username ? safeText(user.username, '', 24) : null;
      const rating = Number(summary?.mvpRating);
      const entry = {
        id,
        filename: safeText(summary?.filename, 'Replay'),
        redName: safeText(summary?.redName, 'EQUIPO ROJO'),
        blueName: safeText(summary?.blueName, 'EQUIPO AZUL'),
        customRedName: summary?.customRedName === true,
        customBlueName: summary?.customBlueName === true,
        redScore: clampInt(summary?.redScore, 0),
        blueScore: clampInt(summary?.blueScore, 0),
        goals: clampInt(summary?.goals, 0),
        part: clampInt(summary?.part, 1),
        duration: Math.max(0, Number(summary?.duration) || 0),
        mvpName: safeText(summary?.mvpName, '—'),
        mvpRating: Number.isFinite(rating) ? rating : null,
        leagueMode: summary?.leagueMode === true,
        leagueEvents: clampInt(summary?.leagueEvents, 0),
        author,
        hasReplay: true,
        analyzedAt: new Date().toISOString()
      };

      const previous = matches;
      const next = [entry, ...previous];
      const removed = next.slice(MAX_COMMUNITY_MATCHES);
      const kept = next.slice(0, MAX_COMMUNITY_MATCHES);
      matches = kept;
      try {
        await persistIndex(kept);
      } catch (error) {
        matches = previous;
        try {
          await writeIndexLocal(previous);
        } catch (restoreError) {
          console.warn('[VIVET Community] No se pudo restaurar el índice local:', restoreError.message);
        }
        await removeReplayFile(id);
        throw error;
      }

      // El índice ya limita a 40; las repeticiones antiguas se eliminan en
      // segundo plano para no retrasar la respuesta al usuario.
      for (const old of removed) {
        if (old?.hasReplay) void removeReplayFile(old.id);
      }
      return true;
    });
  }

  app.get('/api/community/matches', (_req, res) => {
    res.json({ ok: true, matches: matches.map(publicEntry) });
  });

  app.post(COMMUNITY_SAVE_PATH, express.json({ limit: MAX_COMMUNITY_BODY_BYTES }), async (req, res) => {
    try {
      const body = req.body;
      const report = body?.report;
      const viewer = body?.viewer;
      const validReport = report && typeof report === 'object' && !Array.isArray(report)
        && report.match && typeof report.match === 'object' && !Array.isArray(report.match);
      const validViewer = viewer && typeof viewer === 'object' && !Array.isArray(viewer) && Array.isArray(viewer.frames);
      const validFile = body?.file && typeof body.file === 'object' && !Array.isArray(body.file);
      if (!validReport || !validViewer || !validFile) {
        return res.status(400).json({
          error: 'invalid_client_result',
          message: 'El resultado del análisis no tiene el formato esperado.'
        });
      }
      const summary = {
        filename: report.match.filename,
        redName: report.match.redName,
        blueName: report.match.blueName,
        customRedName: report.match.customRedName,
        customBlueName: report.match.customBlueName,
        redScore: report.match.redScore,
        blueScore: report.match.blueScore,
        goals: Array.isArray(report.events) ? report.events.length : 0,
        part: report.match.part,
        duration: report.match.duration,
        mvpName: report.mvp?.name,
        mvpRating: report.mvp?.rating,
        leagueMode: report.match.mode === 'league',
        leagueEvents: report.league?.commandCount || 0
      };
      let communitySaved = false;
      try {
        communitySaved = await recordMatch(req, summary, {
          report,
          viewer,
          file: body.file,
          engine: body.engine,
          engineVersion: body.engineVersion,
          analysis: body.analysis,
          totalMatches: body.totalMatches
        });
      } catch (error) {
        console.error('[VIVET Community] No se pudo publicar el análisis:', error);
      }
      return res.json({ ok: true, communitySaved });
    } catch (error) {
      console.error('[VIVET Community] Error al publicar el análisis:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo publicar el partido en la comunidad.' });
    }
  });

  app.get('/api/community/matches/:id', async (req, res) => {
    try {
      const { id } = req.params;
      if (!COMMUNITY_ID_RE.test(id)) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido de la comunidad no existe.' });
      }
      const entry = matches.find(match => match.id === id);
      if (!entry) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido de la comunidad no existe.' });
      }
      if (!entry.hasReplay) {
        return res.status(404).json({ error: 'replay_not_stored', message: 'Esta repetición de la comunidad no tiene el visor disponible.' });
      }
      const filePath = path.join(replayDirectory, `${id}.json.gz`);
      let stored;
      try {
        try {
          stored = JSON.parse((await gunzip(await fs.readFile(filePath))).toString('utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          const recovered = await downloadMatchIfMissing(dataDir, filePath);
          if (!recovered) throw error;
          stored = JSON.parse((await gunzip(await fs.readFile(filePath))).toString('utf8'));
        }
      } catch (error) {
        if (error?.supabaseLogged) {
          console.error('[VIVET Community] No se pudo recuperar una repetición de Supabase:', error.message);
          return res.status(503).json({ error: 'replay_restore_failed', message: 'No se pudo recuperar la repetición de la comunidad desde Supabase. Inténtalo de nuevo.' });
        }
        return res.status(404).json({ error: 'replay_not_stored', message: 'No se encontró la repetición de la comunidad.' });
      }
      try {
        if (mapBackgrounds) await mapBackgrounds.hydrate(stored?.viewer);
      } catch (error) {
        console.warn('[VIVET Community] No se pudo completar el fondo del mapa publicado:', error.message);
      }
      if (!stored?.report || !stored?.viewer) {
        return res.status(404).json({ error: 'replay_not_stored', message: 'No se encontró la repetición de la comunidad.' });
      }
      return res.json({
        ok: true,
        match: publicEntry(entry),
        report: stored.report,
        viewer: stored.viewer,
        file: stored.file,
        engine: stored.engine,
        engineVersion: stored.engineVersion,
        analysis: stored.analysis,
        totalMatches: stored.totalMatches
      });
    } catch (error) {
      console.error('[VIVET Community] No se pudo abrir una repetición pública:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo abrir la repetición de la comunidad.' });
    }
  });

  return { recordMatch, list: () => matches.map(publicEntry) };
}
