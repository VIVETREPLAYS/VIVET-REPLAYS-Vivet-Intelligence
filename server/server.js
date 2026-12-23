import fsSync from "node:fs";
import { restoreFromSupabase } from "./supabaseSync.js";
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { setupAuth } from './auth.js';
import { setupCommunity, COMMUNITY_SAVE_PATH } from './community.js';
import { engineEntry, readTeamIdentity } from './analysis.js';
import { ANALYSIS_WORKER_HEAP_MB, runAnalysisInWorker } from './analysis-runner.js';
import { getShareCard } from './shareCard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_FILE = 8 * 1024 * 1024;
// El respaldo .hbr2 corre en un proceso hijo y puede acercarse al límite de
// memoria de Render Free. Los archivos grandes deben analizarse en el navegador.
const MAX_HBR2_FALLBACK_FILE = Math.floor(1.5 * 1024 * 1024);
const CLIENT_SAVE_PATH = '/api/matches/save-client-analysis';
// El cliente ya compacta el visor; este límite protege al proceso principal.
const MAX_CLIENT_SAVE_BYTES = 80 * 1024 * 1024;
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
// Detrás de un proxy HTTPS (Render, Railway, Nginx...) la IP real y el protocolo llegan en X-Forwarded-*.
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'worker-src': ["'self'"],
      'style-src': ["'self'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
      // En local se sirve por HTTP; en producción el proxy ya ofrece HTTPS.
      'upgrade-insecure-requests': isProduction ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
const smallJson = express.json({ limit: '16kb' });
app.use((req, res, next) => {
  // Ambos guardados grandes tienen su propio parser con límite amplio.
  if (req.path === CLIENT_SAVE_PATH || req.path === COMMUNITY_SAVE_PATH) return next();
  return smallJson(req, res, next);
});
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(publicDir, { extensions: ['html'] }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE, files: 1 },
  fileFilter(_req, file, cb) {
    if (!/\.(hbr2|hbr)$/i.test(file.originalname)) return cb(new Error('Selecciona una repetición .hbr2 o .hbr.'));
    cb(null, true);
  }
});

// Render dispone de 512 MB: un solo análisis a la vez evita que dos análisis
// simultáneos agoten la memoria. El slot se libera cuando termina el worker.
let analysisInFlight = false;
function reserveAnalysisSlot(_req, res, next) {
  if (analysisInFlight) {
    return res.status(503).json({
      error: 'server_busy',
      message: 'Servidor ocupado analizando otro partido, intenta de nuevo en 5 segundos'
    });
  }
  analysisInFlight = true;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    analysisInFlight = false;
  };
  // Si el cliente corta la conexión durante un análisis, el proceso hijo
  // sigue vivo: no liberamos el slot hasta que ese worker termine. Si el
  // corte ocurre antes de arrancarlo (subida), sí se libera de inmediato.
  res.locals.releaseAnalysisSlot = release;
  res.locals.analysisRunning = false;
  res.once('finish', release);
  res.once('close', () => {
    if (!res.locals.analysisRunning) release();
  });
  next();
}

function matchSummaryFromReport(report) {
  return {
    filename: report.match.filename,
    redName: report.match.redName,
    blueName: report.match.blueName,
    customRedName: report.match.customRedName,
    customBlueName: report.match.customBlueName,
    redLogo: report.match.redLogo,
    blueLogo: report.match.blueLogo,
    redScore: report.match.redScore,
    blueScore: report.match.blueScore,
    duration: report.match.duration,
    part: report.match.part,
    goals: (report.events || []).length,
    mvpName: report.mvp?.name,
    mvpRating: report.mvp?.rating,
    leagueMode: report.match.mode === 'league',
    leagueEvents: report.league?.commandCount || 0
  };
}

const dataDir = process.env.VIVET_DATA_DIR ? path.resolve(process.env.VIVET_DATA_DIR) : path.join(root, 'data');
// La restauración se espera antes de montar la autenticación y de abrir el
// puerto: el servidor no atiende peticiones con una lista de cuentas incompleta.
try {
  await restoreFromSupabase(dataDir);
} catch (error) {
  console.error('[VIVET Replay Engine] No se pudo completar la restauración desde Supabase. El servidor no iniciará para evitar sobrescribir datos:', error.message);
  process.exit(1);
}
fsSync.mkdirSync(dataDir, { recursive: true });
const accounts = await setupAuth(app, { dataDir });
// La galería pública guarda repeticiones de invitados y de cuentas; sus rutas
// se registran antes del 404 general.
const community = await setupCommunity(app, {
  dataDir,
  currentUser: accounts.currentUser,
  mapBackgrounds: accounts.mapBackgrounds
});
const clientSaveJson = express.json({ limit: MAX_CLIENT_SAVE_BYTES });

// El navegador ya analizó el .hbr2. Este endpoint solo valida la sesión y
// guarda el resultado normalizado; no vuelve a analizar ni carga el archivo.
app.post(CLIENT_SAVE_PATH,
  (req, res, next) => {
    if (!accounts.currentUser(req)) {
      return res.status(401).json({ error: 'not_authenticated', message: 'Inicia sesión para guardar el partido.' });
    }
    next();
  },
  clientSaveJson,
  async (req, res) => {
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
      let matchSaved = false;
      try {
        matchSaved = await accounts.recordMatch(req, matchSummaryFromReport(report), {
          report,
          viewer,
          file: body.file,
          engine: body.engine,
          engineVersion: body.engineVersion,
          analysis: body.analysis,
          totalMatches: body.totalMatches
        });
      } catch (saveError) {
        console.error('[VIVET Replay Engine] No se pudo guardar el análisis del cliente:', saveError);
      }
      let communitySaved = false;
      try {
        communitySaved = await community.recordMatch(req, matchSummaryFromReport(report), {
          report,
          viewer,
          file: body.file,
          engine: body.engine,
          engineVersion: body.engineVersion,
          analysis: body.analysis,
          totalMatches: body.totalMatches
        });
      } catch (communityError) {
        console.error('[VIVET Replay Engine] No se pudo publicar el análisis del cliente en la comunidad:', communityError);
      }
      return res.json({ ok: true, matchSaved, communitySaved });
    } catch (err) {
      console.error('[VIVET Replay Engine] Error al guardar el análisis del cliente:', err);
      return res.status(500).json({ error: 'server_error', message: 'No se pudo guardar el partido.' });
    }
  }
);

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'VIVET Replay Engine', engineInstalled: existsSync(engineEntry) }));
app.post('/api/replays/analyze', reserveAnalysisSlot, (req, res) => {
  upload.single('file')(req, res, async error => {
    if (error) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'file_too_large',
          message: 'El archivo supera el límite permitido: 8 MB para .hbr y 1.5 MB para el respaldo .hbr2. Sube una repetición más corta.'
        });
      }
      return res.status(400).json({ error: 'upload_error', message: error.message });
    }
    try {
      if (!req.file) return res.status(400).json({ error: 'missing_file', message: 'Selecciona un archivo .hbr2 o .hbr.' });
      if (/\.hbr2$/i.test(req.file.originalname) && req.file.size > MAX_HBR2_FALLBACK_FILE) {
        return res.status(413).json({
          error: 'hbr2_fallback_too_large',
          message: 'El navegador no pudo analizar esta repetición .hbr2 y el servidor solo admite hasta 1.5 MB como respaldo. Actualiza el navegador o usa una repetición más corta.'
        });
      }
      const teamIdentity = readTeamIdentity(req.body);
      if (teamIdentity.invalidLogo) {
        return res.status(400).json({ error: 'invalid_team_logo', message: 'La imagen de equipo no es válida. Usa PNG, JPG o WebP de menos de 160 KB.' });
      }

      // El análisis (motor .hbr2 o lector .hbr) vive en un proceso hijo aislado.
      // Cuando termina, el hijo se cierra y libera su heap antes de responder.
      res.locals.analysisRunning = true;
      const payload = await runAnalysisInWorker({
        buffer: req.file.buffer,
        filename: req.file.originalname,
        size: req.file.size,
        teamIdentity,
        leagueMode: req.body?.leagueMode,
        lagTest: req.body?.lagTest
      });

      let matchSaved = false;
      let communitySaved = false;
      try {
        const report = payload.report;
        matchSaved = await accounts.recordMatch(req, matchSummaryFromReport(report), {
          report,
          viewer: payload.viewer,
          file: payload.file,
          engine: payload.engine,
          engineVersion: payload.engineVersion,
          analysis: payload.analysis,
          totalMatches: payload.totalMatches
        });
      } catch (saveError) {
        console.error(`[VIVET Replay Engine] No se pudo guardar el partido (${payload.file?.format || 'replay'}):`, saveError);
      }
      try {
        communitySaved = await community.recordMatch(req, matchSummaryFromReport(payload.report), {
          report: payload.report,
          viewer: payload.viewer,
          file: payload.file,
          engine: payload.engine,
          engineVersion: payload.engineVersion,
          analysis: payload.analysis,
          totalMatches: payload.totalMatches
        });
      } catch (communityError) {
        console.error(`[VIVET Replay Engine] No se pudo publicar el partido en la comunidad (${payload.file?.format || 'replay'}):`, communityError);
      }

      return res.json({ ...payload, matchSaved, communitySaved });
    } catch (err) {
      console.error('[VIVET Replay Engine]', err);
      const messages = {
        unsupported_version: `Versión HBR2 ${err.version || ''} no compatible con este motor.`,
        corrupt_replay: 'El archivo está dañado o no se pudo reconstruir.',
        replay_too_long: 'La repetición supera el límite de duración configurado.',
        replay_too_large: 'El archivo se expande demasiado al analizarse y supera el límite de memoria.',
        legacy_engine_unavailable: 'El lector de replays .hbr no está compilado en este servidor. Ejecuta "npm run setup:engine" (necesita un compilador C y zlib) para habilitarlo.',
        legacy_timeout: 'El análisis del replay .hbr tardó demasiado. Prueba con un archivo más corto.',
        legacy_replay_too_large: 'El replay .hbr es demasiado largo para reconstruir el visor en una sola página.',
        not_a_replay: 'El archivo no es una repetición HBR2 o HBR válida.',
        analysis_out_of_memory: `La repetición necesita más de ${ANALYSIS_WORKER_HEAP_MB} MB para analizarse. Prueba con un archivo más corto.`,
        analysis_worker_failed: 'El proceso de análisis terminó de forma inesperada. Inténtalo de nuevo o prueba con un archivo más corto.',
        analysis_timeout: 'El análisis tardó demasiado. Prueba con una repetición más corta.'
      };
      res.status(err.status || 422).json({ error: err.code || 'analysis_failed', message: messages[err.code] || err.message || 'No se pudo analizar la repetición.' });
    } finally {
      res.locals.analysisRunning = false;
      res.locals.releaseAnalysisSlot?.();
    }
  });
});

// ---- Página pública de un replay compartido (/r/<token>) ----
// Discord y otras redes leen estas etiquetas al previsualizar el enlace.
const SHARE_ID_RE = /^[0-9a-f]{32}$/i;
const shareCardBase = (() => {
  try {
    return readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  } catch {
    return '<!doctype html><html><head></head><body></body></html>';
  }
})();
// Respaldo estático mínimo si el módulo nativo no puede cargar la tarjeta.
const shareCardFallback = (() => {
  try {
    return readFileSync(path.join(publicDir, 'assets', 'vivet-share-card.png'));
  } catch {
    return null;
  }
})();

function escapeShareText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateShare(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  } catch {
    return '';
  }
}

app.get('/r/:shareId/card.png', async (req, res) => {
  const shareId = String(req.params.shareId || '').toLowerCase();
  const found = SHARE_ID_RE.test(shareId) ? accounts.findSharedReplay(shareId) : null;
  if (!found) {
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('text').send('Tarjeta no disponible.');
  }
  try {
    const png = await getShareCard(found.entry, shareId);
    res.set('Cache-Control', 'public, max-age=86400');
    res.type('png').send(png);
  } catch (error) {
    console.error('[VIVET Share Card] No se pudo generar la tarjeta dinámica:', error);
    if (shareCardFallback) {
      res.set('Cache-Control', 'public, max-age=300');
      return res.type('png').send(shareCardFallback);
    }
    res.set('Cache-Control', 'no-store');
    res.status(500).type('text').send('No se pudo generar la tarjeta.');
  }
});

app.get('/r/:shareId', (req, res) => {
  const shareId = String(req.params.shareId || '').toLowerCase();
  const found = SHARE_ID_RE.test(shareId) ? accounts.findSharedReplay(shareId) : null;
  if (!found) {
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>VIVET REPLAYS</title><p style="font-family:sans-serif;padding:40px">Este enlace de repetición no está disponible.</p>');
  }
  const entry = found.entry;
  const proto = req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  const base = `${proto}://${host}`;
  const title = `${entry.redName} ${entry.redScore}–${entry.blueScore} ${entry.blueName} · VIVET REPLAYS`;
  const description = `${entry.filename} · ${entry.goals} goles${entry.mvpName ? ` · MVP: ${entry.mvpName}` : ''}${entry.analyzedAt ? ` · ${formatDateShare(entry.analyzedAt)}` : ''}`;
  const url = `${base}/r/${shareId}`;
  const image = `${base}/r/${shareId}/card.png`;
  const imageAlt = `${entry.redName} ${entry.redScore} - ${entry.blueScore} ${entry.blueName} · VIVET REPLAYS`;

  let html = shareCardBase;
  html = html.replace('<title>VIVET REPLAYS | Inteligencia de repeticiones</title>', `<title>${escapeShareText(title)}</title>`);
  html = html.replace('<meta name="theme-color" content="#050d19">', '<meta name="theme-color" content="#e8bf6a">');
  const head = [
    '<meta property="og:title" content="' + escapeShareText(title) + '">',
    '<meta property="og:description" content="' + escapeShareText(description) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:url" content="' + escapeShareText(url) + '">',
    '<meta property="og:image" content="' + escapeShareText(image) + '">',
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="' + escapeShareText(imageAlt) + '">',
    '<meta property="og:site_name" content="VIVET REPLAYS">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeShareText(title) + '">',
    '<meta name="twitter:description" content="' + escapeShareText(description) + '">',
    '<meta name="twitter:image" content="' + escapeShareText(image) + '">',
    '<meta name="twitter:image:alt" content="' + escapeShareText(imageAlt) + '">',
    '<meta name="vivet-share" content="' + escapeShareText(shareId) + '">'
  ].join('\n  ');
  html = html.replace('</head>', `  ${head}\n</head>`);
  html = html.replace('</body>', '<script src="/share-boot.js" defer></scr' + 'ipt>\n</body>');
  res.set('Cache-Control', 'no-store');
  res.type('html').send(html);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Ruta no encontrada.' });
});

app.use((err, req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    if (req.path === CLIENT_SAVE_PATH) {
      return res.status(413).json({
        error: 'client_result_too_large',
        message: 'El resultado es demasiado grande para guardarlo en Mis Partidos.'
      });
    }
    if (req.path === COMMUNITY_SAVE_PATH) {
      return res.status(413).json({
        error: 'community_result_too_large',
        message: 'El resultado es demasiado grande para publicarlo en Partidos de la Comunidad.'
      });
    }
    return res.status(413).json({ error: 'payload_too_large', message: 'La petición es demasiado grande.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid_json', message: 'El cuerpo de la petición no es JSON válido.' });
  }
  console.error(err);
  res.status(500).json({ error: 'server_error', message: 'Error interno del servidor.' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`VIVET REPLAYS listo en http://localhost:${PORT}${isProduction ? ' (producción)' : ''}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
