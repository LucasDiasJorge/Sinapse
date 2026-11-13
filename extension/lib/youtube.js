import { decodeHtmlEntities } from './util.js';

const PLAYER_ENDPOINT = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
// Cliente ANDROID: as legendas do cliente WEB exigem um token de prova de origem (PoToken) e voltam vazias.
const ANDROID_CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'pt', gl: 'BR' };

export function preferredLangs(settings) {
  const langs = String(settings?.transcriptLangs || 'pt, en')
    .split(/[,\s]+/)
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  return langs.length ? langs : ['pt', 'en'];
}

export async function fetchPlayerResponse(videoId) {
  const res = await fetch(PLAYER_ENDPOINT, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context: { client: ANDROID_CLIENT }, videoId }),
  });
  if (!res.ok) throw new Error(`O YouTube respondeu ${res.status} ao consultar o vídeo.`);
  return res.json();
}

const textOf = (node) => node?.simpleText || (node?.runs || []).map((r) => r.text).join('') || '';

export function summarizePlayerResponse(response) {
  const details = response?.videoDetails || {};
  const thumbs = details.thumbnail?.thumbnails || [];
  const tracks = (response?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [])
    .filter((t) => t.baseUrl && t.languageCode)
    .map((t) => ({
      lang: t.languageCode,
      label: textOf(t.name) || t.languageCode,
      kind: t.kind === 'asr' ? 'asr' : 'manual',
      baseUrl: t.baseUrl,
    }));
  return {
    videoId: details.videoId || '',
    title: details.title || '',
    channel: details.author || '',
    durationSec: Number(details.lengthSeconds) || 0,
    description: details.shortDescription || '',
    keywords: Array.isArray(details.keywords) ? details.keywords : [],
    thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : '',
    playability: response?.playabilityStatus?.status || '',
    playabilityReason: response?.playabilityStatus?.reason || '',
    tracks,
  };
}

export async function fetchVideoInfo(videoId) {
  return summarizePlayerResponse(await fetchPlayerResponse(videoId));
}

/** Prioriza o idioma preferido; dentro do idioma, legenda manual antes da automática. */
export function pickTrack(tracks, langs) {
  const rank = (t) => {
    const lang = t.lang.toLowerCase();
    let index = langs.findIndex((p) => lang === p || lang.startsWith(`${p}-`));
    if (index < 0) index = langs.length;
    return index * 2 + (t.kind === 'asr' ? 1 : 0);
  };
  return [...tracks].sort((a, b) => rank(a) - rank(b))[0] || null;
}

// As tags são removidas antes de decodificar, para não apagar texto como "&lt;div&gt;" de vídeos de código.
const cleanCaption = (raw) => decodeHtmlEntities(decodeHtmlEntities(raw.replace(/<[^>]+>/g, ''))).replace(/\s+/g, ' ').trim();
const round2 = (n) => Math.round(n * 100) / 100;

/** Converte o XML de legendas do YouTube (formatos 1 e 3) em segmentos { s, d, t }. */
export function parseCaptionXml(xml) {
  const segments = [];
  let match;
  const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  while ((match = textRe.exec(xml))) {
    const start = Number((match[1].match(/\bstart="([\d.]+)"/) || [])[1]);
    const dur = Number((match[1].match(/\bdur="([\d.]+)"/) || [])[1]) || 0;
    const text = cleanCaption(match[2]);
    if (Number.isFinite(start) && text) segments.push({ s: round2(start), d: round2(dur), t: text });
  }
  if (segments.length) return segments;
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  while ((match = pRe.exec(xml))) {
    const t = Number((match[1].match(/\bt="(\d+)"/) || [])[1]);
    const d = Number((match[1].match(/\bd="(\d+)"/) || [])[1]) || 0;
    const text = cleanCaption(match[2]);
    if (Number.isFinite(t) && text) segments.push({ s: round2(t / 1000), d: round2(d / 1000), t: text });
  }
  return segments;
}

export async function fetchTrackSegments(track) {
  const res = await fetch(track.baseUrl.replace(/&fmt=[^&]*/, ''), { credentials: 'omit' });
  if (!res.ok) throw new Error(`A legenda não pôde ser baixada (${res.status}).`);
  const segments = parseCaptionXml(await res.text());
  if (!segments.length) throw new Error('O YouTube devolveu a legenda vazia.');
  return segments;
}

/**
 * Busca a transcrição do vídeo. trackKey ("pt:manual", "en:asr") força uma faixa específica.
 * Lança erro com code 'no-captions' quando o vídeo não tem legendas; err.info traz os metadados.
 */
export async function fetchTranscript(videoId, langs = ['pt', 'en'], trackKey = '') {
  const info = await fetchVideoInfo(videoId);
  if (!info.tracks.length) {
    const reason = info.playability && info.playability !== 'OK' ? ` (${info.playabilityReason || info.playability})` : '';
    throw Object.assign(new Error(`Este vídeo não tem legendas ou transcrição disponíveis${reason}.`), { code: 'no-captions', info });
  }
  const track = (trackKey && info.tracks.find((t) => `${t.lang}:${t.kind}` === trackKey)) || pickTrack(info.tracks, langs);
  const segments = await fetchTrackSegments(track);
  return {
    info,
    transcript: {
      lang: track.lang,
      label: track.label,
      kind: track.kind,
      segments,
      tracks: info.tracks.map(({ lang, label, kind }) => ({ lang, label, kind })),
      fetchedAt: Date.now(),
    },
  };
}

/** Converte texto colado ("0:00 texto" / "0:00\ntexto") em segmentos; sem marcas de tempo, vira um bloco único. */
export function parsePastedTranscript(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const segments = [];
  const clock = /^\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/;
  let current = null;
  for (const line of lines) {
    const m = line.match(clock);
    if (m) {
      const parts = m[1].split(':').map(Number);
      const s = parts.reduce((acc, p) => acc * 60 + p, 0);
      current = { s, d: 0, t: m[2] || '' };
      segments.push(current);
    } else if (current) {
      current.t = `${current.t} ${line}`.trim();
    } else {
      current = { s: 0, d: 0, t: line };
      segments.push(current);
    }
  }
  for (let i = 0; i < segments.length - 1; i++) segments[i].d = Math.max(0, segments[i + 1].s - segments[i].s);
  return segments.filter((s) => s.t);
}
