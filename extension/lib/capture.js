import { classify, detectType, estimateMinutes, cleanTitle } from './classifier.js';
import { parseYouTubeUrl, isHttpUrl, wordCount, parseIsoDuration, uniqueStrings, titleFromUrl, titleFromFilename, decodeHtmlEntities, normalizeUrl } from './util.js';
import { createItem } from './db.js';
import { renderMarkdown, markdownToText, parseMarkdownDocument } from './markdown.js';
import { fetchTranscript, fetchVideoInfo, preferredLangs } from './youtube.js';
import { isAiChatUrl } from './ai.js';

const BLOCKED = /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/;
const EXTRACT_TIMEOUT_MS = 15000;
// Conversas virtualizadas são lidas rolando do topo ao fim (até 40 s em content/extract.js).
const CHAT_SWEEP_MS = 45000;

export const canCapture = (url) => isHttpUrl(url) && !BLOCKED.test(url);

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('A página demorou demais para responder.')), ms))]);

// Executada no mundo MAIN da aba do YouTube: o player conhece o vídeo atual mesmo após navegação interna.
function readYouTubePlayer() {
  const player = document.getElementById('movie_player');
  const response = player?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
  const details = response?.videoDetails;
  if (!details) return null;
  return {
    videoId: details.videoId,
    title: details.title || '',
    channel: details.author || '',
    durationSec: Number(details.lengthSeconds) || 0,
    description: String(details.shortDescription || '').slice(0, 5000),
    keywords: (details.keywords || []).slice(0, 30),
    currentTime: Number(player?.getCurrentTime?.()) || 0,
  };
}

export async function extractFromTab(tab, { waitForChatMs = 0 } = {}) {
  const result = { url: tab.url || '', title: tab.title || '' };
  if (!canCapture(result.url) || tab.discarded) return result;
  return extractFrom({ tabId: tab.id }, result, { waitForChatMs });
}

/** O mesmo que extractFromTab, para um site aberto num quadro (o navegador ao lado, dentro da tela principal). */
export async function extractFromFrame({ tabId, frameId, url = '', title = '' }, { waitForChatMs = 0 } = {}) {
  const result = { url, title };
  if (!canCapture(url)) return result;
  return extractFrom({ tabId, frameIds: [frameId] }, result, { waitForChatMs });
}

async function extractFrom(target, result, { waitForChatMs = 0 } = {}) {
  try {
    await withTimeout(
      (async () => {
        await chrome.scripting.executeScript({ target, files: ['lib/vendor/readability/Readability.js', 'content/extract.js'] });
        const [res] = await chrome.scripting.executeScript({ target, func: (options) => globalThis.__estudotecaExtract?.(options), args: [{ waitMs: waitForChatMs }] });
        if (res?.result) Object.assign(result, res.result);
      })(),
      EXTRACT_TIMEOUT_MS + waitForChatMs + (isAiChatUrl(result.url) ? CHAT_SWEEP_MS : 0),
    );
  } catch (error) {
    result.error = String(error?.message || error);
  }
  if (parseYouTubeUrl(result.url)?.videoId) {
    try {
      const [res] = await chrome.scripting.executeScript({ target, world: 'MAIN', func: readYouTubePlayer });
      result.player = res?.result || null;
    } catch {
      // aba sem player acessível
    }
  }
  return result;
}

/** Monta o item (já classificado) e o conteúdo pesado a partir do que foi extraído da aba. */
export function buildFromExtraction(ex, meta, { asPlaylist = false } = {}) {
  const yt = parseYouTubeUrl(ex.url);
  const player = ex.player && yt?.videoId && ex.player.videoId === yt.videoId ? ex.player : null;
  const playlist = asPlaylist && yt?.playlistId;
  const article = yt ? null : ex.article || null;
  const siteName = ex.meta?.siteName || article?.siteName || '';
  const url = playlist ? `https://www.youtube.com/playlist?list=${yt.playlistId}` : ex.url;
  const type = playlist ? 'course' : detectType(url, { ogType: ex.meta?.type, ldTypes: ex.ldTypes, contentType: ex.contentType });
  const title = playlist
    ? ex.youtube?.playlistTitle || cleanTitle(ex.title)
    : player?.title || (article?.chat ? article.title : cleanTitle(ex.meta?.ogTitle || ex.title || article?.title || url, siteName));
  const description = playlist
    ? ''
    : player?.description || ex.youtube?.description || (article?.chat ? article.excerpt : ex.meta?.description || article?.excerpt) || '';
  const channel = player?.channel || ex.youtube?.channel || '';
  const durationSec = playlist ? 0 : player?.durationSec || Math.round(ex.youtube?.duration || 0) || parseIsoDuration(ex.meta?.duration);
  const words = article ? wordCount(article.text) : 0;
  const tags = uniqueStrings([...(player?.keywords || []), ...String(ex.meta?.keywords || '').split(',')]).slice(0, 30);
  const classification = classify(
    { title, url, description, tags, headings: ex.headings, channel, content: article?.text || '', siteName },
    meta.categories,
    meta.hints,
  );
  const position = player?.currentTime || ex.youtube?.currentTime || 0;

  const item = createItem({
    url,
    title,
    description,
    type,
    category: classification.category,
    subcategories: classification.subcategories,
    categorySource: 'auto',
    estimatedMinutes: estimateMinutes({ durationSec, wordCount: words }),
    thumbnail: yt?.videoId && !playlist ? `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg` : ex.meta?.image || '',
    source: { siteName: yt ? 'YouTube' : siteName, author: channel || article?.byline || ex.meta?.author || '' },
    video: yt ? { platform: 'youtube', id: playlist ? null : yt.videoId, playlistId: yt.playlistId, durationSec } : null,
    progress: !playlist && durationSec && position > 30 ? { position: Math.floor(position), percent: Math.min(100, (position / durationSec) * 100) } : undefined,
    hasArticle: !!article,
  });
  const content = article ? { article: storedArticle(article) } : null;
  return { item, content, classification, selection: ex.selection || '', playlistId: yt?.videoId ? yt.playlistId : null };
}

const storedArticle = (article) => ({
  html: article.html,
  text: article.text,
  title: article.title,
  byline: article.byline,
  siteName: article.siteName,
  lang: article.lang,
  wordCount: wordCount(article.text),
  chat: article.chat || '',
  prompts: article.prompts || 0,
  source: 'tab',
  fetchedAt: Date.now(),
});

export function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('A página demorou demais para carregar.'));
    }, timeoutMs);
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

/**
 * Conversas de IA são SPAs: baixar a URL traz só a casca. Lê a conversa numa aba já aberta
 * ou abre uma (com o login do usuário) e a fecha depois. A aba fica visível durante a leitura:
 * oculta, o site pode não desenhar os turnos ao rolar (listas virtualizadas, como no Claude).
 */
export async function readChatFromTab(url) {
  const wanted = normalizeUrl(url);
  const [previous] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  let tab = (await chrome.tabs.query({})).find((t) => !t.discarded && normalizeUrl(t.url) === wanted);
  const created = !tab;
  if (created) {
    tab = await chrome.tabs.create({ url, active: true, windowId: previous?.windowId });
  } else {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== previous?.windowId) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }
  try {
    if (created) {
      await waitForTabComplete(tab.id, 30000);
      tab = await chrome.tabs.get(tab.id);
    }
    const ex = await extractFromTab(tab, { waitForChatMs: 12000 });
    if (!ex.article?.chat) throw new Error('Não consegui ler a conversa. Abra o link, confira se você está logado no site da IA e tente de novo.');
    return { meta: { title: ex.article.title, description: ex.article.excerpt, image: '', siteName: ex.article.siteName }, article: storedArticle(ex.article) };
  } finally {
    if (created) await chrome.tabs.remove(tab.id).catch(() => {});
    if (previous && previous.id !== tab.id) {
      await chrome.tabs.update(previous.id, { active: true }).catch(() => {});
      if (tab.windowId !== previous.windowId) await chrome.windows.update(previous.windowId, { focused: true }).catch(() => {});
    }
  }
}

export async function captureTab(tab, meta, options) {
  return buildFromExtraction(await extractFromTab(tab), meta, options);
}

/** Item e conteúdo de um site aberto num quadro da tela principal (o navegador ao lado). */
export async function captureFrame(frame, meta, options) {
  return buildFromExtraction(await extractFromFrame(frame, { waitForChatMs: isAiChatUrl(frame.url) ? 4000 : 0 }), meta, options);
}

/** Item mínimo para links salvos sem abrir a página (menu de contexto, abas descarregadas). */
export function buildFromLink(url, title, meta) {
  const yt = parseYouTubeUrl(url);
  const provisional = !title || title === url || /^https?:\/\//.test(title);
  const cleanName = provisional ? titleFromUrl(url) : cleanTitle(title);
  const classification = classify({ title: provisional ? '' : cleanName, url }, meta.categories, meta.hints);
  return createItem({
    url,
    title: cleanName,
    provisionalTitle: provisional,
    type: detectType(url),
    category: classification.category,
    subcategories: classification.subcategories,
    categorySource: 'auto',
    thumbnail: yt?.videoId ? `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg` : '',
    source: { siteName: yt ? 'YouTube' : '' },
    video: yt ? { platform: 'youtube', id: yt.videoId, playlistId: yt.playlistId, durationSec: 0 } : null,
  });
}

/** Tópico para pesquisar depois ("devo estudar X"), ainda sem fonte. */
export function buildTopic({ title, notes = '', important = false, seenAt = null }, meta) {
  const name = String(title || '').replace(/\s+/g, ' ').trim();
  const description = seenAt?.url ? `Visto em: ${seenAt.title || seenAt.url} (${seenAt.url})` : '';
  const classification = classify({ title: name, description: `${notes}\n${seenAt?.title || ''}` }, meta.categories, meta.hints);
  return createItem({
    title: name,
    type: 'topic',
    description,
    notes: String(notes || ''),
    important: !!important,
    category: classification.category,
    subcategories: classification.subcategories,
    categorySource: 'auto',
  });
}

/**
 * Item de um arquivo guardado no IndexedDB (PDF, vídeo ou áudio); url é de onde ele veio, se veio da web.
 * file: { id, name, mime, size, sha256, pages, durationSec }; info: { title, author, sample, words }.
 */
export function buildFromFile(file, info, meta, { url = '' } = {}) {
  const isPdf = /pdf/i.test(file.mime);
  const type = isPdf ? (file.pages >= 50 ? 'book' : 'paper') : /^audio\//i.test(file.mime) ? 'podcast' : 'video';
  const title = String(info.title || titleFromFilename(file.name)).trim();
  const classification = classify({ title, description: info.author || '', content: info.sample || '' }, meta.categories, meta.hints);
  const estimated = isPdf ? estimateMinutes({ wordCount: info.words }) || (file.pages ? file.pages * 2 : null) : estimateMinutes({ durationSec: file.durationSec });
  return createItem({
    url,
    title,
    type,
    file,
    category: classification.category,
    subcategories: classification.subcategories,
    categorySource: 'auto',
    estimatedMinutes: estimated,
    source: { siteName: url ? '' : 'Arquivo local', author: info.author || '' },
  });
}

export const MARKDOWN_SITE = 'Arquivo Markdown';

/**
 * Texto de um .md, pronto para o leitor: HTML renderizado (links relativos viram só o rótulo) e texto corrido. images:
 * Map(endereço como no .md → data URL) das imagens que vieram junto; as outras imagens locais viram um aviso.
 */
export function markdownArticle(name, source, { images = new Map() } = {}) {
  const doc = parseMarkdownDocument(source);
  const title = doc.title || titleFromFilename(name);
  const text = markdownToText(doc.body);
  return {
    html: renderMarkdown(doc.body, { linkLabels: true, resolveImage: (url) => images.get(url) || '' }),
    text,
    title,
    byline: '',
    siteName: MARKDOWN_SITE,
    lang: '',
    wordCount: wordCount(text),
    fileName: String(name || ''),
    source: 'markdown',
    fetchedAt: Date.now(),
  };
}

/** Item de um documento .md importado: vira um artigo com o texto guardado para leitura, destaques e TL;DR. */
export function buildFromMarkdown(article, meta) {
  const classification = classify({ title: article.title, content: article.text.slice(0, 15000) }, meta.categories, meta.hints);
  return createItem({
    title: article.title,
    type: 'article',
    category: classification.category,
    subcategories: classification.subcategories,
    categorySource: 'auto',
    estimatedMinutes: estimateMinutes({ wordCount: article.wordCount }),
    hasArticle: true,
    source: { siteName: MARKDOWN_SITE, author: '' },
  });
}

function metaContent(html, name) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (key?.toLowerCase() !== name) continue;
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (content) return decodeHtmlEntities(content[1] ?? content[2] ?? '').replace(/\s+/g, ' ').trim();
  }
  return '';
}

/** Lê título, descrição e imagem da página por regex (funciona também no service worker, que não tem DOMParser). */
export async function fetchLinkMetadata(url) {
  const res = await fetch(url, { credentials: 'include', redirect: 'follow' });
  if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return null;
  const html = (await res.text()).slice(0, 800000);
  const rawTitle = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const image = metaContent(html, 'og:image');
  let absoluteImage = '';
  try {
    absoluteImage = image ? new URL(image, res.url || url).href : '';
  } catch {
    absoluteImage = '';
  }
  return {
    title: metaContent(html, 'og:title') || metaContent(html, 'twitter:title') || decodeHtmlEntities(rawTitle).replace(/\s+/g, ' ').trim(),
    description: metaContent(html, 'og:description') || metaContent(html, 'description'),
    image: absoluteImage,
    siteName: metaContent(html, 'og:site_name'),
    keywords: metaContent(html, 'keywords'),
  };
}

/** Patch com os metadados da página; reclassifica se a categoria ainda for automática e fraca. */
export function linkMetadataPatch(item, page, meta) {
  if (!page) return {};
  const patch = {};
  if (item.provisionalTitle && page.title) {
    patch.title = cleanTitle(page.title, page.siteName);
    patch.provisionalTitle = false;
  }
  if (!item.description && page.description) patch.description = page.description.slice(0, 5000);
  if (!item.thumbnail && isHttpUrl(page.image)) patch.thumbnail = page.image;
  if (!item.source.siteName && page.siteName) patch.source = { ...item.source, siteName: page.siteName };
  if (item.categorySource === 'auto' && (item.category === 'outros' || !item.subcategories.length)) {
    const c = classify(
      { title: patch.title || item.title, url: item.url, description: page.description, tags: page.keywords ? page.keywords.split(',') : [], siteName: page.siteName },
      meta.categories,
      meta.hints,
    );
    patch.category = c.category;
    patch.subcategories = uniqueStrings([...item.subcategories, ...c.subcategories]);
  }
  return patch;
}

/**
 * Completa um vídeo do YouTube com metadados e transcrição. Devolve { itemPatch, contentPatch, error }.
 * Se o item ainda estiver em "Outros", reclassifica usando o texto da transcrição.
 */
export async function enrichYouTubeItem(item, meta, trackKey = '') {
  const itemPatch = {};
  let contentPatch = null;
  let info = null;
  let error = '';
  try {
    const result = await fetchTranscript(item.video.id, preferredLangs(meta.settings), trackKey);
    info = result.info;
    contentPatch = { transcript: result.transcript };
    itemPatch.hasTranscript = true;
  } catch (e) {
    error = e.message;
    info = e.info || null;
    if (!info) {
      try {
        info = await fetchVideoInfo(item.video.id);
      } catch {
        // sem metadados: mantém o que já existe
      }
    }
  }
  if (info) {
    const looksLikeUrl = item.provisionalTitle || !item.title || item.title === item.url || /^https?:\/\//.test(item.title);
    if (looksLikeUrl && info.title) {
      itemPatch.title = info.title;
      itemPatch.provisionalTitle = false;
    }
    if (!item.description && info.description) itemPatch.description = info.description.slice(0, 5000);
    if (!item.source.author && info.channel) itemPatch.source = { ...item.source, siteName: 'YouTube', author: info.channel };
    if (info.durationSec && !item.video.durationSec) itemPatch.video = { ...item.video, durationSec: info.durationSec };
    if (info.durationSec && !item.estimatedMinutes) itemPatch.estimatedMinutes = estimateMinutes({ durationSec: info.durationSec });
    if (item.categorySource === 'auto' && (item.category === 'outros' || looksLikeUrl)) {
      const transcriptText = contentPatch?.transcript.segments.map((s) => s.t).join(' ') || '';
      const classification = classify(
        { title: itemPatch.title || item.title, url: item.url, description: info.description, tags: info.keywords, channel: info.channel, content: transcriptText },
        meta.categories,
        meta.hints,
      );
      itemPatch.category = classification.category;
      itemPatch.subcategories = uniqueStrings([...item.subcategories, ...classification.subcategories]);
    }
  }
  return { itemPatch, contentPatch, error };
}

export const isEnrichableVideo = (item) => item.video?.platform === 'youtube' && !!item.video.id && !item.hasTranscript;
