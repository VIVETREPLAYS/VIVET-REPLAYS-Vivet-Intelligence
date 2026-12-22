// Identidad de equipos compartida por el servidor y el navegador.
// Este módulo no usa APIs de Node (Buffer, fs, etc.) para poder ejecutarse
// dentro del Web Worker que analiza los .hbr2 en la PC del usuario.

const MAX_TEAM_NAME = 28;
const MAX_LOGO_BYTES = 160 * 1024;
const MAX_LOGO_CHARS = Math.ceil(MAX_LOGO_BYTES * 4 / 3) + 80;
export const DEFAULT_TEAM_NAMES = { red: 'EQUIPO ROJO', blue: 'EQUIPO AZUL' };

export function cleanTeamName(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(normalized).slice(0, MAX_TEAM_NAME).join('').trim();
}

function decodeBase64(value) {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function asciiSlice(bytes, start, end) {
  let text = '';
  for (let i = start; i < end; i += 1) text += String.fromCharCode(bytes[i]);
  return text;
}

export function cleanTeamLogo(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const compact = value.trim();
  if (!compact) return '';
  if (compact.length > MAX_LOGO_CHARS) return null;
  const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(compact);
  if (!match) return null;
  const bytes = decodeBase64(match[2]);
  if (!bytes || !bytes.length || bytes.length > MAX_LOGO_BYTES) return null;
  const isPng = bytes.length > 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes.length > 3
    && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes.length > 12
    && asciiSlice(bytes, 0, 4) === 'RIFF'
    && asciiSlice(bytes, 8, 12) === 'WEBP';
  const type = isPng ? 'png' : isJpeg ? 'jpeg' : isWebp ? 'webp' : '';
  if (!type) return null;
  return `data:image/${type};base64,${match[2]}`;
}

export function readTeamIdentity(body = {}) {
  const redName = cleanTeamName(body.redName);
  const blueName = cleanTeamName(body.blueName);
  const redLogo = cleanTeamLogo(body.redLogo);
  const blueLogo = cleanTeamLogo(body.blueLogo);
  return {
    redName,
    blueName,
    redLogo,
    blueLogo,
    customRedName: Boolean(redName),
    customBlueName: Boolean(blueName),
    invalidLogo: redLogo === null || blueLogo === null
  };
}

export function applyTeamIdentity(report, identity) {
  if (!report?.match) return report;
  report.match.redName = identity.redName || DEFAULT_TEAM_NAMES.red;
  report.match.blueName = identity.blueName || DEFAULT_TEAM_NAMES.blue;
  report.match.customRedName = identity.customRedName;
  report.match.customBlueName = identity.customBlueName;
  report.match.redLogo = identity.redLogo || '';
  report.match.blueLogo = identity.blueLogo || '';
  return report;
}
