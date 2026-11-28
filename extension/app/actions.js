import * as store from './store.js';
import { toast, openDialog, promptDialog } from './ui.js';
import { html, sendMessage, copyText } from '../lib/dom.js';
import { providerOf, isAiChatUrl } from '../lib/ai.js';
import { buildTldrPrompt, buildSelectionPrompt, buildProjectPrompt, buildTopicPrompt, buildFlashcardsPrompt, buildTiredSummaryPrompt, buildPriorityPrompt, parsePriorityAnswer, pickPriorityAnswer } from '../lib/prompt.js';
import { askInBrowser, cancelAiJob } from './ai-browser.js';
import { typeById, statusById } from '../lib/taxonomy.js';
import { fetchArticle } from '../lib/reader.js';
import { enrichYouTubeItem, buildFromLink, buildTopic, buildFromFile, buildFromMarkdown, markdownArticle, MARKDOWN_SITE, canCapture, fetchLinkMetadata, linkMetadataPatch, readChatFromTab } from '../lib/capture.js';
import { classify, cleanTitle, estimateMinutes } from '../lib/classifier.js';
import { formatDate, isHttpUrl, normalizeUrl, normalizeText, uniqueStrings, uid, wordCount, clamp, looksLikePdf, pdfUrlOf, isFileUrl, fileNameOf, localPath } from '../lib/util.js';
import { createProject } from '../lib/db.js';
import { putFile, getFile, listFileIds, fingerprint } from '../lib/files.js';
import { findImageFile, markdownImageRefs } from '../lib/markdown.js';
import { probeDuration } from './media.js';

const looksLikeUrl = (item) => item.provisionalTitle || !item.title || item.title === item.url || /^https?:\/\//.test(item.title);
export const canReadArticle = (item) => !item.video && !['course', 'podcast'].includes(item.type) && isHttpUrl(item.url) && !looksLikePdf(item.url);
export const isPdfItem = (item) => !!item.file && /pdf/i.test(item.file.mime);
export const isMediaItem = (item) => !!item.file && /^(video|audio)\//i.test(item.file.mime);

const MEDIA_EXT = /\.(mp4|m4v|webm|mov|mkv|ogv|mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' };
const isPdfFile = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
const isMediaFile = (file) => /^(video|audio)\//.test(file.type) || MEDIA_EXT.test(file.name);
export const isMarkdownFile = (file) => file.type === 'text/markdown' || /\.(md|markdown|mdown|mkd)$/i.test(file.name);
const imageType = (file) => IMAGE_TYPES[(file.name.match(/\.(\w+)$/) || [])[1]?.toLowerCase()] || '';
// Imagens entram só junto com o .md que as mostra (as figuras dele); sozinhas, não viram estudo.
export const isImageFile = (file) => !!imageType(file);
export const isSupportedFile = (file) => isPdfFile(file) || isMediaFile(file) || isMarkdownFile(file);
// O caminho do arquivo dentro da pasta arrastada (filesFromDrop) ou escolhida; solto, só o nome.
const filePath = (file) => file.relativePath || file.webkitRelativePath || file.name;
const SKIPPED_FOLDERS = new Set(['node_modules', 'bin', 'obj', 'dist', 'build']);

/**
 * Os arquivos de um drop, abrindo as pastas arrastadas (sem as ocultas e as de dependências e build), cada um com
 * relativePath ("docs/guia/image-1.png"): é assim que as imagens de um .md são achadas. Lê o dataTransfer na hora.
 */
export function filesFromDrop(dataTransfer, { limit = 3000 } = {}) {
  const entries = [...(dataTransfer.items || [])].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((entry) => entry.isDirectory)) return Promise.resolve([...dataTransfer.files]);
  const files = [];
  const read = (reader) => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  const visit = async (entry, prefix) => {
    if (files.length >= limit) return;
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      file.relativePath = prefix + file.name;
      files.push(file);
    } else if (entry.isDirectory && !(prefix && (entry.name.startsWith('.') || SKIPPED_FOLDERS.has(entry.name.toLowerCase())))) {
      const reader = entry.createReader();
      for (let batch = await read(reader); batch.length; batch = await read(reader)) for (const child of batch) await visit(child, `${prefix}${entry.name}/`);
    }
  };
  return (async () => {
    for (const entry of entries) await visit(entry, '');
    return files;
  })();
}

export function mimeOf(file) {
  if (file.type) return file.type;
  if (isPdfFile(file)) return 'application/pdf';
  const ext = (file.name.match(/\.(\w+)$/) || [])[1]?.toLowerCase();
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg' }[ext] || 'video/mp4';
}

/** O tipo do blob decide como o Chrome abre a URL blob: (leitor de PDF, player). */
export const withMime = (file, mime) => (file.type === mime ? file : new Blob([file], { type: mime }));

/** Baixa o texto principal do site (ou lê a conversa, se for um chat de IA) e atualiza título, descrição, tempo e categoria (se ainda automática). */
export async function loadArticleForItem(id) {
  const item = store.getItem(id);
  const { article, meta: page } = isAiChatUrl(item.url) ? await readChatFromTab(item.url) : await fetchArticle(item.url);
  await store.saveContent(id, { article });
  const current = store.getItem(id) || item;
  const patch = { hasArticle: true };
  if (!current.estimatedMinutes) patch.estimatedMinutes = estimateMinutes({ wordCount: article.wordCount });
  if (looksLikeUrl(current) && (article.title || page.title)) {
    patch.title = cleanTitle(article.title || page.title, article.siteName);
    patch.provisionalTitle = false;
  }
  if (!current.description && (article.excerpt || page.description)) patch.description = (article.excerpt || page.description).slice(0, 5000);
  if (!current.thumbnail && isHttpUrl(page.image)) patch.thumbnail = page.image;
  if (!current.source.siteName && article.siteName) patch.source = { ...current.source, siteName: article.siteName };
  if (!current.source.author && article.byline) patch.source = { ...(patch.source || current.source), author: article.byline };
  if (current.categorySource === 'auto' && (current.category === 'outros' || !current.subcategories.length)) {
    const c = classify(
      { title: patch.title || current.title, url: current.url, description: patch.description || current.description, content: article.text, siteName: article.siteName },
      store.state.meta.categories,
      store.state.meta.hints,
    );
    patch.category = c.category;
    patch.subcategories = uniqueStrings([...current.subcategories, ...c.subcategories]);
  }
  await store.updateItem(id, patch, 'article');
  return article;
}

/** Busca a transcrição do YouTube (trackKey escolhe a faixa, ex.: "en:asr"). */
export async function loadTranscriptForItem(id, trackKey = '') {
  const item = store.getItem(id);
  const { itemPatch, contentPatch, error } = await enrichYouTubeItem({ ...item, hasTranscript: false }, store.state.meta, trackKey);
  if (contentPatch) await store.saveContent(id, contentPatch);
  if (Object.keys(itemPatch).length) await store.updateItem(id, itemPatch, 'transcript');
  if (!contentPatch) throw new Error(error || 'Transcrição indisponível.');
  return contentPatch.transcript;
}

export async function openAi(prompt, providerId) {
  const settings = store.settings();
  const provider = providerOf(providerId || settings.aiProvider);
  await copyText(prompt);
  const opened = await sendMessage({ type: 'tldr', provider: provider.id, prompt, autoSend: settings.autoSend });
  return { ...provider, tabId: opened?.tabId };
}

/** Garante o melhor texto do item (transcrição, texto do PDF ou artigo) antes de montar um prompt. */
export async function ensureContent(id) {
  const item = store.getItem(id);
  const content = (await store.getContent(id)) || {};
  try {
    if (item.video?.id && !content.transcript) await loadTranscriptForItem(id);
    else if (isPdfItem(item) && !content.pdfText) await extractPdfTextForItem(id);
    else if (canReadArticle(item) && !content.article) await loadArticleForItem(id);
  } catch {
    // segue com o que houver (descrição, notas ou só o título)
  }
  return (await store.getContent(id)) || {};
}

const pageChars = (pages, from, to) => pages.slice(from - 1, to).reduce((total, p) => total + p.length + 10, 0);

/**
 * Um livro inteiro não cabe no prompt: pergunta o intervalo de páginas. undefined = tudo; null = cancelado.
 * always: pergunta mesmo quando o PDF inteiro cabe (ex.: resumir um capítulo).
 */
export async function choosePages(item, content, purpose, { always = false } = {}) {
  const pages = content?.pdfText?.pages;
  if (!pages?.length || content.transcript?.segments?.length) return undefined;
  const limit = store.settings().maxPromptChars;
  const total = pageChars(pages, 1, pages.length);
  if (total <= limit && !always) return undefined;
  const start = clamp(item.progress.page || 1, 1, pages.length);
  let end = start;
  while (end < pages.length && pageChars(pages, start, end + 1) <= limit) end++;
  const fmt = (n) => n.toLocaleString('pt-BR');
  return openDialog({
    title: `${purpose}: quais páginas?`,
    body: html`
      <p class="dialog-text">O PDF tem ${pages.length} páginas (cerca de ${fmt(total)} caracteres) e o limite do prompt é ${fmt(limit)} caracteres (ajustável em Configurações). Escolha um capítulo ou trecho:</p>
      <div class="row">
        <label class="field-label" for="pg-from">De</label><input type="number" class="input-sm" id="pg-from" min="1" max="${String(pages.length)}" value="${String(start)}" />
        <label class="field-label" for="pg-to">até</label><input type="number" class="input-sm" id="pg-to" min="1" max="${String(pages.length)}" value="${String(end)}" />
      </div>
      <p class="small muted" id="pg-info"></p>`,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: 'Continuar',
        primary: true,
        collect: (d) => {
          const a = clamp(parseInt(d.querySelector('#pg-from').value, 10) || 1, 1, pages.length);
          const b = clamp(parseInt(d.querySelector('#pg-to').value, 10) || a, 1, pages.length);
          return [Math.min(a, b), Math.max(a, b)];
        },
      },
    ],
    onOpen: (d) => {
      const update = () => {
        const a = clamp(parseInt(d.querySelector('#pg-from').value, 10) || 1, 1, pages.length);
        const b = clamp(parseInt(d.querySelector('#pg-to').value, 10) || a, 1, pages.length);
        const chars = pageChars(pages, Math.min(a, b), Math.max(a, b));
        d.querySelector('#pg-info').textContent = `≈ ${fmt(chars)} caracteres${chars > limit ? ' · passa do limite: a Sinapse corta o meio do trecho' : ' · cabe inteiro'}`;
      };
      // No formulário (recriado a cada diálogo), não no <dialog> compartilhado: o ouvinte some junto.
      d.querySelector('.dialog-form').addEventListener('input', update);
      update();
      d.querySelector('#pg-from').focus();
    },
  });
}

const PURPOSES = { tldr: 'TL;DR', flashcards: 'Flashcards', 'tired-summary': 'Resumo para dia cansado' };
const BUILDERS = { tldr: buildTldrPrompt, flashcards: buildFlashcardsPrompt, 'tired-summary': buildTiredSummaryPrompt };

/** Monta o prompt de um item (TL;DR, flashcards ou resumo curto). null = o usuário cancelou. */
async function buildPromptFor(id, kind) {
  const item = store.getItem(id);
  const base = { categoryName: store.category(item.category).name, typeLabel: typeById(item.type).label, settings: store.settings() };
  if (kind === 'tldr' && item.type === 'topic') return buildTopicPrompt({ item, ...base });
  const content = await ensureContent(id);
  const fresh = store.getItem(id);
  const pages = await choosePages(fresh, content, PURPOSES[kind]);
  if (pages === null) return null;
  return BUILDERS[kind]({ item: fresh, content, pages, ...base });
}

/**
 * ✨ TL;DR: a IA abre no navegador ao lado com o conteúdo, e a resposta vai sozinha para o Resumo IA do estudo
 * (tldr-ai.js). Com um trecho selecionado, a IA só explica o trecho, ali no navegador. Resolve quando o pedido sai.
 */
export async function runTldr(id, providerId, { selection = '' } = {}) {
  const item = store.getItem(id);
  if (!item) return;
  const working = toast('Preparando o TL;DR…', { timeout: 0 });
  try {
    // Carregado na hora: tldr-ai.js usa o navegador ao lado, que usa estas ações (para salvar páginas).
    const { askTldr, explainInBrowser } = await import('./tldr-ai.js');
    if (selection) {
      explainInBrowser(buildSelectionPrompt({ item, selection }), providerId);
      return;
    }
    const prompt = await buildPromptFor(id, 'tldr');
    if (prompt) askTldr(id, prompt, providerId);
  } catch (e) {
    toast(`Não foi possível preparar o TL;DR: ${e.message}`, { type: 'error' });
  } finally {
    working.remove();
  }
}

/** Pede à IA flashcards ou um resumo curto; a resposta volta colada na aba Materiais. */
export async function runMaterialPrompt(id, kind, providerId) {
  const working = toast('Preparando o pedido para a IA…', { timeout: 0 });
  try {
    const prompt = await buildPromptFor(id, kind);
    if (!prompt) return;
    const provider = await openAi(prompt, providerId);
    const next = kind === 'flashcards' ? 'copie os cartões e use "📋 Colar flashcards"' : 'copie o resumo e use "📥 Importar materiais"';
    toast(`Abrindo o ${provider.name}. Quando a resposta chegar, ${next} na aba 🧠 Materiais.`, { type: 'ok', timeout: 9000 });
  } catch (e) {
    toast(`Não foi possível abrir a IA: ${e.message}`, { type: 'error' });
  } finally {
    working.remove();
  }
}

export async function runProjectPlan(projectId, providerId) {
  const project = store.getProject(projectId);
  const items = project.itemIds.map(store.getItem).filter(Boolean);
  const prompt = buildProjectPrompt({ project, items, categoryName: (id) => store.category(id).name });
  const provider = await openAi(prompt, providerId);
  toast(`Abrindo o ${provider.name} com o plano do projeto.`, { type: 'ok' });
}

// ---------- respostas lidas na aba da IA ----------

/** Fecha a aba da IA e volta para a aba da Sinapse. */
export async function closeAiTab(tabId) {
  const self = await chrome.tabs.getCurrent().catch(() => null);
  await chrome.tabs.remove(tabId).catch(() => {});
  if (!self) return;
  await chrome.tabs.update(self.id, { active: true }).catch(() => {});
  await chrome.windows.update(self.windowId, { focused: true }).catch(() => {});
}

// ---------- 🎯 priorizar com IA ----------

let prioritizing = null;
const PRIORITY_KEY = 'prioritize';

async function applyPriorities(scores, goal, total) {
  const at = Date.now();
  await store.updateItems(Object.fromEntries([...scores].map(([id, s]) => [id, { aiPriority: { ...s, goal, at } }])), 'ai-priority');
  const missing = total - scores.size;
  toast(`🎯 Notas aplicadas a ${scores.size} de ${total} conteúdos.${missing ? ` ${missing} ficaram sem nota (a resposta pode ter sido cortada).` : ''}`, {
    type: 'ok',
    timeout: 10000,
    action: { label: 'Ver na biblioteca', onClick: () => (location.hash = '#/biblioteca?sort=ai') },
  });
}

async function pastePriorities(refs, goal, total) {
  const text = await promptDialog({ title: '📋 Colar a resposta da IA', label: 'Cole a resposta inteira da IA (o bloco JSON com as notas)', multiline: true, okLabel: 'Aplicar as notas' });
  if (!text?.trim()) return;
  const scores = parsePriorityAnswer(text, refs);
  if (!scores.size) {
    toast('Não achei notas nessa resposta. Copie o bloco JSON inteiro que a IA devolveu.', { type: 'error' });
    return;
  }
  await applyPriorities(scores, goal, total);
}

/** Envia a lista de conteúdos (menos descartáveis) para a IA do navegador ao lado dar nota de 0 a 10 segundo o objetivo principal e lê a resposta lá. */
export async function runAiPrioritization(providerId) {
  const answer = await promptDialog({
    title: '🎯 Priorizar com IA',
    label: 'Seu objetivo principal',
    value: store.settings().mainGoal,
    placeholder: 'Ex.: ser dev back-end .NET pleno em 6 meses, com foco em APIs, mensageria e testes',
    multiline: true,
    okLabel: 'Enviar para a IA',
    hint: 'A IA recebe título, tipo, área, status e um trecho da descrição de cada conteúdo (sem arquivos nem textos salvos) e dá uma nota de 0 a 10. A pergunta vai para a IA no navegador ao lado, e a Sinapse lê a resposta sozinha.',
  });
  if (answer == null) return;
  const goal = answer.trim();
  if (!goal) {
    toast('Escreva o seu objetivo principal para a IA saber o que priorizar.', { type: 'error' });
    return;
  }
  await store.updateSettings({ mainGoal: goal });
  const items = store.allItems().filter((it) => it.status !== 'discarded');
  if (!items.length) {
    toast('Nada para priorizar: salve alguns conteúdos primeiro.');
    return;
  }
  const { prompt, refs } = buildPriorityPrompt({
    goal,
    items,
    categoryName: (id) => store.category(id).name,
    typeLabel: (id) => typeById(id).label,
    statusLabel: (id) => statusById(id).label,
  });
  if (prioritizing) prioritizing.cancelled = true;
  const job = { cancelled: false };
  prioritizing = job;
  const paste = () => {
    job.cancelled = true;
    cancelAiJob(PRIORITY_KEY);
    pastePriorities(refs, goal, items.length);
  };
  const provider = providerOf(providerId || store.settings().aiProvider);
  const waiting = toast(`🎯 ${items.length} conteúdos enviados ao ${provider.name} no navegador ao lado. Aguardando a resposta…`, {
    timeout: 0,
    actions: [
      { label: '📋 Colar a resposta', onClick: paste },
      { label: 'Cancelar', onClick: () => ((job.cancelled = true), cancelAiJob(PRIORITY_KEY)) },
    ],
  });
  try {
    // No navegador ao lado, como as outras perguntas à IA: abre uma conversa nova, envia e lê a resposta na tela.
    const text = await askInBrowser({ key: PRIORITY_KEY, providerId: provider.id, prompt, pick: pickPriorityAnswer(refs), label: `Priorizar ${items.length} conteúdos` });
    const scores = text == null || job.cancelled ? null : parsePriorityAnswer(text, refs);
    if (scores?.size) await applyPriorities(scores, goal, items.length);
  } catch (e) {
    if (!job.cancelled) toast(`${e.message} Copie a resposta da IA e cole aqui.`, { type: 'error', timeout: 0, action: { label: '📋 Colar a resposta', onClick: paste } });
  } finally {
    waiting?.remove();
    if (prioritizing === job) prioritizing = null;
  }
}

export async function copyTldrPrompt(id) {
  const prompt = await buildPromptFor(id, 'tldr');
  if (!prompt) return;
  await copyText(prompt);
  toast('Prompt copiado. Cole em qualquer IA.', { type: 'ok' });
}

export async function openOriginal(id) {
  const item = store.getItem(id);
  if (!isHttpUrl(item?.url)) return;
  await chrome.tabs.create({ url: item.url, active: true });
  const patch = { openedAt: Date.now() };
  if (item.status === 'todo' && item.type === 'course') Object.assign(patch, { status: 'doing' });
  await store.updateItem(id, patch, 'open', { touch: 'status' in patch });
}

/** Feedback ao trocar status pelos atalhos dos cartões, com desfazer. */
export async function changeStatusWithFeedback(id, status) {
  const before = store.getItem(id);
  const after = await store.toggleStatus(id, status);
  if (!after) return;
  const undo = { label: 'Desfazer', onClick: () => store.updateItem(id, { status: before.status, review: before.review, studiedAt: before.studiedAt, progress: before.progress }) };
  if (after.status === 'done') {
    const review = after.review?.nextAt ? ` Revisão em ${formatDate(after.review.nextAt)}.` : '';
    toast(`✓ Marcado como estudado.${review}`, { type: 'ok', action: undo });
  } else if (after.status === 'discarded') {
    toast('🗑 Marcado como descartável (sai das listas, mas continua salvo).', { action: undo });
  }
}

/**
 * Reinicia o progresso dos itens, com desfazer. before() roda antes de cada escrita (ex.: parar o player para ele
 * não gravar a posição antiga por cima) e after() depois (ex.: redesenhar o conteúdo).
 */
export async function resetProgressWithFeedback(ids, { before = () => {}, after = () => {} } = {}) {
  const snapshot = ids.map(store.getItem).filter(Boolean);
  if (!snapshot.length) return;
  before();
  for (const it of snapshot) await store.resetProgress(it.id, 'progress-reset');
  after();
  const undo = {
    label: 'Desfazer',
    onClick: async () => {
      before();
      for (const it of snapshot) {
        const doneLessons = new Set(it.lessons.filter((l) => l.done).map((l) => l.id));
        await store.updateItem(
          it.id,
          (cur) => ({ status: it.status, review: it.review, progress: it.progress, lessons: cur.lessons.map((l) => ({ ...l, done: doneLessons.has(l.id) })) }),
          'progress-reset',
        );
      }
      after();
    },
  };
  const text = snapshot.length === 1 ? '↺ Progresso reiniciado: o estudo volta do começo.' : `↺ Progresso de ${snapshot.length} itens reiniciado.`;
  toast(text, { type: 'ok', action: undo });
}

/** Salva links colados (um por linha), sem duplicar; vídeos ganham transcrição e artigos ganham texto. linkTo liga tudo a um tópico. */
export async function addLinks(text, { linkTo = '' } = {}) {
  const urls = uniqueStrings(String(text).split(/[\s,]+/).filter((u) => isHttpUrl(u) && canCapture(u)));
  if (!urls.length) {
    toast('Nenhum link http(s) válido encontrado.', { type: 'error' });
    return [];
  }
  const byUrl = new Map(store.allItems().filter((it) => it.canonicalUrl).map((it) => [it.canonicalUrl, it.id]));
  const created = [];
  const existing = [];
  for (const url of urls) {
    const known = byUrl.get(normalizeUrl(url));
    if (known) {
      existing.push(known);
      continue;
    }
    const item = await store.addItem(buildFromLink(url, url, store.state.meta));
    byUrl.set(item.canonicalUrl, item.id);
    created.push(item.id);
  }
  if (linkTo && store.getItem(linkTo)) {
    await store.updateItem(linkTo, (cur) => ({ links: uniqueStrings([...cur.links, ...created, ...existing]).filter((l) => l !== linkTo) }), 'details');
  }
  const skipped = existing.length;
  toast(`${created.length} link(s) salvo(s)${skipped ? `, ${skipped} já existia(m)` : ''}${linkTo ? ' e ligado(s) ao tópico' : ''}. Buscando títulos e conteúdo…`, { type: 'ok' });
  (async () => {
    for (const id of created) {
      const item = store.getItem(id);
      try {
        if (item.video?.id) await loadTranscriptForItem(id);
        else if (canReadArticle(item)) await loadArticleForItem(id);
        else await loadLinkMetadata(id);
      } catch {
        await loadLinkMetadata(id).catch(() => {});
      }
    }
  })();
  return created;
}

/** Título, descrição e imagem a partir das meta tags (cursos, PDFs e páginas sem texto principal). */
export async function loadLinkMetadata(id) {
  const item = store.getItem(id);
  if (!item || item.video) return;
  const patch = linkMetadataPatch(item, await fetchLinkMetadata(item.url), store.state.meta);
  if (Object.keys(patch).length) await store.updateItem(id, patch, 'metadata');
}

export async function createProjectFromItems(itemIds, name) {
  const project = await store.saveProject(createProject({ name: name || 'Novo projeto', itemIds }));
  location.hash = `#/projeto/${project.id}`;
  return project;
}

// ---------- tópicos ----------

/** Anota um ou mais tópicos para pesquisar depois (um por linha), sem duplicar os que já existem. */
export async function addTopics(text, { notes = '', important = false, seenAt = null } = {}) {
  const titles = uniqueStrings(
    String(text || '')
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ xX]?\])\s*/, '').trim())
      .filter(Boolean),
  );
  if (!titles.length) return [];
  const known = new Set(store.allItems().filter((it) => it.type === 'topic').map((it) => normalizeText(it.title)));
  const created = [];
  for (const title of titles) {
    if (known.has(normalizeText(title))) continue;
    const item = await store.addItem(buildTopic({ title, notes: titles.length === 1 ? notes : '', important, seenAt }, store.state.meta));
    known.add(normalizeText(title));
    created.push(item.id);
  }
  const skipped = titles.length - created.length;
  if (created.length) toast(`💡 ${created.length} tópico(s) anotado(s)${skipped ? `, ${skipped} já existia(m)` : ''}.`, { type: 'ok' });
  else toast('Esse tópico já estava anotado.');
  return created;
}

// ---------- arquivos (PDF, vídeo, áudio) ----------

const extracting = new Map();
const pdfProgress = new Set();

/** Ouve o progresso da extração de texto dos PDFs: fn(itemId, feitas, total). */
export function onPdfProgress(fn) {
  pdfProgress.add(fn);
  return () => pdfProgress.delete(fn);
}

/** Extrai o texto de todas as páginas (pdf.js) e guarda em content.pdfText. Uma extração por item por vez. */
export function extractPdfTextForItem(id) {
  if (extracting.has(id)) return extracting.get(id);
  const run = (async () => {
    const item = store.getItem(id);
    const record = item?.file ? await getFile(item.file.id) : null;
    if (!record?.blob) throw new Error('O PDF não está nesta máquina. Anexe o arquivo de novo.');
    const { extractPdfText } = await import('../lib/pdf.js');
    const pages = await extractPdfText(record.blob, { onProgress: (done, total) => pdfProgress.forEach((fn) => fn(id, done, total)) });
    // Excluído durante a extração: não recria o conteúdo (ficaria órfão no storage).
    if (!store.getItem(id)) return pages;
    const words = pages.reduce((total, p) => total + wordCount(p), 0);
    await store.saveContent(id, { pdfText: { pages, words, extractedAt: Date.now() } });
    const current = store.getItem(id);
    if (!current) return pages;
    const patch = { hasPdfText: words > 0 };
    if (words > 0) patch.estimatedMinutes = estimateMinutes({ wordCount: words });
    if (words > 0 && current.categorySource === 'auto' && (current.category === 'outros' || !current.subcategories.length)) {
      const c = classify({ title: current.title, description: current.source.author, content: pages.join('\n').slice(0, 15000) }, store.state.meta.categories, store.state.meta.hints);
      patch.category = c.category;
      patch.subcategories = uniqueStrings([...current.subcategories, ...c.subcategories]);
    }
    await store.updateItem(id, patch, 'pdftext');
    return pages;
  })().finally(() => extracting.delete(id));
  extracting.set(id, run);
  return run;
}

async function readFileInfo(file) {
  if (!isPdfFile(file)) return { pages: 0, durationSec: await probeDuration(file), info: {} };
  const { inspectPdf } = await import('../lib/pdf.js');
  try {
    const info = await inspectPdf(file, file.name);
    return { pages: info.pages, durationSec: 0, info };
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'o PDF é protegido por senha' : `não deu para ler o PDF (${e.message})`);
  }
}

const readDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([file], { type: imageType(file) }));
  });

/**
 * As imagens que o .md mostra, achadas entre as que vieram junto (pelo caminho a partir da pasta dele ou pelo nome):
 * { images: Map(endereço → data URL), used: Set(arquivos), missing: [endereços] }. Ficam dentro do texto do estudo:
 * vão junto no backup e aparecem sem o arquivo original.
 */
export async function markdownImages(file, source, imageFiles) {
  const candidates = imageFiles.map((image) => ({ name: image.name, path: filePath(image), file: image }));
  const images = new Map();
  const used = new Set();
  const missing = [];
  for (const ref of markdownImageRefs(source)) {
    const found = findImageFile(ref, candidates, filePath(file));
    if (!found) missing.push(ref);
    else {
      images.set(ref, await readDataUrl(found.file));
      used.add(found.file);
    }
  }
  return { images, used, missing };
}

/**
 * Documento .md: o texto (com as imagens que vieram junto) vai para a leitura do item; o arquivo não é guardado. O
 * mesmo título importado de novo atualiza o texto do estudo que já existe, em vez de duplicar.
 */
async function addMarkdownFile(file, result, imageFiles = []) {
  const source = await file.text();
  const { images, used, missing } = await markdownImages(file, source, imageFiles);
  for (const image of used) result.images.add(image);
  result.missingImages += missing.length;
  const article = markdownArticle(file.name, source, { images });
  if (!article.text) throw new Error('o arquivo está vazio');
  const title = normalizeText(article.title);
  const existing = store.allItems().find((it) => it.source.siteName === MARKDOWN_SITE && normalizeText(it.title) === title);
  if (!existing) {
    const item = buildFromMarkdown(article, store.state.meta);
    result.created.push((await store.addItem(item, { article })).id);
    return;
  }
  const previous = (await store.getContent(existing.id))?.article;
  // O mesmo texto agora com as imagens (ou outras) também atualiza.
  if (previous?.text === article.text && previous?.html === article.html) {
    result.repeated.push(existing.id);
    return;
  }
  await store.saveContent(existing.id, { article });
  await store.updateItem(existing.id, (cur) => ({ hasArticle: true, estimatedMinutes: estimateMinutes({ wordCount: article.wordCount }) || cur.estimatedMinutes }), 'article');
  result.updated.push(existing.id);
}

/**
 * Guarda PDFs, vídeos e áudios no IndexedDB e cria um item para cada um (o mesmo arquivo não entra duas vezes);
 * documentos .md viram artigos com o texto para leitura, com as imagens que vieram junto (escolhidas com o .md ou na
 * pasta arrastada, filesFromDrop).
 * url: de onde o arquivo veio (PDF aberto da web); summary: false dispensa o aviso final.
 * Devolve os ids dos itens: { created, restored, updated, repeated }.
 */
export async function addFiles(fileList, { url = '', summary = true } = {}) {
  const files = [...fileList];
  const accepted = files.filter(isSupportedFile);
  const imageFiles = files.filter(isImageFile);
  const result = { created: [], restored: [], updated: [], repeated: [], images: new Set(), missingImages: 0 };
  if (!accepted.length) {
    toast(imageFiles.length ? 'Imagens entram junto com o .md que as mostra: escolha (ou arraste) o .md com elas.' : 'Escolha PDFs, vídeos, áudios ou documentos .md.', { type: 'error' });
    return result;
  }
  const { created, restored, updated, repeated } = result;
  const working = toast(`Guardando ${accepted.length} arquivo(s)…`, { timeout: 0 });
  try {
    const present = new Set(await listFileIds());
    for (const file of accepted) {
      try {
        if (isMarkdownFile(file)) {
          await addMarkdownFile(file, result, imageFiles);
          continue;
        }
        const sha256 = await fingerprint(file, file.name);
        const existing = store.allItems().find((it) => it.file?.sha256 === sha256);
        if (existing) {
          // Item que veio de um backup .json sem o arquivo: o mesmo arquivo solto aqui volta para ele.
          if (present.has(existing.file.id)) repeated.push(existing.id);
          else {
            await attachFileToItem(existing.id, file, { sha256 });
            present.add(existing.file.id);
            restored.push(existing.id);
          }
          continue;
        }
        const { pages, durationSec, info } = await readFileInfo(file);
        const fileId = uid('file');
        const mime = mimeOf(file);
        await putFile({ id: fileId, blob: withMime(file, mime), name: file.name, type: mime, size: file.size, sha256 });
        const item = await store.addItem(buildFromFile({ id: fileId, name: file.name, mime, size: file.size, sha256, pages, durationSec }, info, store.state.meta, { url }));
        created.push(item.id);
      } catch (e) {
        toast(`"${file.name}": ${e.message}`, { type: 'error', timeout: 9000 });
      }
    }
  } finally {
    working.remove();
  }
  const skippedTypes = files.length - accepted.length - result.images.size;
  const touched = [...created, ...restored, ...updated, ...repeated].filter(store.getItem);
  if (summary && touched.length) {
    const title = (id) => store.getItem(id)?.title || '';
    const parts = created.length ? [`${created.length} arquivo(s) adicionado(s)`] : [];
    if (restored.length) parts.push(restored.length === 1 ? `"${title(restored[0])}" voltou a ter o arquivo` : `${restored.length} estudos voltaram a ter o arquivo`);
    if (updated.length) parts.push(updated.length === 1 ? `"${title(updated[0])}" teve o texto atualizado` : `${updated.length} estudos tiveram o texto atualizado`);
    if (repeated.length) parts.push(repeated.length === 1 ? `"${title(repeated[0])}" já estava na biblioteca` : `${repeated.length} já estavam na biblioteca`);
    const plural = (n, one, many) => (n === 1 ? one : many.replace('#', String(n)));
    if (result.images.size) parts.push(plural(result.images.size, '1 imagem do .md incluída', '# imagens dos .md incluídas'));
    if (result.missingImages) parts.push(`${plural(result.missingImages, '1 imagem do .md não veio junto', '# imagens dos .md não vieram junto')} (importe o .md com as imagens ou arraste a pasta)`);
    if (skippedTypes) parts.push(`${skippedTypes} ignorado(s) (só PDF, vídeo, áudio, .md e as imagens dos .md)`);
    toast(`${parts.join(', ')}.`, {
      type: 'ok',
      action: touched.length === 1 ? { label: 'Abrir', onClick: () => (location.hash = `#/item/${touched[0]}`) } : null,
    });
  }
  (async () => {
    for (const id of created) if (isPdfItem(store.getItem(id) || {})) await extractPdfTextForItem(id).catch((e) => console.warn('Sinapse: texto do PDF', e));
  })();
  return result;
}

/** Anexa (ou reanexa) o arquivo de um item: PDF baixado de um link ou arquivo que não veio no backup. */
export async function attachFileToItem(id, file, { sha256: knownSha = '' } = {}) {
  const item = store.getItem(id);
  const sha256 = knownSha || (await fingerprint(file, file.name));
  const { pages, durationSec, info } = await readFileInfo(file);
  const fileId = item.file?.id || uid('file');
  const mime = mimeOf(file);
  await putFile({ id: fileId, blob: withMime(file, mime), name: file.name, type: mime, size: file.size, sha256 });
  const changed = item.file?.sha256 !== sha256;
  const patch = { file: { id: fileId, name: file.name, mime, size: file.size, sha256, pages, durationSec } };
  // Link salvo sem título de verdade (o endereço de um PDF, por exemplo): título e autor vêm do próprio arquivo.
  if (item.provisionalTitle && info.title && info.titleFrom !== 'filename') Object.assign(patch, { title: info.title, provisionalTitle: false });
  if (!item.source.author && info.author) patch.source = { ...item.source, author: info.author };
  await store.updateItem(id, patch, 'file');
  if (isPdfFile(file)) {
    const content = await store.getContent(id);
    if (changed || !content?.pdfText) extractPdfTextForItem(id).catch((e) => console.warn('Sinapse: texto do PDF', e));
  }
  return store.getItem(id);
}

/** Baixa um PDF da web (com os cookies do navegador, para sites com login) e confere que é mesmo um PDF. */
async function downloadPdf(url) {
  const res = await fetch(url, { credentials: 'include', redirect: 'follow' });
  if (!res.ok) throw new Error(`o site respondeu ${res.status}`);
  const blob = await res.blob();
  if (!(await blob.slice(0, 1024).text()).includes('%PDF-')) throw new Error('o endereço não devolveu um PDF (talvez peça login)');
  const base = fileNameOf(res.url || url) || 'documento';
  return new File([blob], /\.pdf$/i.test(base) ? base : `${base}.pdf`, { type: 'application/pdf' });
}

/** Baixa o PDF de um item salvo por link (ex.: arXiv) para ler aqui, extrair o texto e mandar ao Gemini Notebook. */
export async function savePdfFromUrl(id) {
  const url = pdfUrlOf(store.getItem(id).url);
  if (!url) throw new Error('não sei onde fica o PDF deste endereço');
  return attachFileToItem(id, await downloadPdf(url));
}

/** Por que um arquivo do computador não pôde ser lido. code: 'file-access' (o Chrome não deixa) ou 'not-found'. */
export class FileSourceError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * Salva o PDF (ou vídeo/áudio) aberto numa aba do Chrome: arquivo do computador (file://) ou PDF da web.
 * Devolve { id, status: 'created' | 'restored' | 'updated' | 'repeated' }.
 */
export async function importFromSource(src, { important = false } = {}) {
  let result;
  if (isFileUrl(src)) {
    if (!(await chrome.extension.isAllowedFileSchemeAccess())) throw new FileSourceError('O Chrome não está deixando a Sinapse ler arquivos do computador.', 'file-access');
    const res = await fetch(src).catch(() => null);
    if (!res?.ok) throw new FileSourceError(`Não encontrei o arquivo ${localPath(src)}. Ele foi movido, renomeado ou está num disco desconectado?`, 'not-found');
    const blob = await res.blob();
    const file = new File([blob], fileNameOf(src) || 'arquivo', { type: blob.type });
    if (!isSupportedFile(file)) throw new Error('A Sinapse guarda PDFs, vídeos, áudios e documentos .md.');
    result = await addFiles([file], { summary: false });
  } else if (isHttpUrl(src)) {
    const existing = store.allItems().find((it) => it.canonicalUrl && it.canonicalUrl === normalizeUrl(src));
    if (existing?.file && (await getFile(existing.file.id))) return { id: existing.id, status: 'repeated' };
    if (existing) {
      await attachFileToItem(existing.id, await downloadPdf(pdfUrlOf(existing.url) || src));
      return { id: existing.id, status: 'restored' };
    }
    result = await addFiles([await downloadPdf(src)], { url: src, summary: false });
  } else {
    throw new Error('Endereço inválido.');
  }
  const status = ['created', 'restored', 'updated', 'repeated'].find((key) => result[key].length);
  if (!status) throw new Error('Não deu para guardar o arquivo (veja o aviso no canto da tela).');
  const id = result[status][0];
  if (important) await store.updateItem(id, { important: true });
  return { id, status };
}

export async function fileBlob(fileId) {
  return (await getFile(fileId))?.blob || null;
}
