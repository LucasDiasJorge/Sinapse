// Cor de destaque e papel de parede do Windows, lidos do registro do usuário para o tema da extensão seguir o sistema.
// Não dependem do workspace: funcionam mesmo sem config.json válido.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ACCENT_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent';
const DESKTOP_KEY = 'HKCU\\Control Panel\\Desktop';
const WALLPAPERS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Wallpapers';
const COLORS_KEY = 'HKCU\\Control Panel\\Colors';
const NONE = Object.freeze({ accent: null, palette: [] });
// Múltiplo de 3 (os blocos em base64 se concatenam) e com folga para o limite de 1 MB da mensagem.
const WALLPAPER_CHUNK = 510 * 1024;
const MAX_WALLPAPER_BYTES = 40 * 1024 * 1024;
const SIGNATURES = [
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['image/bmp', [0x42, 0x4d]],
];

const hex = (red, green, blue) => `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

/**
 * Saída do "reg query" da chave Accent → { accent, palette } em #rrggbb, ou null sem cor de destaque.
 * AccentPalette tem 8 cores RGBA; as 7 primeiras vão do tom mais claro ao mais escuro, com a cor escolhida no meio
 * (índice 3). AccentColorMenu (0xAABBGGRR) é a mesma cor, para quando a paleta não existe.
 */
export function parseAccent(output) {
  const value = (name) => String(output || '').match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(\\S+)`, 'mi'))?.[1] ?? '';
  const raw = value('AccentPalette');
  const palette = /^[0-9a-f]{64}$/i.test(raw) ? Array.from({ length: 7 }, (_, index) => `#${raw.slice(index * 8, index * 8 + 6).toLowerCase()}`) : [];
  const menu = value('AccentColorMenu');
  let accent = palette[3] ?? null;
  if (!accent && /^0x[0-9a-f]{1,8}$/i.test(menu)) {
    const abgr = Number.parseInt(menu, 16);
    accent = hex(abgr & 0xff, (abgr >>> 8) & 0xff, (abgr >>> 16) & 0xff);
  }
  return accent ? { accent, palette } : null;
}

export function readSystemAccent() {
  if (process.platform !== 'win32') return Promise.resolve(NONE);
  return new Promise((resolve) => {
    execFile('reg', ['query', ACCENT_KEY], { windowsHide: true, timeout: 10_000 }, (error, stdout) => resolve(parseAccent(error ? '' : stdout) ?? NONE));
  });
}

/** Um valor do registro ('' se não existir), pelo "reg query <chave> /v <nome>". */
function regQuery(key, name) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', name], { windowsHide: true, timeout: 10_000 }, (error, stdout) =>
      resolve(error ? '' : (String(stdout).match(new RegExp(`^\\s*${name}\\s+REG_\\w+[ \\t]*(.*?)\\s*$`, 'mi'))?.[1] ?? '')),
    );
  });
}

function imageType(bytes) {
  const found = SIGNATURES.find(([, signature]) => signature.every((byte, index) => bytes[index] === byte));
  if (found) return found[0];
  const ascii = (start, end) => bytes.subarray(start, end).toString('latin1');
  return bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' ? 'image/webp' : '';
}

/**
 * O papel de parede do Windows para o fundo translúcido. Imagem: { kind: 'image', key, size, mime (no 1º bloco), data
 * (base64 de um bloco), next (início do próximo ou null) }; fundo de cor sólida: { kind: 'color', color }; nada: { kind:
 * 'none' }. known é o key que a extensão já tem: se o arquivo não mudou, volta { unchanged: true } sem ler a imagem.
 */
export async function readSystemWallpaper({ offset = 0, known = '' } = {}, { reg = regQuery, appData = process.env.APPDATA || '' } = {}) {
  if (process.platform !== 'win32' && reg === regQuery) return { kind: 'none' };
  if (Number(await reg(WALLPAPERS_KEY, 'BackgroundType')) === 1) {
    const rgb = (await reg(COLORS_KEY, 'Background')).split(/\s+/).map(Number);
    return rgb.length === 3 && rgb.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255) ? { kind: 'color', color: hex(...rgb) } : { kind: 'none' };
  }
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  const candidates = [await reg(DESKTOP_KEY, 'WallPaper'), appData && path.join(appData, 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper')];
  for (const file of candidates.filter(Boolean)) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile() || !stat.size || stat.size > MAX_WALLPAPER_BYTES || start >= stat.size) continue;
    const key = `${stat.size}-${Math.round(stat.mtimeMs)}`;
    if (!start && known === key) return { kind: 'image', key, unchanged: true };
    const bytes = Buffer.alloc(Math.min(WALLPAPER_CHUNK, stat.size - start));
    const fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, bytes, 0, bytes.length, start);
    } finally {
      fs.closeSync(fd);
    }
    const mime = start ? '' : imageType(bytes);
    if (!start && !mime) continue;
    const next = start + bytes.length < stat.size ? start + bytes.length : null;
    return { kind: 'image', key, size: stat.size, ...(mime ? { mime } : {}), data: bytes.toString('base64'), next };
  }
  return { kind: 'none' };
}
