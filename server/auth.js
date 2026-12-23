import { syncFileToSupabase, deleteFileFromSupabase, downloadMatchIfMissing } from "./supabaseSync.js";
import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { MapBackgrounds } from './mapBackgrounds.js';

const COOKIE_NAME = 'vivet_session';
const SESSION_DAYS = 7;
const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}._ -]{2,23}$/u;
const SCRYPT_KEYLEN = 64;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_MATCHES = 50;
const MAX_REPLAY_PAYLOAD_BYTES = 160 * 1024 * 1024;
const MATCH_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHARE_ID_RE = /^[0-9a-f]{32}$/i;
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
}

function safeTeamLogo(value) {
  if (typeof value !== 'string') return '';
  const compact = value.trim();
  if (!compact || compact.length > 230 * 1024) return '';
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(compact) ? compact : '';
}

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function sameHash(a, b) {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) cookies[name] = decodeURIComponent(value);
  }
  return cookies;
}

function validateCredentials(body) {
  const username = typeof body?.username === 'string' ? body.username.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!USERNAME_RE.test(username)) {
    return { error: 'El usuario debe tener entre 3 y 24 caracteres (letras, números, espacio, punto, guion o guion bajo).' };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'La contraseña debe tener entre 8 y 128 caracteres.' };
  }
  return { username, password };
}

export async function setupAuth(app, { dataDir, isProduction = process.env.NODE_ENV === 'production', sessionSecret = process.env.SESSION_SECRET }) {
  await fs.mkdir(dataDir, { recursive: true });
  const mapBackgrounds = new MapBackgrounds(dataDir);
  await mapBackgrounds.load();

  const usersFile = path.join(dataDir, 'users.json');
  const secretFile = path.join(dataDir, 'session.key');
  // Los replays son inmutables una vez creados. Una caché LRU de 8 partidos
  // evita que varias personas abriendo el mismo enlace vuelvan a descargar y
  // descomprimir el análisis desde Supabase Storage.
  const REPLAY_CACHE_LIMIT = 8;
  const replayCache = new Map();
  const forgetStoredReplay = file => replayCache.delete(String(file));
  const rememberStoredReplay = (file, stored) => {
    const key = String(file);
    replayCache.delete(key);
    replayCache.set(key, stored);
    while (replayCache.size > REPLAY_CACHE_LIMIT) {
      const oldest = replayCache.keys().next().value;
      if (oldest === undefined) break;
      replayCache.delete(oldest);
    }
    return stored;
  };

  let users = {};
  try {
    const parsed = JSON.parse(await fs.readFile(usersFile, 'utf8'));
    users = parsed && typeof parsed.users === 'object' && parsed.users ? parsed.users : {};
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[VIVET Auth] No se pudo leer users.json, se empieza con una lista vacía.', error.message);
  }

  let secret;
  if (sessionSecret) {
    if (sessionSecret.length < 32) console.warn('[VIVET Auth] SESSION_SECRET es corto; usa al menos 32 caracteres.');
    secret = crypto.createHash('sha256').update(sessionSecret).digest();
  } else {
    try {
      secret = Buffer.from((await fs.readFile(secretFile, 'utf8')).trim(), 'base64url');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!secret || secret.length < 32) {
      secret = crypto.randomBytes(32);
      await fs.writeFile(secretFile, secret.toString('base64url'), { mode: 0o600 }); await syncFileToSupabase(dataDir, secretFile);
    }
  }

  let saveChain = Promise.resolve();
  function persistUsers() {
    const write = saveChain.then(async () => {
      // La instantánea se toma al ejecutar el turno de la cola, no al pedirlo:
      // así un guardado en espera nunca pisa con datos obsoletos una
      // modificación (o un rollback) posterior.
      const snapshot = JSON.stringify({ users }, null, 2);
      const temp = `${usersFile}.${process.pid}.tmp`;
      await fs.writeFile(temp, snapshot, { mode: 0o600 });
      await fs.rename(temp, usersFile); await syncFileToSupabase(dataDir, usersFile);
    });
    // La cadena sigue viva para los siguientes guardados, pero quien llama
    // recibe el error real: así nunca se anuncia un guardado que falló.
    saveChain = write.catch(error => console.error('[VIVET Auth] No se pudo guardar users.json:', error.message));
    return write;
  }

  function issueToken(username) {
    const payload = Buffer.from(JSON.stringify({
      u: username.toLowerCase(),
      exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
    })).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${signature}`;
  }

  function readSession(req) {
    const raw = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (!raw) return null;
    const [payload, signature] = raw.split('.');
    if (!payload || !signature) return null;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest();
    let given;
    try {
      given = Buffer.from(signature, 'base64url');
    } catch {
      return null;
    }
    if (!sameHash(given, expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.u || !Number.isFinite(data.exp) || data.exp < Date.now()) return null;
      const user = users[data.u];
      return user ? { username: user.username } : null;
    } catch {
      return null;
    }
  }

  function setSessionCookie(res, username) {
    res.cookie(COOKIE_NAME, issueToken(username), {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: '/',
      maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000
    });
  }

  function currentUser(req) {
    const session = readSession(req);
    return session ? users[session.username.toLowerCase()] || null : null;
  }

  function matchDirectory(userKey) {
    const digest = crypto.createHash('sha256').update(userKey).digest('hex').slice(0, 24);
    return path.join(dataDir, 'matches', digest);
  }

  // ---- Compartir una repetición guardada (enlace público con token) ----
  function findMatchEntry(user, id) {
    const matches = Array.isArray(user?.matches) ? user.matches : [];
    return matches.find(match => match?.id === id) || null;
  }

  function findSharedReplay(shareId) {
    const key = String(shareId || '').toLowerCase();
    if (!SHARE_ID_RE.test(key)) return null;
    for (const [userKey, user] of Object.entries(users)) {
      const shared = (Array.isArray(user?.matches) ? user.matches : [])
        .find(match => match?.shareId === key && match?.hasReplay);
      if (shared) return { userKey, user, entry: shared };
    }
    return null;
  }

  function publicMatchView(entry) {
    return {
      id: entry.id,
      filename: entry.filename,
      redName: entry.redName,
      blueName: entry.blueName,
      redLogo: entry.redLogo,
      blueLogo: entry.blueLogo,
      redScore: entry.redScore,
      blueScore: entry.blueScore,
      goals: entry.goals,
      duration: entry.duration,
      mvpName: entry.mvpName,
      mvpRating: entry.mvpRating,
      mode: entry.mode === 'pub' ? 'pub' : 'match',
      analyzedAt: entry.analyzedAt
    };
  }

  function shareUrlFor(req, shareId) {
    const proto = req.protocol || 'http';
    const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
    return `${proto}://${host}/r/${shareId}`;
  }

  // Reduce el muestreo del visor (nunca los eventos) si una repetición es
  // demasiado grande. Así se puede seguir reviviendo en lugar de quedarse
  // únicamente con el resumen.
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

  // Lee una repetición guardada. En Render el disco es efímero: si el archivo
  // no está en local, se recupera de Supabase Storage antes de darlo por perdido.
  async function readStoredReplay(file) {
    const cached = replayCache.get(String(file));
    if (cached) {
      // Reinsertar mantiene el orden LRU (el más usado queda al final).
      replayCache.delete(String(file));
      replayCache.set(String(file), cached);
      return cached;
    }
    try {
      const stored = JSON.parse((await gunzip(await fs.readFile(file))).toString('utf8'));
      return rememberStoredReplay(file, stored);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const recovered = await downloadMatchIfMissing(dataDir, file);
      if (!recovered) throw error;
      const stored = JSON.parse((await gunzip(await fs.readFile(file))).toString('utf8'));
      return rememberStoredReplay(file, stored);
    }
  }

  // Guarda en la cuenta el resumen y una copia comprimida del análisis para poder revivirlo.
  async function recordMatch(req, summary, replayPayload) {
    const user = currentUser(req);
    if (!user) return false;
    const userKey = user.username.toLowerCase();
    const id = crypto.randomUUID();
    let hasReplay = false;
    let replayFilePath = null;

    if (replayPayload && typeof replayPayload === 'object' && replayPayload.report && replayPayload.viewer) {
      try {
        // Si el mapa ya se analizó con la versión nueva, una repetición
        // antigua puede mostrar su fondo real desde el primer momento.
        await mapBackgrounds.hydrate(replayPayload.viewer);
      } catch (error) {
        console.warn('[VIVET Auth] No se pudo completar el fondo del mapa analizado:', error.message);
      }
      try {
        let viewer = replayPayload.viewer;
        let serialized = JSON.stringify({
          version: 1,
          report: replayPayload.report,
          viewer,
          file: replayPayload.file,
          engine: replayPayload.engine,
          engineVersion: replayPayload.engineVersion,
          analysis: replayPayload.analysis,
          totalMatches: replayPayload.totalMatches
        });
        let compaction = 0;
        while (serialized.length > MAX_REPLAY_PAYLOAD_BYTES && compaction < 8) {
          viewer = compactViewer(viewer, 2);
          compaction += 1;
          serialized = JSON.stringify({
            version: 1,
            report: replayPayload.report,
            viewer,
            file: replayPayload.file,
            engine: replayPayload.engine,
            engineVersion: replayPayload.engineVersion,
            analysis: replayPayload.analysis,
            totalMatches: replayPayload.totalMatches
          });
        }
        if (serialized.length <= MAX_REPLAY_PAYLOAD_BYTES) {
          if (compaction > 0) {
            console.warn(`[VIVET Auth] La repetición ${id} se guardó con menos muestras de vídeo (${viewer.every} ticks) para no perder la opción de verla.`);
          }
          const directory = matchDirectory(userKey);
          await fs.mkdir(directory, { recursive: true });
          const compressed = await gzip(Buffer.from(serialized, 'utf8'), { level: 6 });
          replayFilePath = path.join(directory, `${id}.json.gz`);
          await fs.writeFile(replayFilePath, compressed, { mode: 0o600 });
          await syncFileToSupabase(dataDir, replayFilePath);
          hasReplay = true;
          if (mapBackgrounds.rememberViewer(viewer)) {
            try {
              await mapBackgrounds.persist();
            } catch (error) {
              console.warn('[VIVET Auth] No se pudo guardar el índice de fondos del mapa:', error.message);
            }
          }
        } else {
          console.warn(`[VIVET Auth] El partido ${id} supera el tamaño máximo incluso reduciendo el vídeo; solo se guarda el resumen.`);
        }
      } catch (error) {
        if (replayFilePath) {
          try {
            await fs.unlink(replayFilePath);
          } catch (cleanupError) {
            if (cleanupError.code !== 'ENOENT') console.warn('[VIVET Auth] No se pudo limpiar la repetición no guardada:', cleanupError.message);
          }
        }
        if (error?.supabaseLogged) {
          console.error('[VIVET Auth] No se pudo subir la repetición del partido a Supabase:', error.message);
          throw error;
        }
        console.error('[VIVET Auth] No se pudo guardar la repetición del partido:', error.message);
      }
    }

    const rating = Number(summary?.mvpRating);
    const entry = {
      id,
      filename: safeText(summary?.filename, 'Replay'),
      redName: safeText(summary?.redName, 'EQUIPO ROJO'),
      blueName: safeText(summary?.blueName, 'EQUIPO AZUL'),
      customRedName: summary?.customRedName === true,
      customBlueName: summary?.customBlueName === true,
      redLogo: safeTeamLogo(summary?.redLogo),
      blueLogo: safeTeamLogo(summary?.blueLogo),
      redScore: Math.max(0, Math.trunc(Number(summary?.redScore) || 0)),
      blueScore: Math.max(0, Math.trunc(Number(summary?.blueScore) || 0)),
      goals: Math.max(0, Math.trunc(Number(summary?.goals) || 0)),
      part: Math.max(1, Math.trunc(Number(summary?.part) || 1)),
      duration: Math.max(0, Number(summary?.duration) || 0),
      mvpName: safeText(summary?.mvpName, '—'),
      mvpRating: Number.isFinite(rating) ? rating : null,
      mode: summary?.mode === 'pub' ? 'pub' : 'match',
      leagueMode: summary?.leagueMode === true,
      leagueEvents: Math.max(0, Math.trunc(Number(summary?.leagueEvents) || 0)),
      hasReplay,
      analyzedAt: new Date().toISOString()
    };
    if (!Array.isArray(user.matches)) user.matches = [];
    user.matches.unshift(entry);
    const removed = user.matches.splice(MAX_MATCHES);
    try {
      await persistUsers();
    } catch (error) {
      user.matches = user.matches.filter(match => match?.id !== id);
      if (hasReplay && replayFilePath) {
        try {
          await fs.unlink(replayFilePath);
        } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') console.warn('[VIVET Auth] No se pudo limpiar la repetición no guardada:', cleanupError.message);
        }
        try {
          await deleteFileFromSupabase(dataDir, replayFilePath);
        } catch (cleanupError) {
          console.warn('[VIVET Auth] No se pudo limpiar la repetición no guardada en Supabase:', cleanupError.message);
        }
      }
      throw error;
    }

    // Al superar el límite se borran también las repeticiones más antiguas.
    await Promise.all(removed.map(async old => {
      if (!old?.hasReplay) return;
      const oldPath = path.join(matchDirectory(userKey), `${old.id}.json.gz`);
      forgetStoredReplay(oldPath);
      try {
        await fs.unlink(oldPath);
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn('[VIVET Auth] No se pudo borrar un replay antiguo:', error.message);
      }
      try {
        await deleteFileFromSupabase(dataDir, oldPath);
      } catch (error) {
        console.warn('[VIVET Auth] No se pudo borrar un replay antiguo en Supabase:', error.message);
      }
    }));
    return true;
  }

  const attempts = new Map();
  function rateLimited(req, kind) {
    const now = Date.now();
    const key = `${req.ip}:${kind}`;
    const entry = attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      if (attempts.size > 5000) {
        for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
      }
      return false;
    }
    entry.count += 1;
    return entry.count > RATE_LIMIT_MAX;
  }

  app.post('/api/auth/register', async (req, res, next) => {
    try {
      if (rateLimited(req, 'register')) {
        return res.status(429).json({ error: 'rate_limited', message: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.' });
      }
      const { username, password, error } = validateCredentials(req.body);
      if (error) return res.status(400).json({ error: 'invalid_input', message: error });

      const key = username.toLowerCase();
      if (users[key]) return res.status(409).json({ error: 'username_taken', message: 'Ese nombre de usuario ya está en uso.' });

      const salt = crypto.randomBytes(16);
      const hash = await scrypt(password, salt);
      // Comprobación final sin await: evita registrar dos veces el mismo usuario en paralelo.
      if (users[key]) return res.status(409).json({ error: 'username_taken', message: 'Ese nombre de usuario ya está en uso.' });

      users[key] = {
        username,
        salt: salt.toString('hex'),
        hash: hash.toString('hex'),
        matches: [],
        createdAt: new Date().toISOString()
      };
      try {
        await persistUsers();
      } catch (error) {
        delete users[key];
        throw error;
      }
      setSessionCookie(res, username);
      return res.status(201).json({ ok: true, user: { username } });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      if (rateLimited(req, 'login')) {
        return res.status(429).json({ error: 'rate_limited', message: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.' });
      }
      const body = req.body || {};
      const username = typeof body.username === 'string' ? body.username.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password) {
        return res.status(400).json({ error: 'invalid_input', message: 'Introduce tu usuario y tu contraseña.' });
      }

      const user = users[username.toLowerCase()];
      // Si el usuario no existe se calcula igualmente un hash para no filtrar qué nombres están registrados.
      const salt = user ? Buffer.from(user.salt, 'hex') : crypto.randomBytes(16);
      const hash = await scrypt(password, salt);
      const valid = Boolean(user) && sameHash(hash, Buffer.from(user.hash, 'hex'));
      if (!valid) {
        return res.status(401).json({ error: 'invalid_credentials', message: 'Usuario o contraseña incorrectos.' });
      }

      setSessionCookie(res, user.username);
      return res.json({ ok: true, user: { username: user.username } });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: isProduction });
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = readSession(req);
    res.json({ ok: true, user: session });
  });

  app.get('/api/matches', (req, res) => {
    const user = currentUser(req);
    if (!user) {
      return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para ver tus partidos.' });
    }
    res.json({ ok: true, matches: Array.isArray(user.matches) ? user.matches : [] });
  });

  app.delete('/api/matches/:id', async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) {
        return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para eliminar tus partidos.' });
      }
      const { id } = req.params;
      if (!MATCH_ID_RE.test(id)) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const matches = Array.isArray(user.matches) ? user.matches : [];
      const index = matches.findIndex(match => match?.id === id);
      if (index < 0) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const [removed] = matches.splice(index, 1);
      try {
        await persistUsers();
      } catch (error) {
        matches.splice(index, 0, removed);
        console.error('[VIVET Auth] No se pudo eliminar el partido del historial:', error.message);
        return res.status(500).json({ error: 'server_error', message: 'No se pudo guardar la eliminación. Inténtalo de nuevo.' });
      }
      if (removed?.hasReplay) {
        const replayPath = path.join(matchDirectory(user.username.toLowerCase()), `${id}.json.gz`);
        forgetStoredReplay(replayPath);
        try {
          await fs.unlink(replayPath);
        } catch (error) {
          if (error.code !== 'ENOENT') {
            console.warn('[VIVET Auth] El partido se eliminó, pero no se pudo borrar su archivo de repetición:', error.message);
          }
        }
        try {
          await deleteFileFromSupabase(dataDir, replayPath);
        } catch (error) {
          console.warn('[VIVET Auth] El partido se eliminó, pero no se pudo borrar su repetición en Supabase:', error.message);
        }
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error('[VIVET Auth] No se pudo eliminar un partido:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo eliminar el partido.' });
    }
  });

  app.get('/api/matches/:id', async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) {
        return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para ver tus partidos.' });
      }
      const { id } = req.params;
      if (!MATCH_ID_RE.test(id)) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const entry = (Array.isArray(user.matches) ? user.matches : []).find(match => match?.id === id);
      if (!entry) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      if (!entry.hasReplay) {
        return res.status(404).json({ error: 'replay_not_stored', message: 'Esta repetición solo tiene el resumen guardado. Vuelve a analizarla para poder verla de nuevo.' });
      }
      const file = path.join(matchDirectory(user.username.toLowerCase()), `${id}.json.gz`);
      let stored;
      try {
        stored = await readStoredReplay(file);
      } catch (error) {
        if (error.code === 'ENOENT') {
          return res.status(404).json({ error: 'replay_not_stored', message: 'No se encontró la repetición guardada. Vuelve a analizarla para poder verla de nuevo.' });
        }
        if (error?.supabaseLogged) {
          console.error('[VIVET Auth] No se pudo recuperar la repetición guardada desde Supabase:', error.message);
          return res.status(503).json({ error: 'replay_restore_failed', message: 'No se pudo recuperar la repetición guardada desde Supabase. Inténtalo de nuevo.' });
        }
        throw error;
      }
      try {
        await mapBackgrounds.hydrate(stored.viewer);
      } catch (error) {
        console.warn('[VIVET Auth] No se pudo recuperar el fondo del mapa guardado:', error.message);
      }
      return res.json({
        ok: true,
        match: entry,
        report: stored.report,
        viewer: stored.viewer,
        file: stored.file,
        engine: stored.engine,
        engineVersion: stored.engineVersion,
        analysis: stored.analysis,
        totalMatches: stored.totalMatches
      });
    } catch (error) {
      console.error('[VIVET Auth] No se pudo abrir una repetición guardada:', error);
      res.status(500).json({ error: 'server_error', message: 'No se pudo abrir la repetición guardada.' });
    }
  });

  // ---- Rutas de compartir ----
  // Crea o devuelve el enlace público de una repetición guardada del usuario.
  app.post('/api/matches/:id/share', async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) {
        return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para compartir tus partidos.' });
      }
      const { id } = req.params;
      if (!MATCH_ID_RE.test(id)) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const entry = findMatchEntry(user, id);
      if (!entry || !entry.hasReplay) {
        return res.status(404).json({ error: 'replay_not_stored', message: 'Esta repetición no está guardada, así que no se puede compartir.' });
      }
      if (!entry.shareId) {
        entry.shareId = crypto.randomBytes(16).toString('hex');
        entry.sharedAt = new Date().toISOString();
        try {
          await persistUsers();
        } catch (error) {
          delete entry.shareId;
          delete entry.sharedAt;
          console.error('[VIVET Auth] No se pudo activar el enlace de compartir:', error.message);
          return res.status(500).json({ error: 'server_error', message: 'No se pudo crear el enlace. Inténtalo de nuevo.' });
        }
      }
      return res.json({ ok: true, shareId: entry.shareId, url: shareUrlFor(req, entry.shareId) });
    } catch (error) {
      console.error('[VIVET Auth] No se pudo compartir un partido:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo crear el enlace. Inténtalo de nuevo.' });
    }
  });

  // Revoca el enlace público: el token deja de funcionar de inmediato.
  app.delete('/api/matches/:id/share', async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) {
        return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para gestionar tus partidos.' });
      }
      const { id } = req.params;
      if (!MATCH_ID_RE.test(id)) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const entry = findMatchEntry(user, id);
      if (!entry) {
        return res.status(404).json({ error: 'match_not_found', message: 'Ese partido no está en tu historial.' });
      }
      const hadShare = Boolean(entry.shareId);
      delete entry.shareId;
      delete entry.sharedAt;
      if (hadShare) {
        try {
          await persistUsers();
        } catch (error) {
          console.error('[VIVET Auth] No se pudo desactivar el enlace de compartir:', error.message);
          return res.status(500).json({ error: 'server_error', message: 'No se pudo desactivar el enlace. Inténtalo de nuevo.' });
        }
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error('[VIVET Auth] No se pudo desactivar un enlace de compartir:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo desactivar el enlace. Inténtalo de nuevo.' });
    }
  });

  // Enlace público: cualquiera con el token puede ver esta repetición.
  app.get('/api/share/:shareId', async (req, res) => {
    try {
      const found = findSharedReplay(req.params.shareId);
      if (!found) {
        return res.status(404).json({ error: 'share_not_found', message: 'Este enlace ya no está disponible.' });
      }
      const file = path.join(matchDirectory(found.userKey), `${found.entry.id}.json.gz`);
      let stored;
      try {
        stored = await readStoredReplay(file);
      } catch (error) {
        if (error.code === 'ENOENT') {
          return res.status(404).json({ error: 'replay_not_stored', message: 'No se encontró la repetición de este enlace.' });
        }
        if (error?.supabaseLogged) {
          console.error('[VIVET Auth] No se pudo recuperar la repetición compartida desde Supabase:', error.message);
          return res.status(503).json({ error: 'replay_restore_failed', message: 'No se pudo recuperar la repetición compartida desde Supabase. Inténtalo de nuevo.' });
        }
        throw error;
      }
      try {
        await mapBackgrounds.hydrate(stored.viewer);
      } catch (error) {
        console.warn('[VIVET Auth] No se pudo recuperar el fondo del mapa compartido:', error.message);
      }
      return res.json({
        ok: true,
        match: publicMatchView(found.entry),
        report: stored.report,
        viewer: stored.viewer,
        file: stored.file,
        engine: stored.engine,
        engineVersion: stored.engineVersion,
        analysis: stored.analysis,
        totalMatches: stored.totalMatches
      });
    } catch (error) {
      console.error('[VIVET Auth] No se pudo abrir un replay compartido:', error);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo abrir la repetición compartida.' });
    }
  });

  return { recordMatch, findSharedReplay, publicMatchView, currentUser, mapBackgrounds };
}
