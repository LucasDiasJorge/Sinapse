import * as store from './store.js';
import { toast } from './ui.js';
import { sendMessage, copyText } from '../lib/dom.js';
import { providerOf } from '../lib/ai.js';
import { buildTldrPrompt, buildSelectionPrompt, buildProjectPrompt } from '../lib/prompt.js';
import { typeById } from '../lib/taxonomy.js';
import { fetchArticle } from '../lib/reader.js';
import { enrichYouTubeItem, buildFromLink, canCapture, fetchLinkMetadata, linkMetadataPatch } from '../lib/capture.js';
import { classify, cleanTitle, estimateMinutes } from '../lib/classifier.js';
import { formatDate, isHttpUrl, normalizeUrl, uniqueStrings } from '../lib/util.js';
import { createProject } from '../lib/db.js';

const looksLikeUrl = (item) => item.provisionalTitle || !item.title || item.title === item.url || /^https?:\/\//.test(item.title);
export const looksLikePdf = (url) => /\.pdf($|[?#])|\/pdf\//i.test(String(url || ''));
export const canReadArticle = (item) => !item.video && !['course', 'podcast'].includes(item.type) && isHttpUrl(item.url) && !looksLikePdf(item.url);

/** Baixa o texto principal do site e atualiza título, descrição, tempo e categoria (se ainda automática). */
export async function loadArticleForItem(id) {
  const item = store.getItem(id);
  const { article, meta: page } = await fetchArticle(item.url);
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

async function openAi(prompt, providerId) {
  const settings = store.settings();
  const provider = providerOf(providerId || settings.aiProvider);
  await copyText(prompt);
  await sendMessage({ type: 'tldr', provider: provider.id, prompt, autoSend: settings.autoSend });
  return provider;
}

export async function runTldr(id, providerId, { selection = '' } = {}) {
  const item = store.getItem(id);
  if (!item) return;
  const working = toast('Preparando o TL;DR…', { timeout: 0 });
  try {
    let prompt;
    if (selection) {
      prompt = buildSelectionPrompt({ item, selection });
    } else {
      let content = (await store.getContent(id)) || {};
      if (item.video?.id && !content.transcript) {
        await loadTranscriptForItem(id).catch(() => {});
        content = (await store.getContent(id)) || {};
      } else if (canReadArticle(item) && !content.article) {
        await loadArticleForItem(id).catch(() => {});
        content = (await store.getContent(id)) || {};
      }
      const fresh = store.getItem(id);
      prompt = buildTldrPrompt({
        item: fresh,
        content,
        categoryName: store.category(fresh.category).name,
        typeLabel: typeById(fresh.type).label,
        settings: store.settings(),
      });
    }
    const provider = await openAi(prompt, providerId);
    toast(`Abrindo o ${provider.name}. O prompt também foi copiado (Ctrl+V se precisar).`, { type: 'ok' });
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

export async function copyTldrPrompt(id) {
  const item = store.getItem(id);
  const content = (await store.getContent(id)) || {};
  const prompt = buildTldrPrompt({ item, content, categoryName: store.category(item.category).name, typeLabel: typeById(item.type).label, settings: store.settings() });
  await copyText(prompt);
  toast('Prompt copiado. Cole em qualquer IA.', { type: 'ok' });
}

export async function openOriginal(id) {
  const item = store.getItem(id);
  await chrome.tabs.create({ url: item.url, active: true });
  const patch = { openedAt: Date.now() };
  if (item.status === 'todo' && item.type === 'course') Object.assign(patch, { status: 'doing', triaged: true });
  await store.updateItem(id, patch, 'open');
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

/** Salva links colados (um por linha), sem duplicar; vídeos ganham transcrição e artigos ganham texto. */
export async function addLinks(text) {
  const urls = uniqueStrings(String(text).split(/[\s,]+/).filter((u) => isHttpUrl(u) && canCapture(u)));
  if (!urls.length) {
    toast('Nenhum link http(s) válido encontrado.', { type: 'error' });
    return [];
  }
  const known = new Set(store.allItems().map((it) => it.canonicalUrl));
  const created = [];
  for (const url of urls) {
    if (known.has(normalizeUrl(url))) continue;
    const item = await store.addItem(buildFromLink(url, url, store.state.meta));
    known.add(item.canonicalUrl);
    created.push(item.id);
  }
  const skipped = urls.length - created.length;
  toast(`${created.length} link(s) salvo(s)${skipped ? `, ${skipped} já existia(m)` : ''}. Buscando títulos e conteúdo…`, { type: 'ok' });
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
