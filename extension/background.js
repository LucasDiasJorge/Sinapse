import * as db from './lib/db.js';
import { installNetworkRules } from './lib/net-rules.js';
import { captureTab, buildFromLink, buildTopic, canCapture, enrichYouTubeItem, isEnrichableVideo, fetchLinkMetadata, linkMetadataPatch } from './lib/capture.js';
import { injectPrompt, providerOf } from './lib/ai.js';
import { normalizeUrl, normalizeText, uid, isLocalStudyFile } from './lib/util.js';

const APP_URL = chrome.runtime.getURL('app/app.html');
const AI_PENDING_PREFIX = 'ai:';
const AI_PENDING_TTL_MS = 10 * 60 * 1000;

// ---------- instalação ----------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'save-page', title: 'Salvar página na Estudoteca', contexts: ['page'] });
  chrome.contextMenus.create({ id: 'save-link', title: 'Salvar link na Estudoteca', contexts: ['link'] });
  chrome.contextMenus.create({ id: 'save-selection', title: 'Salvar seleção como destaque na Estudoteca', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'save-topic', title: 'Anotar "%s" como tópico para estudar', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'open-app', title: 'Abrir a Estudoteca', contexts: ['action'] });
  await installNetworkRules();
  await db.getMeta();
  if (reason === 'install') await openApp('#/painel');
});

chrome.runtime.onStartup.addListener(() => installNetworkRules());

// ---------- utilitários ----------

async function openApp(hash = '') {
  const tabs = (await chrome.tabs.query({})).filter((t) => t.url?.startsWith(APP_URL));
  if (tabs.length) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true, ...(hash ? { url: APP_URL + hash } : {}) });
    await chrome.windows.update(tab.windowId, { focused: true });
    return tab;
  }
  return chrome.tabs.create({ url: APP_URL + hash });
}

async function flashBadge(tabId, text, color, clearAfterMs = 2500) {
  if (tabId == null) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
    await chrome.action.setBadgeText({ tabId, text });
    if (clearAfterMs) setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), clearAfterMs);
  } catch {
    // aba fechada no meio do caminho
  }
}

function notify(title, message) {
  chrome.notifications.create(uid('ntf'), { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message, priority: 0 }).catch(() => {});
}

// ---------- salvar ----------

async function enrich(id) {
  const [item, meta] = await Promise.all([db.getItem(id), db.getMeta()]);
  if (!item || !isEnrichableVideo(item)) return { ok: true };
  const { itemPatch, contentPatch, error } = await enrichYouTubeItem(item, meta);
  if (contentPatch) await db.saveContent(id, contentPatch);
  if (Object.keys(itemPatch).length) {
    const fresh = await db.getItem(id);
    if (fresh) await db.saveItem({ ...fresh, ...itemPatch });
  }
  return { ok: !error, error };
}

async function addHighlight(item, text) {
  const fresh = (await db.getItem(item.id)) || item;
  if (fresh.highlights.some((h) => h.text === text)) return;
  fresh.highlights.push({ id: uid('hl'), text, source: 'article', createdAt: Date.now() });
  await db.saveItem(fresh);
}

/** Salva um item capturado; se a URL já existe, não duplica (só acrescenta o destaque, se houver). */
async function persistCapture({ item, content, selection }) {
  const existing = await db.findItemByUrl(item.url);
  if (existing) {
    if (selection) await addHighlight(existing, selection);
    return { id: existing.id, duplicate: true, title: existing.title };
  }
  if (selection) item.highlights = [{ id: uid('hl'), text: selection, source: 'article', createdAt: Date.now() }];
  const saved = await db.saveItem(item);
  if (content) await db.saveContent(saved.id, content);
  if (isEnrichableVideo(saved)) enrich(saved.id).catch((e) => console.warn('Estudoteca: transcrição', e));
  else if (saved.provisionalTitle) enrichLink(saved.id).catch((e) => console.warn('Estudoteca: metadados', e));
  return { id: saved.id, duplicate: false, title: saved.title };
}

/** Links salvos sem abrir a página ganham título, descrição e imagem a partir das meta tags. */
async function enrichLink(id) {
  const [item, meta] = await Promise.all([db.getItem(id), db.getMeta()]);
  if (!item || item.video) return;
  const patch = linkMetadataPatch(item, await fetchLinkMetadata(item.url), meta);
  if (!Object.keys(patch).length) return;
  const fresh = await db.getItem(id);
  if (fresh) await db.saveItem({ ...fresh, ...patch });
}

/** Tópico para pesquisar depois (sem fonte); se a página onde foi visto já estiver salva, os dois ficam ligados. */
async function saveTopic({ title, notes = '', important = false, seenAt = null }) {
  const name = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!name) throw new Error('Escreva o tópico.');
  const items = await db.listItems();
  const existing = items.find((it) => it.type === 'topic' && normalizeText(it.title) === normalizeText(name));
  if (existing) return { id: existing.id, duplicate: true, title: existing.title };
  const topic = buildTopic({ title: name, notes, important, seenAt }, await db.getMeta());
  const page = seenAt?.url ? items.find((it) => it.canonicalUrl && it.canonicalUrl === normalizeUrl(seenAt.url)) : null;
  if (page) topic.links = [page.id];
  const saved = await db.saveItem(topic);
  return { id: saved.id, duplicate: false, title: saved.title };
}

async function closeTabsSafely(tabIds) {
  const closing = new Set(tabIds);
  const tabs = await chrome.tabs.query({});
  const windows = new Map();
  for (const t of tabs) {
    if (!windows.has(t.windowId)) windows.set(t.windowId, []);
    windows.get(t.windowId).push(t);
  }
  for (const [windowId, list] of windows) {
    // Fechar todas as abas de uma janela fecharia a janela: abre a Estudoteca nela antes.
    if (list.every((t) => closing.has(t.id))) await chrome.tabs.create({ windowId, url: `${APP_URL}#/biblioteca` });
  }
  await chrome.tabs.remove([...closing]);
}

async function saveTabs(tabIds, { closeTabs = false } = {}) {
  const meta = await db.getMeta();
  const known = new Map((await db.listItems()).map((it) => [it.canonicalUrl, it]));
  const summary = { saved: 0, duplicates: 0, skipped: 0, failed: 0, ids: [] };
  const toClose = [];
  const toEnrich = [];
  for (const tabId of tabIds) {
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      summary.failed++;
      continue;
    }
    if (!canCapture(tab.url)) {
      summary.skipped++;
      continue;
    }
    if (known.has(normalizeUrl(tab.url))) {
      summary.duplicates++;
      toClose.push(tab.id);
      continue;
    }
    try {
      const unloaded = tab.discarded || tab.status === 'unloaded';
      const captured = unloaded ? { item: buildFromLink(tab.url, tab.title, meta), content: null } : await captureTab(tab, meta);
      const saved = await db.saveItem(captured.item);
      if (captured.content) await db.saveContent(saved.id, captured.content);
      known.set(saved.canonicalUrl, saved);
      summary.saved++;
      summary.ids.push(saved.id);
      toClose.push(tab.id);
      if (isEnrichableVideo(saved)) toEnrich.push(saved.id);
    } catch (e) {
      console.warn('Estudoteca: falha ao salvar aba', tab.url, e);
      summary.failed++;
    }
  }
  if (closeTabs && toClose.length) {
    await closeTabsSafely(toClose);
    notify('Estudoteca', `${summary.saved} aba(s) salva(s), ${summary.duplicates} já existia(m). As abas salvas foram fechadas.`);
  }
  (async () => {
    for (const id of toEnrich) await enrich(id).catch(() => {});
  })();
  return summary;
}

async function quickSave(tab) {
  if (isLocalStudyFile(tab?.url)) {
    // PDF, vídeo ou áudio do computador: só a tela principal lê o arquivo (pdf.js); ela salva e abre o estudo.
    await openApp(`#/importar?${new URLSearchParams({ src: tab.url, t: String(Date.now()) })}`);
    return;
  }
  if (!tab || !canCapture(tab.url)) {
    await flashBadge(tab?.id, '✕', '#b91c1c');
    return;
  }
  await flashBadge(tab.id, '…', '#4f46e5', 0);
  try {
    const meta = await db.getMeta();
    const captured = await captureTab(tab, meta);
    const result = await persistCapture({ item: captured.item, content: captured.content });
    await flashBadge(tab.id, result.duplicate ? '=' : '✓', result.duplicate ? '#64748b' : '#16a34a');
  } catch (e) {
    console.warn('Estudoteca: salvamento rápido', e);
    await flashBadge(tab.id, '✕', '#b91c1c');
  }
}

// ---------- TL;DR com IA ----------

async function openTldr({ provider, prompt, autoSend }) {
  const target = providerOf(provider);
  // Cria em branco, registra o prompt e só então navega: garante que a injeção encontre o pedido.
  const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
  await chrome.storage.session.set({
    [AI_PENDING_PREFIX + tab.id]: { prompt: String(prompt || ''), autoSend: !!autoSend, provider: target.id, createdAt: Date.now() },
  });
  await chrome.tabs.update(tab.id, { url: target.url });
  return { ok: true, tabId: tab.id };
}

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete') return;
  const key = AI_PENDING_PREFIX + tabId;
  const { [key]: pending } = await chrome.storage.session.get(key);
  if (!pending) return;
  if (Date.now() - pending.createdAt > AI_PENDING_TTL_MS) {
    await chrome.storage.session.remove(key);
    return;
  }
  const target = providerOf(pending.provider);
  let path = '';
  try {
    path = new URL(tab.url).pathname;
  } catch {
    return;
  }
  // Ainda carregando o site, ou na tela de login: espera a próxima navegação.
  if (!target.origin.test(tab.url) || /\/(login|signin|sign-in|auth)\b/i.test(path)) return;
  await chrome.storage.session.remove(key);
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: injectPrompt, args: [pending.prompt, pending.autoSend] });
  } catch (e) {
    console.warn('Estudoteca: não foi possível inserir o prompt', e);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(AI_PENDING_PREFIX + tabId).catch(() => {});
});

// ---------- menus, atalhos e mensagens ----------

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === 'open-app') {
      await openApp('#/painel');
      return;
    }
    const meta = await db.getMeta();
    if (info.menuItemId === 'save-topic') {
      const seenAt = tab && canCapture(tab.url) ? { title: tab.title || '', url: tab.url } : null;
      const result = await saveTopic({ title: info.selectionText, seenAt });
      await flashBadge(tab?.id, result.duplicate ? '=' : '💡', result.duplicate ? '#64748b' : '#ca8a04');
      return;
    }
    if (info.menuItemId === 'save-link' && info.linkUrl) {
      if (!canCapture(info.linkUrl)) return;
      const result = await persistCapture({ item: buildFromLink(info.linkUrl, info.selectionText || info.linkUrl, meta) });
      await flashBadge(tab?.id, result.duplicate ? '=' : '✓', result.duplicate ? '#64748b' : '#16a34a');
      return;
    }
    if (info.menuItemId === 'save-page' && isLocalStudyFile(tab?.url)) {
      await quickSave(tab);
      return;
    }
    if (!tab || !canCapture(tab.url)) return;
    if (info.menuItemId === 'save-page') {
      await quickSave(tab);
      return;
    }
    if (info.menuItemId === 'save-selection') {
      await flashBadge(tab.id, '…', '#4f46e5', 0);
      const existing = await db.findItemByUrl(tab.url);
      const selection = String(info.selectionText || '').trim();
      if (existing) await addHighlight(existing, selection);
      else {
        const captured = await captureTab(tab, meta);
        await persistCapture({ item: captured.item, content: captured.content, selection });
      }
      await flashBadge(tab.id, '✓', '#16a34a');
    }
  } catch (e) {
    console.warn('Estudoteca: menu de contexto', e);
    await flashBadge(tab?.id, '✕', '#b91c1c');
  }
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'open-app') await openApp('#/painel');
  if (command === 'quick-save') {
    const active = tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    await quickSave(active);
  }
});

const handlers = {
  'save-capture': (msg) => persistCapture(msg),
  'save-tabs': (msg) => saveTabs(msg.tabIds || [], msg),
  'save-topic': (msg) => saveTopic(msg),
  tldr: (msg) => openTldr(msg),
  'open-app': async (msg) => {
    await openApp(msg.hash || '');
    return { ok: true };
  },
  enrich: (msg) => enrich(msg.id),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !handlers[msg?.type]) return false;
  handlers[msg.type](msg, sender).then(
    (result) => sendResponse(result ?? { ok: true }),
    (error) => sendResponse({ error: String(error?.message || error) }),
  );
  return true;
});
