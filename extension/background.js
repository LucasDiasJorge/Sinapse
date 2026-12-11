import * as db from './lib/db.js';
import { installNetworkRules } from './lib/net-rules.js';
import { captureTab, captureFrame, buildFromLink, buildTopic, canCapture, enrichYouTubeItem, isEnrichableVideo, fetchLinkMetadata, linkMetadataPatch } from './lib/capture.js';
import { injectPrompt, providerOf, waitForAiAnswer } from './lib/ai.js';
import { buildPriorityPrompt, priorityAnswerReader } from './lib/prompt.js';
import { AUTO_SCORE_FAILED_KEY, AUTO_SCORE_PAUSE_MS, needsAutoScore } from './lib/insights.js';
import { statusById, typeById } from './lib/taxonomy.js';
import { normalizeUrl, normalizeText, uid, isLocalStudyFile } from './lib/util.js';
import { initWake } from './listen/control.js';
import { allDays, contributionsLogin, loadContributions } from './lib/contribution-cache.js';
import { commitAnswer } from './lib/contributions.js';
import { parseVoice } from './lib/tts.js';
import { dueReminders, lessonOfDay, pickQuestions } from './lib/daily.js';
import { getDoneToday, getReminders, getReminderState, loadPlan, refreshPlanFiles, setReminderState } from './lib/plan-store.js';

const APP_URL = chrome.runtime.getURL('app/app.html');
// A dúvida do "❓ Não entendi" esperando a tela principal (app/doubt.js).
const PENDING_DOUBT_KEY = 'pending-doubt';
const NOTE_URL = chrome.runtime.getURL('note/note.html');
const NOTE_WINDOW = { width: 480, height: 440 };
const NOTE_TITLE = 'Nova anotação · Sinapse';
const QUIZ_URL = chrome.runtime.getURL('quiz/quiz.html');
const QUIZ_WINDOW = { width: 560, height: 680 };
const REMINDER_ALARM = 'daily-reminders';
const HOST = 'com.lucasjorge.estudoteca';
const AI_PENDING_PREFIX = 'ai:';
const AI_PENDING_TTL_MS = 10 * 60 * 1000;
const LOGIN_PATH = /\/(login|signin|sign-in|auth)\b/i;

// ---------- instalação ----------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'save-page', title: 'Salvar página na Sinapse', contexts: ['page'] });
  chrome.contextMenus.create({ id: 'save-link', title: 'Salvar link na Sinapse', contexts: ['link'] });
  chrome.contextMenus.create({ id: 'save-selection', title: 'Salvar seleção como destaque na Sinapse', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'save-topic', title: 'Anotar "%s" como tópico para estudar', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'explain-selection', title: '❓ Não entendi: explicar com a IA', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'open-app', title: 'Abrir a Sinapse', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'quick-note', title: 'Nova anotação por voz', contexts: ['action'] });
  await installNetworkRules();
  await db.getMeta();
  // Instalação nova: a tela que liga ao repositório de dados (ela dá lugar ao Painel se já há um workspace).
  if (reason === 'install') await openApp('#/conectar');
});

chrome.runtime.onStartup.addListener(() => installNetworkRules());

// O ícone da extensão abre o painel lateral (panel/), à direita, como o Gemini no Chrome; o atalho do ícone também.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((e) => console.warn('Sinapse: painel lateral', e));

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

/**
 * Janela pequena de anotação por voz (note/), aberta pelo atalho global de qualquer programa ou pela frase de ativação.
 * Se já estiver aberta, só volta para a frente. Fica no meio da última janela do Chrome usada, no terço de cima, como o
 * Spotlight. text: o que foi dito logo depois da frase de ativação, o começo da anotação. raise: pede ao host local que
 * traga a janela para a frente (aberta pela voz, sem tecla, o Windows não deixa o Chrome ativá-la sozinho).
 */
async function openQuickNote({ text = '', raise = false } = {}) {
  const open = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(NOTE_URL));
  if (open) {
    await chrome.windows.update(open.windowId, { state: 'normal', focused: true, drawAttention: true });
    if (text) chrome.runtime.sendMessage({ type: 'note-append', text }).catch(() => {});
  } else {
    const anchor = await chrome.windows.getLastFocused().catch(() => null);
    const placed =
      anchor && ['normal', 'maximized'].includes(anchor.state) && Number.isFinite(anchor.left)
        ? { left: Math.round(anchor.left + (anchor.width - NOTE_WINDOW.width) / 2), top: Math.round(anchor.top + Math.max(48, (anchor.height - NOTE_WINDOW.height) / 3)) }
        : {};
    const url = text ? `${NOTE_URL}#${new URLSearchParams({ text })}` : NOTE_URL;
    const options = { url, type: 'popup', focused: true, ...NOTE_WINDOW };
    // Posição fora da área visível (um monitor desconectado, por exemplo): o Chrome recusa, então abre onde ele escolher.
    await chrome.windows.create({ ...options, ...placed }).catch(() => chrome.windows.create(options));
  }
  if (raise) chrome.runtime.sendNativeMessage(HOST, { id: 1, type: 'windowRaise', title: NOTE_TITLE }).catch(() => {});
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
  if (isEnrichableVideo(saved)) enrich(saved.id).catch((e) => console.warn('Sinapse: transcrição', e));
  else if (saved.provisionalTitle) enrichLink(saved.id).catch((e) => console.warn('Sinapse: metadados', e));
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
    // Fechar todas as abas de uma janela fecharia a janela: abre a Sinapse nela antes.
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
      console.warn('Sinapse: falha ao salvar aba', tab.url, e);
      summary.failed++;
    }
  }
  if (closeTabs && toClose.length) {
    await closeTabsSafely(toClose);
    notify('Sinapse', `${summary.saved} aba(s) salva(s), ${summary.duplicates} já existia(m). As abas salvas foram fechadas.`);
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
    console.warn('Sinapse: salvamento rápido', e);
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
  if (!target.origin.test(tab.url) || LOGIN_PATH.test(path)) return;
  await chrome.storage.session.remove(key);
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: injectPrompt, args: [pending.prompt, pending.autoSend] });
  } catch (e) {
    console.warn('Sinapse: não foi possível inserir o prompt', e);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(AI_PENDING_PREFIX + tabId).catch(() => {});
});

// ---------- 🎯 nota da IA ao adicionar ----------

// Espera os salvamentos em sequência (ex.: "Salvar todas") para mandar um pedido só.
const AUTO_SCORE_DELAY_MS = 6000;
let autoScoreTimer = null;
let autoScoring = false;
let autoScoreAgain = false;

// Item novo por qualquer caminho (painel, menus, atalho, tela principal, sincronização) agenda o pedido.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const now = Date.now();
  const added = Object.entries(changes).some(
    ([key, { oldValue, newValue }]) => key.startsWith(db.ITEM_PREFIX) && newValue && !oldValue && needsAutoScore(db.normalizeItem(newValue), now),
  );
  if (added) scheduleAutoScore();
});

function scheduleAutoScore() {
  clearTimeout(autoScoreTimer);
  autoScoreTimer = setTimeout(async () => {
    if (autoScoring) {
      autoScoreAgain = true;
      return;
    }
    autoScoring = true;
    try {
      await autoScore();
    } catch (e) {
      console.warn('Sinapse: nota da IA ao adicionar', e);
    } finally {
      autoScoring = false;
      if (autoScoreAgain) {
        autoScoreAgain = false;
        scheduleAutoScore();
      }
    }
  }, AUTO_SCORE_DELAY_MS);
}

/**
 * Pede a nota dos conteúdos salvos nas últimas 24 h que ainda não têm nota, com o prompt do "Priorizar com IA",
 * numa aba da IA em segundo plano que fecha sozinha. Depois de uma falha, só tenta de novo 10 minutos depois.
 */
async function autoScore() {
  const meta = await db.getMeta();
  const { autoScore: enabled, mainGoal, aiProvider } = meta.settings;
  const goal = String(mainGoal || '').trim();
  if (!enabled || !goal) return;
  // No perfil de desempenho "PC fraco" (lib/performance.js), sem abrir a aba da IA em segundo plano.
  const { performance: perf } = await chrome.storage.local.get('performance');
  if (perf?.autoScore === false) return;
  const { [AUTO_SCORE_FAILED_KEY]: failed } = await chrome.storage.session.get(AUTO_SCORE_FAILED_KEY);
  if (failed && Date.now() - failed.at < AUTO_SCORE_PAUSE_MS) return;
  const now = Date.now();
  const items = (await db.listItems()).filter((item) => needsAutoScore(item, now));
  if (!items.length) return;
  const categoryName = (id) => meta.categories.find((c) => c.id === id)?.name ?? id;
  const { prompt, refs } = buildPriorityPrompt({ goal, items, categoryName, typeLabel: (id) => typeById(id).label, statusLabel: (id) => statusById(id).label });
  let tabId = null;
  try {
    tabId = await askAiInBackground(aiProvider, prompt);
    const scores = await waitForAiAnswer(tabId, priorityAnswerReader(refs), { cancelled: false });
    const at = Date.now();
    // Relê: o item pode ter mudado (ou ganhado nota) enquanto a IA respondia. A nota não conta como edição.
    const fresh = await Promise.all([...scores.keys()].map((id) => db.getItem(id)));
    await db.putItems(fresh.filter((item) => item && !item.aiPriority).map((item) => ({ ...item, aiPriority: { ...scores.get(item.id), goal, at } })));
    await chrome.storage.session.remove(AUTO_SCORE_FAILED_KEY);
  } catch (e) {
    const why = String(e?.message || e).replace(/\.$/, '');
    console.warn('Sinapse: nota da IA ao adicionar', e);
    await chrome.storage.session.set({ [AUTO_SCORE_FAILED_KEY]: { at: Date.now(), error: why } });
    notify('Sinapse: nota da IA', `Não consegui a nota de ${items.length} conteúdo(s) novo(s): ${why}. Tento de novo nos próximos salvamentos; enquanto isso, use 🎯 Priorizar com IA.`);
  } finally {
    if (tabId) chrome.tabs.remove(tabId).catch(() => {});
  }
}

/** Abre a IA numa aba em segundo plano, cola o prompt e envia. Devolve o id da aba; se falhar, fecha a aba. */
async function askAiInBackground(providerId, prompt) {
  const target = providerOf(providerId);
  // Como no TL;DR: cria em branco e só então navega, com a aba já pronta quando o site começa a carregar.
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  try {
    await tabLoaded(tab.id, (url) => url === 'about:blank');
    await chrome.tabs.update(tab.id, { url: target.url });
    const url = await tabLoaded(tab.id, (url) => /^https:/.test(url));
    if (!target.origin.test(url) || LOGIN_PATH.test(new URL(url).pathname)) throw new Error(`entre no ${target.name} neste navegador`);
    // Página de erro (sem internet, site fora do ar) não aceita script: vira uma frase legível no aviso.
    const [{ result } = {}] = await chrome.scripting
      .executeScript({ target: { tabId: tab.id }, func: injectPrompt, args: [prompt, true] })
      .catch(() => {
        throw new Error(`o ${target.name} não abriu (sem internet ou fora do ar?)`);
      });
    if (!result?.sent) {
      throw new Error(result?.reason === 'editor-not-found' ? `não achei o campo de mensagem do ${target.name} (você está logado?)` : `não consegui enviar o pedido ao ${target.name}`);
    }
    return tab.id;
  } catch (e) {
    chrome.tabs.remove(tab.id).catch(() => {});
    throw e;
  }
}

/** Espera a aba terminar de carregar um endereço aceito por accept() e devolve esse endereço (o site pode redirecionar para o login). */
function tabLoaded(tabId, accept, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      settle(value);
    };
    const done = (tab) => tab.status === 'complete' && accept(tab.url || '') && finish(resolve, tab.url);
    const onUpdated = (id, change, tab) => {
      if (id === tabId && change.status === 'complete') done(tab);
    };
    const onRemoved = (id) => {
      if (id === tabId) finish(reject, new Error('a aba da IA foi fechada'));
    };
    const timer = setTimeout(() => finish(reject, new Error('a IA não abriu em 1 minuto')), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    // A página pode ter terminado de carregar antes de os ouvintes existirem.
    chrome.tabs.get(tabId).then(done, () => {});
  });
}

// ---------- menus, atalhos e mensagens ----------

/** Avisa a tela principal do que foi salvo por um menu clicado no navegador ao lado dela (o ✓ no ícone não aparece lá). */
const tellApp = (tabId, message) => chrome.runtime.sendMessage({ type: 'saved-in-frame', tabId, ...message }).catch(() => {});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  // Clique dentro do navegador ao lado da tela principal: vale o site aberto no quadro, não a página da Sinapse.
  const inApp = !!tab?.url?.startsWith(APP_URL) && info.frameId > 0 && canCapture(info.frameUrl || '');
  try {
    if (info.menuItemId === 'open-app') {
      await openApp('#/painel');
      return;
    }
    if (info.menuItemId === 'quick-note') {
      await openQuickNote();
      return;
    }
    if (info.menuItemId === 'explain-selection') {
      await explainSelection(info, tab);
      return;
    }
    const meta = await db.getMeta();
    if (info.menuItemId === 'save-topic') {
      const seenAt = inApp ? { title: '', url: info.frameUrl } : tab && canCapture(tab.url) ? { title: tab.title || '', url: tab.url } : null;
      const result = await saveTopic({ title: info.selectionText, seenAt });
      await flashBadge(tab?.id, result.duplicate ? '=' : '💡', result.duplicate ? '#64748b' : '#ca8a04');
      if (inApp) tellApp(tab.id, { kind: 'topic', ...result });
      return;
    }
    if (info.menuItemId === 'save-link' && info.linkUrl) {
      if (!canCapture(info.linkUrl)) return;
      const result = await persistCapture({ item: buildFromLink(info.linkUrl, info.selectionText || info.linkUrl, meta) });
      await flashBadge(tab?.id, result.duplicate ? '=' : '✓', result.duplicate ? '#64748b' : '#16a34a');
      if (tab?.url?.startsWith(APP_URL)) tellApp(tab.id, { kind: 'link', ...result });
      return;
    }
    if (inApp && (info.menuItemId === 'save-page' || info.menuItemId === 'save-selection')) {
      const frame = { tabId: tab.id, frameId: info.frameId, url: info.frameUrl, title: '' };
      const selection = info.menuItemId === 'save-selection' ? String(info.selectionText || '').trim() : '';
      const existing = await db.findItemByUrl(info.frameUrl);
      if (existing && selection) await addHighlight(existing, selection);
      const result = existing ? { id: existing.id, duplicate: true, title: existing.title } : await persistCapture({ ...(await captureFrame(frame, meta)), selection });
      tellApp(tab.id, { kind: selection ? 'selection' : 'page', ...result });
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
    console.warn('Sinapse: menu de contexto', e);
    await flashBadge(tab?.id, '✕', '#b91c1c');
    if (tab?.url?.startsWith(APP_URL)) tellApp(tab.id, { error: String(e?.message || e) });
  }
});

/**
 * "❓ Não entendi": o trecho selecionado vira uma dúvida para a tela principal (app/doubt.js), que a guarda em
 * Anotações e pede à IA, no navegador ao lado, que explique. Vai pelo chrome.storage.session, para valer também com a
 * Sinapse ainda fechada (ela é aberta em Anotações). Selecionado na própria Sinapse, o estudo aberto é a fonte.
 */
async function explainSelection(info, tab) {
  const text = String(info.selectionText || '').trim();
  if (!text) return;
  const onApp = !!tab?.url?.startsWith(APP_URL);
  const inFrame = onApp && info.frameId > 0;
  const source = onApp ? (inFrame ? { title: '', url: info.frameUrl || '' } : null) : { title: tab?.title || '', url: tab?.url || '' };
  await chrome.storage.session.set({ [PENDING_DOUBT_KEY]: { text: text.slice(0, 2000), source, at: Date.now() } });
  if (!onApp) await openApp('#/anotacoes');
  else await flashBadge(tab.id, '?', '#4f46e5');
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'open-app') await openApp('#/painel');
  if (command === 'quick-note') await openQuickNote();
  if (command === 'quick-save') {
    const active = tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    await quickSave(active);
  }
});

// ---------- "fiz commit hoje?" ----------

/**
 * Fala o texto com a voz escolhida (lib/tts.js): a neural do Piper pelo host local, que responde quando o áudio acaba,
 * ou a do Windows (chrome.tts). Sem o host ou sem a voz instalada, cai na do Windows. → { engine, fallback? }.
 */
async function speak(text, voice) {
  const choice = parseVoice(voice);
  chrome.tts?.stop();
  let fallback;
  if (choice.engine === 'piper') {
    try {
      const reply = await chrome.runtime.sendNativeMessage(HOST, { id: 1, type: 'ttsSpeak', voice: choice.id, text });
      if (reply?.ok) return { engine: 'piper' };
      fallback = reply?.error || 'O host local não falou.';
    } catch (error) {
      fallback = String(error?.message || error);
    }
  }
  if (!chrome.tts) return { engine: 'none', fallback };
  chrome.tts.speak(text, { lang: 'pt-BR', rate: 1.05, enqueue: false, ...(choice.name ? { voiceName: choice.name } : {}) });
  return { engine: 'system', fallback };
}

/**
 * Consulta as contribuições de hoje no GitHub (o ano atual, lido de novo na hora) e responde: a notificação sempre e,
 * se ligado, em voz alta (com a voz escolhida). Do comando de voz ou da busca rápida da tela principal.
 */
async function answerCommitToday({ speak: speakAloud = true } = {}) {
  const settings = (await db.getMeta()).settings;
  const login = await contributionsLogin(settings);
  let answer;
  if (!login) {
    answer = { done: false, error: true, title: 'Fiz commit hoje?', message: 'Informe o usuário do GitHub no quadro de contribuições do Painel (ou entre com o GitHub em Projetos).', speech: 'Não sei qual é o seu usuário do GitHub. Informe no painel da Sinapse.' };
  } else {
    try {
      answer = commitAnswer(allDays(await loadContributions(login, { force: true })));
    } catch (error) {
      const reason = String(error?.message || error);
      answer = { done: false, error: true, title: 'Fiz commit hoje?', message: `Não consegui consultar o GitHub: ${reason}`, speech: 'Não consegui consultar o GitHub agora.' };
    }
  }
  notify(answer.title, answer.message);
  // Sem esperar o áudio acabar: a notificação e a resposta à tela já vão.
  if (speakAloud && settings.voiceCommitSpeak !== false) speak(answer.speech, settings.ttsVoice).catch(() => {});
  return answer;
}

const handlers = {
  'save-capture': (msg) => persistCapture(msg),
  'save-tabs': (msg) => saveTabs(msg.tabIds || [], msg),
  'save-topic': (msg) => saveTopic(msg),
  tldr: (msg) => openTldr(msg),
  'open-app': async (msg) => {
    await openApp(msg.hash || '');
    return { ok: true };
  },
  'quick-note': async () => {
    await openQuickNote();
    return { ok: true };
  },
  enrich: (msg) => enrich(msg.id),
  'commit-check': (msg) => answerCommitToday({ speak: msg.speak !== false }),
  // "Ouvir" nas Configurações: a voz escolhida, esperando o áudio acabar.
  speak: (msg) => speak(String(msg.text || '').slice(0, 600), msg.voice),
  // A escuta da frase de ativação (listen/control.js): configuração, estado, a frase ouvida, os comandos e recomeçar.
  ...initWake({
    urls: { app: APP_URL, note: NOTE_URL },
    openNote: openQuickNote,
    onCommand: async (command) => {
      if (command === 'commit') await answerCommitToday();
    },
  }),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !handlers[msg?.type]) return false;
  handlers[msg.type](msg, sender).then(
    (result) => sendResponse(result ?? { ok: true }),
    (error) => sendResponse({ error: String(error?.message || error) }),
  );
  return true;
});

// ---------- aula do dia e perguntas rápidas ----------
// A cada 10 min o alarme confere o que já devia ter saído hoje (lib/daily.js: dueReminders): a aula do dia na hora
// escolhida e as perguntas espalhadas entre o início e o fim do dia. O conteúdo vem do plano do workspace
// (plano/hoje.json, montado pelo scripts/plano-diario.mjs); sem ele, as perguntas saem das aulas que a extensão tem.

chrome.alarms.get(REMINDER_ALARM).then((alarm) => {
  if (!alarm) chrome.alarms.create(REMINDER_ALARM, { delayInMinutes: 1, periodInMinutes: 10 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REMINDER_ALARM) checkReminders().catch((error) => console.warn('Sinapse: lembretes', error));
});

function notifyStudy(id, title, message, contextMessage, button) {
  chrome.notifications
    .create(id, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message, contextMessage, buttons: [{ title: button }], priority: 1 })
    .catch(() => {});
}

async function checkReminders({ force = '' } = {}) {
  const config = await getReminders();
  const due = force ? { lesson: force === 'lesson', question: force === 'question' ? 0 : -1, state: (await getReminderState()) || {} } : dueReminders(config, await getReminderState());
  if (!force && !due.lesson && due.question < 0) {
    if ((await getReminderState())?.date !== due.state.date) await setReminderState(due.state);
    return;
  }
  await refreshPlanFiles();
  const plan = await loadPlan();
  const state = { ...due.state };
  if (due.lesson) {
    const lesson = lessonOfDay(plan.today, plan.trail, plan.lessons, plan.progress);
    if (lesson) notifyStudy(`lesson:${lesson.id}`, '📚 Aula do dia', lesson.title, `${lesson.minutes || '?'} min${plan.trail?.goal ? ` · ${plan.trail.goal}` : ''}`, '▶ Começar');
    if (!force) state.lesson = true;
  }
  if (due.question >= 0) {
    const pool = plan.today?.questions?.length ? plan.today.questions : pickQuestions({ lessons: plan.lessons, trail: plan.trail, progress: plan.progress });
    const question = pool[due.question % Math.max(1, pool.length)];
    // Já respondida ou pulada hoje, aqui ou no celular: não pergunta de novo.
    if (question && (force || !(await getDoneToday()).has(question.key))) notifyStudy(`quiz:${question.key}`, '❓ Pergunta rápida', question.q.replaceAll('`', ''), question.lessonTitle, 'Responder');
    if (!force) state.asked = due.question + 1;
  }
  if (!force) await setReminderState(state);
}

/** O popup da pergunta (quiz/): pequeno, no meio da última janela usada. */
async function openQuiz(key) {
  const url = `${QUIZ_URL}#${new URLSearchParams({ key })}`;
  const open = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(QUIZ_URL));
  if (open) {
    await chrome.tabs.update(open.id, { url });
    await chrome.windows.update(open.windowId, { focused: true, drawAttention: true });
    return;
  }
  const anchor = await chrome.windows.getLastFocused().catch(() => null);
  const placed =
    anchor && ['normal', 'maximized'].includes(anchor.state) && Number.isFinite(anchor.left)
      ? { left: Math.round(anchor.left + (anchor.width - QUIZ_WINDOW.width) / 2), top: Math.round(anchor.top + Math.max(48, (anchor.height - QUIZ_WINDOW.height) / 3)) }
      : {};
  const options = { url, type: 'popup', focused: true, ...QUIZ_WINDOW };
  await chrome.windows.create({ ...options, ...placed }).catch(() => chrome.windows.create(options));
}

async function onStudyNotification(id) {
  if (id.startsWith('lesson:')) await openApp(`#/aula/${id.slice('lesson:'.length)}`);
  else if (id.startsWith('quiz:')) await openQuiz(id.slice('quiz:'.length));
  else return;
  chrome.notifications.clear(id).catch(() => {});
}

chrome.notifications.onClicked.addListener((id) => onStudyNotification(id).catch(() => {}));
chrome.notifications.onButtonClicked.addListener((id) => onStudyNotification(id).catch(() => {}));

// "Testar" nas Configurações: mostra agora, sem contar como a de hoje.
handlers['reminder-test'] = (msg) => checkReminders({ force: msg.kind === 'question' ? 'question' : 'lesson' });
handlers['quiz-open'] = (msg) => openQuiz(String(msg.key || ''));
