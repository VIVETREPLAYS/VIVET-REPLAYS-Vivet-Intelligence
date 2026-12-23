// Tarjeta social dinámica para los enlaces públicos /r/<token>.
// El render se carga solo cuando alguien pide una tarjeta y reutiliza un
// caché pequeño en memoria + disco temporal para no cargar Render Free.

import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_DIR = path.join(__dirname, 'assets', 'fonts');
const CACHE_DIR = path.join(os.tmpdir(), 'vivet-replay-cards');
const CACHE_VERSION = 'share-card-v2';
const MEMORY_CACHE_ENTRIES = 8;
const MEMORY_CACHE_BYTES = 12 * 1024 * 1024;
const DISK_CACHE_ENTRIES = 64;
const DISK_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 630;

const COLORS = {
  white: '#f4f7fb',
  muted: '#95adc2',
  gold: '#e8bf6a',
  goldLight: '#ffe7a6',
  red: '#ff5965',
  blue: '#3fc1f3'
};

const DEFAULT_NAMES = {
  red: { fallback: 'Equipo Rojo', placeholder: 'EQUIPO ROJO' },
  blue: { fallback: 'Equipo Azul', placeholder: 'EQUIPO AZUL' }
};

const TAU = Math.PI * 2;
const memoryCache = new Map();
let memoryCacheBytes = 0;
const inFlight = new Map();
let canvasKitPromise = null;
let diskWriteCount = 0;

function rgba(hex, alpha) {
  const value = String(hex || '').replace('#', '');
  const full = value.length === 3 ? value.split('').map(ch => ch + ch).join('') : value;
  const number = Number.parseInt(full, 16);
  if (!Number.isFinite(number)) return `rgba(255,255,255,${alpha})`;
  return `rgba(${(number >> 16) & 255},${(number >> 8) & 255},${number & 255},${alpha})`;
}

function clampInt(value, fallback = 0, max = 999) {
  const number = Math.trunc(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(max, number));
}

function safeText(value, fallback = '', max = 80) {
  return typeof value === 'string' && value.trim()
    ? value.trim().replace(/\s+/g, ' ').slice(0, max)
    : fallback;
}

function teamDisplayName(entry, side) {
  const key = side === 'red' ? 'red' : 'blue';
  const raw = safeText(key === 'red' ? entry?.redName : entry?.blueName, '', 64);
  const customFlag = key === 'red' ? entry?.customRedName : entry?.customBlueName;
  const rawUpper = raw.toLocaleUpperCase('es').replace(/\s+/g, ' ').trim();
  const placeholder = DEFAULT_NAMES[key].placeholder;
  const isLegacyCustom = customFlag === undefined && rawUpper && rawUpper !== placeholder;
  const custom = customFlag === true || isLegacyCustom;
  return custom && raw ? raw : DEFAULT_NAMES[key].fallback;
}

function safeLogo(value) {
  if (typeof value !== 'string') return '';
  const compact = value.trim();
  if (!compact || compact.length > 230 * 1024) return '';
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(compact) ? compact : '';
}

function formatDuration(seconds) {
  const total = clampInt(seconds, 0, 359999);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${minutes}:${String(secs).padStart(2, '0')}`;
}

function buildCardData(entry, shareId) {
  return {
    shareId: String(shareId || '').toLowerCase(),
    redName: teamDisplayName(entry, 'red'),
    blueName: teamDisplayName(entry, 'blue'),
    redLogo: safeLogo(entry?.redLogo),
    blueLogo: safeLogo(entry?.blueLogo),
    redScore: clampInt(entry?.redScore, 0),
    blueScore: clampInt(entry?.blueScore, 0),
    mvpName: safeText(entry?.mvpName, '—', 48),
    duration: clampInt(entry?.duration, 0, 359999)
  };
}

function cacheKey(data) {
  const hash = crypto.createHash('sha256');
  hash.update(CACHE_VERSION);
  hash.update('\0');
  hash.update(JSON.stringify(data));
  return hash.digest('hex');
}

function readMemoryCache(key) {
  const value = memoryCache.get(key);
  if (value) {
    memoryCache.delete(key);
    memoryCache.set(key, value);
  }
  return value || null;
}

function writeMemoryCache(key, buffer) {
  if (!buffer || buffer.length > MEMORY_CACHE_BYTES) return;
  const previous = memoryCache.get(key);
  if (previous) {
    memoryCacheBytes -= previous.length;
    memoryCache.delete(key);
  }
  memoryCache.set(key, buffer);
  memoryCacheBytes += buffer.length;
  while (memoryCache.size > MEMORY_CACHE_ENTRIES || memoryCacheBytes > MEMORY_CACHE_BYTES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = memoryCache.get(oldestKey);
    memoryCache.delete(oldestKey);
    memoryCacheBytes -= oldest?.length || 0;
  }
}

function isPng(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 24
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
}

async function pruneDiskCache() {
  try {
    const entries = await fs.readdir(CACHE_DIR, { withFileTypes: true });
    const cards = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.png')) continue;
      const file = path.join(CACHE_DIR, entry.name);
      try {
        const stats = await fs.stat(file);
        cards.push({ file, mtime: stats.mtimeMs });
      } catch {
        // El archivo pudo borrarse mientras se revisaba; no es relevante.
      }
    }
    cards.sort((a, b) => b.mtime - a.mtime);
    const now = Date.now();
    await Promise.all(cards.map((item, index) => {
      const tooOld = now - item.mtime > DISK_CACHE_MAX_AGE_MS;
      if (index < DISK_CACHE_ENTRIES && !tooOld) return null;
      return fs.unlink(item.file).catch(() => {});
    }));
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('[VIVET Share Card] No se pudo podar la caché temporal:', error.message);
    }
  }
}

async function loadCanvasKit() {
  if (!canvasKitPromise) {
    canvasKitPromise = import('@napi-rs/canvas').then(canvas => {
      try {
        canvas.GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Orbitron.ttf'), 'VivetOrbitron', { weight: 800 });
        canvas.GlobalFonts.registerFromPath(path.join(FONT_DIR, 'BarlowCondensed-Bold.ttf'), 'VivetBarlow', { weight: 700 });
      } catch (error) {
        console.warn('[VIVET Share Card] No se pudieron registrar las fuentes de marca; se usarán las del sistema:', error.message);
      }
      return canvas;
    }).catch(error => {
      canvasKitPromise = null;
      throw error;
    });
  }
  return canvasKitPromise;
}

function fontSpec(size, weight = 700, family = 'VivetBarlow') {
  return `${weight} ${size}px "${family}", "DejaVu Sans", "Helvetica Neue", Arial, sans-serif`;
}

function setFont(ctx, size, weight = 700, family = 'VivetBarlow') {
  ctx.font = fontSpec(size, weight, family);
}

function measureTracked(ctx, text, tracking) {
  const chars = Array.from(String(text ?? ''));
  let width = 0;
  for (const char of chars) width += ctx.measureText(char).width + tracking;
  return Math.max(0, width - (chars.length ? tracking : 0));
}

function drawTrackedText(ctx, text, x, y, {
  size = 12,
  weight = 800,
  family = 'VivetOrbitron',
  color = COLORS.white,
  tracking = 1.8,
  align = 'left',
  shadow = null
} = {}) {
  setFont(ctx, size, weight, family);
  const chars = Array.from(String(text ?? ''));
  const width = measureTracked(ctx, chars.join(''), tracking);
  let cursor = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (shadow) {
    ctx.shadowColor = shadow.color || 'rgba(0,0,0,.6)';
    ctx.shadowBlur = shadow.blur ?? 12;
    ctx.shadowOffsetY = shadow.offsetY ?? 3;
  }
  for (const char of chars) {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + tracking;
  }
  ctx.restore();
  return width;
}

function fitFontSize(ctx, text, maxWidth, {
  start = 56,
  min = 24,
  weight = 700,
  family = 'VivetBarlow',
  tracking = 0
} = {}) {
  let size = start;
  while (size > min) {
    setFont(ctx, size, weight, family);
    const width = tracking ? measureTracked(ctx, text, tracking) : ctx.measureText(text).width;
    if (width <= maxWidth) break;
    size -= 2;
  }
  setFont(ctx, size, weight, family);
  return size;
}

function truncateToWidth(ctx, text, maxWidth) {
  const source = String(text ?? '');
  if (ctx.measureText(source).width <= maxWidth) return source;
  const chars = Array.from(source);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('').trimEnd()}…`;
    if (ctx.measureText(candidate).width <= maxWidth) return candidate;
  }
  return '…';
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawBackdrop(ctx) {
  const background = ctx.createLinearGradient(0, 0, 0, SHARE_CARD_HEIGHT);
  background.addColorStop(0, '#071827');
  background.addColorStop(0.48, '#04101c');
  background.addColorStop(1, '#02070e');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  const redGlow = ctx.createRadialGradient(80, 225, 15, 80, 225, 520);
  redGlow.addColorStop(0, 'rgba(255,89,101,.22)');
  redGlow.addColorStop(.45, 'rgba(255,89,101,.07)');
  redGlow.addColorStop(1, 'rgba(255,89,101,0)');
  ctx.fillStyle = redGlow;
  ctx.fillRect(0, 0, 680, SHARE_CARD_HEIGHT);

  const blueGlow = ctx.createRadialGradient(1120, 225, 15, 1120, 225, 520);
  blueGlow.addColorStop(0, 'rgba(63,193,243,.24)');
  blueGlow.addColorStop(.45, 'rgba(63,193,243,.08)');
  blueGlow.addColorStop(1, 'rgba(63,193,243,0)');
  ctx.fillStyle = blueGlow;
  ctx.fillRect(520, 0, 680, SHARE_CARD_HEIGHT);

  const goldGlow = ctx.createRadialGradient(600, -90, 20, 600, -90, 480);
  goldGlow.addColorStop(0, 'rgba(232,191,106,.18)');
  goldGlow.addColorStop(.55, 'rgba(232,191,106,.05)');
  goldGlow.addColorStop(1, 'rgba(232,191,106,0)');
  ctx.fillStyle = goldGlow;
  ctx.fillRect(250, 0, 700, 370);

  ctx.save();
  ctx.strokeStyle = 'rgba(173,207,235,.045)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= SHARE_CARD_WIDTH; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x + .5, 0);
    ctx.lineTo(x + .5, SHARE_CARD_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= SHARE_CARD_HEIGHT; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y + .5);
    ctx.lineTo(SHARE_CARD_WIDTH, y + .5);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(220,237,252,.065)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(600, 268, 192, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(600, 76);
  ctx.lineTo(600, 520);
  ctx.stroke();
  ctx.restore();

  const vignette = ctx.createRadialGradient(600, 315, 160, 600, 315, 760);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(.72, 'rgba(0,0,0,.16)');
  vignette.addColorStop(1, 'rgba(0,0,0,.58)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);
}

function drawFrame(ctx) {
  ctx.save();
  roundedRectPath(ctx, 29, 27, 1142, 576, 22);
  ctx.strokeStyle = 'rgba(232,191,106,.19)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232,191,106,.74)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(29, 92);
  ctx.lineTo(29, 49);
  ctx.quadraticCurveTo(29, 27, 51, 27);
  ctx.lineTo(92, 27);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(63,193,243,.58)';
  ctx.beginPath();
  ctx.moveTo(1171, 538);
  ctx.lineTo(1171, 581);
  ctx.quadraticCurveTo(1171, 603, 1149, 603);
  ctx.lineTo(1108, 603);
  ctx.stroke();
  ctx.restore();
}

function drawHeader(ctx, data) {
  const markGradient = ctx.createLinearGradient(58, 41, 106, 89);
  markGradient.addColorStop(0, '#1d3b53');
  markGradient.addColorStop(1, '#07121f');
  ctx.save();
  roundedRectPath(ctx, 58, 41, 48, 48, 14);
  ctx.fillStyle = markGradient;
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,191,106,.72)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const vGradient = ctx.createLinearGradient(0, 50, 0, 83);
  vGradient.addColorStop(0, COLORS.goldLight);
  vGradient.addColorStop(1, '#b88437');
  setFont(ctx, 28, 800, 'VivetOrbitron');
  ctx.fillStyle = vGradient;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('V', 82, 65);
  ctx.restore();

  drawTrackedText(ctx, 'VIVET REPLAYS', 122, 63, {
    size: 24,
    color: COLORS.white,
    tracking: 2.4,
    shadow: { color: 'rgba(0,0,0,.45)', blur: 10, offsetY: 3 }
  });
  drawTrackedText(ctx, 'VIVET INTELLIGENCE', 122, 84, {
    size: 9,
    color: rgba(COLORS.gold, .86),
    tracking: 2.5
  });

  drawTrackedText(ctx, 'FICHA DEL PARTIDO', 1142, 62, {
    size: 11,
    color: rgba(COLORS.gold, .9),
    tracking: 2.1,
    align: 'right'
  });
  drawTrackedText(ctx, `DURACIÓN · ${formatDuration(data.duration)}`, 1142, 84, {
    size: 11,
    color: 'rgba(235,243,251,.86)',
    tracking: 1.6,
    align: 'right'
  });

  const line = ctx.createLinearGradient(58, 0, 1142, 0);
  line.addColorStop(0, 'rgba(232,191,106,0)');
  line.addColorStop(.16, 'rgba(232,191,106,.40)');
  line.addColorStop(.5, 'rgba(232,191,106,.20)');
  line.addColorStop(.84, 'rgba(63,193,243,.38)');
  line.addColorStop(1, 'rgba(63,193,243,0)');
  ctx.save();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(58, 105.5);
  ctx.lineTo(1142, 105.5);
  ctx.stroke();
  ctx.restore();
}

function drawDefaultShield(ctx, cx, cy) {
  const halfWidth = 38;
  const top = cy - 47;
  const height = 96;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx + halfWidth, top + height * .11);
  ctx.lineTo(cx + halfWidth, top + height * .48);
  ctx.bezierCurveTo(cx + halfWidth, top + height * .72, cx + halfWidth * .46, top + height * .9, cx, top + height);
  ctx.bezierCurveTo(cx - halfWidth * .46, top + height * .9, cx - halfWidth, top + height * .72, cx - halfWidth, top + height * .48);
  ctx.lineTo(cx - halfWidth, top + height * .11);
  ctx.closePath();

  const shield = ctx.createLinearGradient(cx, top, cx, top + height);
  shield.addColorStop(0, '#1c3a54');
  shield.addColorStop(1, '#06121f');
  ctx.fillStyle = shield;
  ctx.fill();
  ctx.strokeStyle = rgba(COLORS.gold, .9);
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,.11)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const monogram = ctx.createLinearGradient(0, cy - 36, 0, cy + 30);
  monogram.addColorStop(0, COLORS.goldLight);
  monogram.addColorStop(1, '#b88437');
  setFont(ctx, 66, 800, 'VivetOrbitron');
  ctx.fillStyle = monogram;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('V', cx, cy + 4);
}

function drawCrest(ctx, { cx, cy, radius, color, image }) {
  const glow = ctx.createRadialGradient(cx, cy, radius * .9, cx, cy, radius + 64);
  glow.addColorStop(0, rgba(color, .33));
  glow.addColorStop(.5, rgba(color, .11));
  glow.addColorStop(1, rgba(color, 0));
  ctx.save();
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 64, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, TAU);
  ctx.fillStyle = '#06101c';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  ctx.clip();

  const badge = ctx.createRadialGradient(cx - radius * .3, cy - radius * .4, 4, cx, cy, radius * 1.15);
  badge.addColorStop(0, '#17324b');
  badge.addColorStop(1, '#050d19');
  ctx.fillStyle = badge;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  if (image) {
    // Equivalente a object-fit: cover / preserveAspectRatio="xMidYMid slice".
    // El sobreencuadre mínimo permite elevar ligeramente la foto sin dejar
    // descubierto el borde inferior del marco circular.
    const frameSize = radius * 2;
    const coverScale = Math.max(frameSize / image.width, frameSize / image.height);
    const scale = coverScale * 1.08;
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const lift = radius * 0.06;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, cx - drawWidth / 2, cy - drawHeight / 2 - lift, drawWidth, drawHeight);

    const shade = ctx.createRadialGradient(cx, cy - radius * .1, radius * .2, cx, cy, radius);
    shade.addColorStop(0, 'rgba(255,255,255,.03)');
    shade.addColorStop(.68, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,.44)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    drawDefaultShield(ctx, cx, cy);
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 11, 0, TAU);
  ctx.strokeStyle = rgba(color, .35);
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 2, 0, TAU);
  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, TAU);
  ctx.strokeStyle = color;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 6, 0, TAU);
  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, Math.PI * 1.12, Math.PI * 1.88);
  ctx.strokeStyle = 'rgba(255,236,181,.72)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawTeam(ctx, { side, cx, name, color, image }) {
  drawTrackedText(ctx, side === 'red' ? 'ROJO' : 'AZUL', cx, 151, {
    size: 10,
    color: rgba(color, .9),
    tracking: 3,
    align: 'center'
  });
  drawCrest(ctx, { cx, cy: 265, radius: 82, color, image });

  setFont(ctx, 56, 700, 'VivetBarlow');
  fitFontSize(ctx, name, 338, { start: 56, min: 28, weight: 700, family: 'VivetBarlow' });
  const label = truncateToWidth(ctx, name, 338);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.white;
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillText(label, cx, 407);
  const textWidth = ctx.measureText(label).width;
  ctx.restore();

  const lineWidth = Math.max(62, Math.min(126, textWidth * .32));
  const underline = ctx.createLinearGradient(cx - lineWidth / 2, 0, cx + lineWidth / 2, 0);
  underline.addColorStop(0, rgba(color, 0));
  underline.addColorStop(.5, rgba(color, .95));
  underline.addColorStop(1, rgba(color, 0));
  ctx.save();
  ctx.strokeStyle = underline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - lineWidth / 2, 427);
  ctx.lineTo(cx + lineWidth / 2, 427);
  ctx.stroke();
  ctx.restore();
}

function drawScore(ctx, data) {
  const red = String(data.redScore);
  const blue = String(data.blueScore);
  let size = 184;
  let widths = null;
  while (size > 110) {
    setFont(ctx, size, 700, 'VivetBarlow');
    widths = [
      ctx.measureText(red).width,
      ctx.measureText('-').width,
      ctx.measureText(blue).width
    ];
    if (widths[0] + widths[1] + widths[2] + 36 <= 360) break;
    size -= 4;
  }
  setFont(ctx, size, 700, 'VivetBarlow');
  widths = [
    ctx.measureText(red).width,
    ctx.measureText('-').width,
    ctx.measureText(blue).width
  ];
  const gap = 18;
  const total = widths[0] + widths[1] + widths[2] + gap * 2;
  let cursor = 600 - total / 2;
  const baseline = 319;

  const redFill = ctx.createLinearGradient(0, 188, 0, 324);
  redFill.addColorStop(0, '#ffe0e3');
  redFill.addColorStop(.4, '#ffa3aa');
  redFill.addColorStop(1, '#ff4f5d');
  const blueFill = ctx.createLinearGradient(0, 188, 0, 324);
  blueFill.addColorStop(0, '#e0f7ff');
  blueFill.addColorStop(.4, '#8fdcff');
  blueFill.addColorStop(1, '#31b5ed');

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,.62)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 9;

  ctx.fillStyle = redFill;
  ctx.fillText(red, cursor, baseline);
  cursor += widths[0] + gap;

  ctx.fillStyle = COLORS.gold;
  ctx.fillText('-', cursor, baseline);
  cursor += widths[1] + gap;

  ctx.fillStyle = blueFill;
  ctx.fillText(blue, cursor, baseline);
  ctx.restore();

  drawTrackedText(ctx, 'MARCADOR FINAL', 600, 366, {
    size: 11,
    color: rgba(COLORS.gold, .88),
    tracking: 2.8,
    align: 'center'
  });
}

function drawMvp(ctx, mvpName) {
  const rawName = safeText(mvpName, '—', 48);
  let nameSize = 30;
  setFont(ctx, nameSize, 700, 'VivetBarlow');
  while (nameSize > 20 && ctx.measureText(rawName).width > 300) {
    nameSize -= 2;
    setFont(ctx, nameSize, 700, 'VivetBarlow');
  }
  const name = truncateToWidth(ctx, rawName, 300);
  const nameWidth = ctx.measureText(name).width;

  setFont(ctx, 13, 800, 'VivetOrbitron');
  const label = 'MVP';
  const labelWidth = measureTracked(ctx, label, 2);

  const paddingX = 21;
  const iconSize = 10;
  const iconGap = 11;
  const labelGap = 14;
  const pillWidth = Math.min(580, Math.max(248, paddingX * 2 + iconSize + iconGap + labelWidth + labelGap + nameWidth));
  const pillHeight = 50;
  const pillX = 600 - pillWidth / 2;
  const pillY = 401;

  const pillFill = ctx.createLinearGradient(pillX, pillY, pillX + pillWidth, pillY + pillHeight);
  pillFill.addColorStop(0, 'rgba(232,191,106,.14)');
  pillFill.addColorStop(.55, 'rgba(232,191,106,.055)');
  pillFill.addColorStop(1, 'rgba(63,193,243,.09)');
  ctx.save();
  roundedRectPath(ctx, pillX, pillY, pillWidth, pillHeight, 16);
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,191,106,.36)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(pillX + paddingX + iconSize / 2, pillY + pillHeight / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(-iconSize / 2, -iconSize / 2, iconSize, iconSize);
  ctx.restore();

  const labelX = pillX + paddingX + iconSize + iconGap;
  drawTrackedText(ctx, label, labelX, pillY + pillHeight / 2 + 4, {
    size: 13,
    color: COLORS.goldLight,
    tracking: 2
  });

  ctx.save();
  setFont(ctx, nameSize, 700, 'VivetBarlow');
  ctx.fillStyle = COLORS.white;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, labelX + labelWidth + labelGap, pillY + pillHeight / 2 + 1);
  ctx.restore();
}

function drawFooter(ctx) {
  const line = ctx.createLinearGradient(58, 0, 1142, 0);
  line.addColorStop(0, 'rgba(232,191,106,0)');
  line.addColorStop(.2, 'rgba(232,191,106,.20)');
  line.addColorStop(.8, 'rgba(63,193,243,.18)');
  line.addColorStop(1, 'rgba(63,193,243,0)');
  ctx.save();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(58, 532.5);
  ctx.lineTo(1142, 532.5);
  ctx.stroke();
  ctx.restore();

  drawTrackedText(ctx, 'VIVET REPLAYS · Vivet Intelligence', 600, 575, {
    size: 11,
    color: rgba(COLORS.gold, .84),
    tracking: 2.15,
    align: 'center'
  });
}

async function loadLogo(loadImage, dataUrl) {
  if (!dataUrl) return null;
  try {
    const match = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl);
    if (!match) return null;
    const image = await loadImage(Buffer.from(match[2], 'base64'));
    if (!image?.width || !image?.height) return null;
    if (image.width > 4096 || image.height > 4096) return null;
    return image;
  } catch (error) {
    console.warn('[VIVET Share Card] No se pudo cargar un escudo; se usará el escudo VIVET:', error.message);
    return null;
  }
}

async function renderCard(data) {
  const { createCanvas, loadImage } = await loadCanvasKit();
  const canvas = createCanvas(SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.textBaseline = 'alphabetic';

  const [redImage, blueImage] = await Promise.all([
    loadLogo(loadImage, data.redLogo),
    loadLogo(loadImage, data.blueLogo)
  ]);

  drawBackdrop(ctx);
  drawFrame(ctx);
  drawHeader(ctx, data);
  drawTeam(ctx, { side: 'red', cx: 214, name: data.redName, color: COLORS.red, image: redImage });
  drawTeam(ctx, { side: 'blue', cx: 986, name: data.blueName, color: COLORS.blue, image: blueImage });
  drawScore(ctx, data);
  drawMvp(ctx, data.mvpName);
  drawFooter(ctx);

  return canvas.toBuffer('image/png');
}

async function loadOrRenderCard(data, key) {
  const file = path.join(CACHE_DIR, `${key}.png`);
  try {
    const cached = await fs.readFile(file);
    if (isPng(cached)) return cached;
    await fs.unlink(file).catch(() => {});
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('[VIVET Share Card] No se pudo leer la tarjeta temporal:', error.message);
    }
  }

  const buffer = await renderCard(data);
  if (!isPng(buffer)) throw new Error('El renderizador no devolvió un PNG válido.');

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temporary, buffer, { mode: 0o600 });
    await fs.rename(temporary, file);
    diskWriteCount += 1;
    if (diskWriteCount % 20 === 0) void pruneDiskCache();
  } catch (error) {
    console.warn('[VIVET Share Card] No se pudo guardar la tarjeta en la caché temporal:', error.message);
  }
  return buffer;
}

/**
 * Devuelve el PNG de la tarjeta para una repetición compartida.
 * La generación se comparte si llegan varias peticiones simultáneas del mismo
 * partido y se guarda en una caché LRU pequeña + disco temporal.
 */
export async function getShareCard(entry, shareId) {
  const data = buildCardData(entry, shareId);
  const key = cacheKey(data);

  const memory = readMemoryCache(key);
  if (memory) return memory;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const task = loadOrRenderCard(data, key)
    .then(buffer => {
      writeMemoryCache(key, buffer);
      return buffer;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, task);
  return task;
}

// Expuesto para pruebas locales del generador.
export const __shareCardInternals = { buildCardData, cacheKey, renderCard };
