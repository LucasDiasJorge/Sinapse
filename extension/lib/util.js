export const DAY_MS = 86_400_000;

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function slugify(value, max = 60) {
  const slug = normalizeText(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max);
  return (cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut) || cut;
}

export function truncate(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(values) ? values : []) {
    const value = String(raw ?? '').trim();
    const key = normalizeText(value);
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

export function wordCount(text) {
  const matches = String(text ?? '').match(/\S+/g);
  return matches ? matches.length : 0;
}

export function formatMinutes(minutes) {
  if (!minutes || minutes <= 0) return '';
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}min` : `${h}h`;
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function parseClock(value) {
  const parts = String(value ?? '').trim().split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

export function parseIsoDuration(value) {
  const m = String(value ?? '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x) || 0);
  return d * 86400 + h * 3600 + min * 60 + s;
}

function parseTimeParam(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const m = String(value).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
}

export function relativeTime(timestamp, now = Date.now()) {
  if (!timestamp) return '';
  const diff = now - timestamp;
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60000);
  const days = Math.floor(abs / DAY_MS);
  if (diff < 0) {
    if (days === 0) return 'hoje';
    if (days === 1) return 'amanhã';
    return `em ${days} dias`;
  }
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (abs < DAY_MS) return `há ${Math.round(abs / 3600000)} h`;
  if (days === 1) return 'ontem';
  if (days < 7) return `há ${days} dias`;
  if (days < 30) return `há ${Math.floor(days / 7)} sem.`;
  if (days < 365) return `há ${Math.floor(days / 30)} meses`;
  return `há ${Math.floor(days / 365)} ano(s)`;
}

export function formatDate(timestamp) {
  return timestamp ? new Date(timestamp).toLocaleDateString('pt-BR') : '';
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function debounce(fn, ms) {
  let timer = null;
  let pendingArgs = [];
  const debounced = (...args) => {
    pendingArgs = args;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...pendingArgs);
    }, ms);
  };
  // Executa já a chamada pendente, com os argumentos dela (não com os do flush).
  debounced.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      fn(...pendingArgs);
    }
  };
  debounced.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  return debounced;
}

export function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  return (...args) => {
    const now = Date.now();
    const wait = ms - (now - last);
    if (wait <= 0) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fn(...args);
      }, wait);
    }
  };
}

export function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value ?? ''));
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeHtmlEntities(value) {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
    const c = code.toLowerCase();
    if (c.startsWith('#x')) return String.fromCodePoint(parseInt(c.slice(2), 16) || 32);
    if (c.startsWith('#')) return String.fromCodePoint(parseInt(c.slice(1), 10) || 32);
    return ENTITIES[c] ?? all;
  });
}

const GENERIC_SEGMENTS = /^(course|courses|curso|cursos|learn|watch|blog|posts?|articles?|artigos?|p|docs?|en|en-us|pt|pt-br|index)$/i;

/** Título legível a partir da URL ("docker-kubernetes-guide" → "Docker kubernetes guide (udemy.com)"). */
export function titleFromUrl(value) {
  const url = safeUrl(value);
  if (!url) return String(value ?? '');
  const host = url.hostname.replace(/^www\./, '');
  const segments = url.pathname.split('/').filter((s) => s && !GENERIC_SEGMENTS.test(s));
  let last = segments[segments.length - 1] || '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // segmento malformado: usa como está
  }
  last = last.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
  if (!last || /^[\d\s]+$/.test(last)) return host;
  return `${last.charAt(0).toUpperCase()}${last.slice(1)} (${host})`;
}

export function safeUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export const looksLikePdf = (url) => /\.pdf($|[?#])|\/pdf\//i.test(String(url || ''));
export const isFileUrl = (url) => /^file:\/\//i.test(String(url || ''));
/** PDFs, vídeos e áudios: os arquivos que a Estudoteca guarda. */
export const STUDY_FILE_EXT = /\.(pdf|mp4|m4v|webm|mov|mkv|ogv|mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
/** Arquivo do computador aberto numa aba que dá para guardar (PDF, vídeo ou áudio). */
export const isLocalStudyFile = (url) => isFileUrl(url) && STUDY_FILE_EXT.test(fileNameOf(url));

/** Nome do arquivo de um endereço ("Designing%20Data.pdf" → "Designing Data.pdf"). */
export function fileNameOf(url) {
  const segment = (safeUrl(url)?.pathname || '').split('/').filter(Boolean).pop() || '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Caminho legível de um file:// ("C:\Users\...\livro.pdf" no Windows). */
export function localPath(url) {
  const parsed = safeUrl(url);
  if (parsed?.protocol !== 'file:') return '';
  let path = parsed.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // caminho com % solto: fica como veio
  }
  if (/^\/[A-Za-z]:\//.test(path)) return path.slice(1).replace(/\//g, '\\');
  return parsed.host ? `\\\\${parsed.host}${path.replace(/\//g, '\\')}` : path;
}

/** Endereço do PDF de um link: o próprio link ou, em sites conhecidos, o PDF da página do artigo. */
export function pdfUrlOf(url) {
  if (!isHttpUrl(url)) return '';
  if (looksLikePdf(url)) return url;
  const u = safeUrl(url);
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'arxiv.org' && /^\/abs\/./.test(u.pathname)) return `https://arxiv.org/pdf/${u.pathname.slice(5)}`;
  if (host === 'openreview.net' && u.pathname === '/forum' && u.searchParams.get('id')) return `https://openreview.net/pdf?id=${encodeURIComponent(u.searchParams.get('id'))}`;
  return '';
}

export function hostOf(value) {
  const url = safeUrl(value);
  return url ? url.hostname.replace(/^www\./, '').toLowerCase() : '';
}

export function parseYouTubeUrl(value) {
  const url = safeUrl(value);
  if (!url) return null;
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let videoId = null;
  if (host === 'youtu.be') {
    videoId = url.pathname.slice(1).split('/')[0];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') videoId = url.searchParams.get('v');
    else videoId = (url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/) || [])[1] || null;
  } else {
    return null;
  }
  if (videoId && !/^[\w-]{11}$/.test(videoId)) videoId = null;
  let playlistId = url.searchParams.get('list');
  if (playlistId && (!/^[\w-]{10,}$/.test(playlistId) || /^(RD|LL|WL|UL)/.test(playlistId))) playlistId = null;
  if (!videoId && !playlistId) return null;
  const t = url.searchParams.get('t') || url.searchParams.get('start');
  return { videoId, playlistId, start: t ? parseTimeParam(t) : 0 };
}

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'yclid', '_hsenc', '_hsmi',
  'si', 'feature', 'ab_channel', 'pp', 'ref_src', 'ref_url', 'trk', 'trackingid',
]);

export function normalizeUrl(value) {
  const url = safeUrl(String(value ?? '').trim());
  if (!url) return String(value ?? '').trim();
  if (!/^https?:$/.test(url.protocol)) return url.href;
  const yt = parseYouTubeUrl(url.href);
  if (yt?.videoId) return `https://youtube.com/watch?v=${yt.videoId}`;
  if (yt?.playlistId) return `https://youtube.com/playlist?list=${yt.playlistId}`;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  for (const key of [...url.searchParams.keys()]) {
    const k = key.toLowerCase();
    if (k.startsWith('utm_') || TRACKING_PARAMS.has(k) || (host === 'medium.com' && k === 'source')) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  const hash = /^#[!/]/.test(url.hash) ? url.hash : '';
  const port = url.port ? `:${url.port}` : '';
  const path = url.pathname.replace(/\/+$/, '');
  return `https://${host}${port}${path}${url.search}${hash}`;
}

export function downloadText(filename, text, mime = 'application/json') {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export function downloadBlob(filename, blob) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
}

/** "martin-kleppmann_designing-data.pdf" → "Martin kleppmann designing data". */
export function titleFromFilename(name) {
  const base = String(name || '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_+/g, ' ')
    .replace(/(\p{L})[-.](?=\p{L})/gu, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  return base ? `${base.charAt(0).toUpperCase()}${base.slice(1)}` : 'Arquivo sem nome';
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB'];
  let n = value / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: n < 10 ? 1 : 0 })} ${units[i]}`;
}

export function faviconUrl(pageUrl, size = 32) {
  if (!isHttpUrl(pageUrl) || typeof chrome === 'undefined' || !chrome.runtime?.getURL) return '';
  return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`);
}
