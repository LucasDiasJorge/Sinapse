// Navegador ao lado: pesquisar no Google, perguntar ao ChatGPT, ao Claude, ao Gemini ou ao Perplexity, abrir o Gemini
// Notebook, ver vídeos e a Wikipédia sem sair da Sinapse, e salvar o que encontrar (☆). É um iframe na própria tela,
// com a sua conta do Chrome. As proteções que impedem um site de abrir dentro de outro (X-Frame-Options e CSP) saem só
// para os quadros desta aba, por uma regra de sessão do declarativeNetRequest; o endereço atual, voltar e avançar vêm
// do webNavigation. O que não abrir aqui (alguns logins) abre numa aba do Chrome pelo ↗. A Sinapse também o usa para
// perguntar às IAs e ler a resposta (ai-browser.js): run() roda um script no site aberto e banner() mostra o andamento.
import * as store from './store.js';
import { copyText, html } from '../lib/dom.js';
import { injectPrompt, runInAiPage } from '../lib/ai.js';
import { normalizeUrl } from '../lib/util.js';
import { toast } from './ui.js';
import { windowControlsHtml } from './window-frame.js';

const RULE_BASE = 1000;
const RULE_SPAN = 100_000;
const MIN_WIDTH = 340;
const MIN_READING = 420;
// Pedidos maiores que isso não vão no endereço (os sites recusam endereços longos): a Sinapse escreve no campo da IA.
const MAX_URL_PROMPT = 1800;
// A página que só o quadro do navegador abre, para o webNavigation dizer qual é o id dele: outros quadros da tela (o
// player do YouTube, a página original de um estudo) também avisam quando navegam e não podem ser confundidos com ele.
const MARK_URL = 'data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Ctitle%3ESinapse%3C%2Ftitle%3E';
const MARK_WAIT_MS = 5000;

const enc = encodeURIComponent;
// search: pesquisa pelo endereço; ai: o que estiver escrito vira pergunta (pelo endereço com ask, senão escrita no campo).
// Sem nenhum dos dois (Gemini Notebook), o texto é copiado, para colar lá como fonte ou pergunta.
export const SITES = [
  { id: 'google', name: 'Google', home: 'https://www.google.com/', search: (q) => `https://www.google.com/search?q=${enc(q)}` },
  { id: 'chatgpt', name: 'ChatGPT', home: 'https://chatgpt.com/', ai: true, ask: (q) => `https://chatgpt.com/?q=${enc(q)}` },
  { id: 'claude', name: 'Claude', home: 'https://claude.ai/new', ai: true },
  { id: 'gemini', name: 'Gemini', home: 'https://gemini.google.com/app', ai: true },
  { id: 'notebook', name: 'Gemini Notebook', home: 'https://notebook.google.com/', tip: 'Abrir o Gemini Notebook (o antigo NotebookLM). O que estiver escrito acima é copiado, para colar lá como fonte ou pergunta' },
  { id: 'perplexity', name: 'Perplexity', home: 'https://www.perplexity.ai/', ai: true, ask: (q) => `https://www.perplexity.ai/search?q=${enc(q)}` },
  { id: 'youtube', name: 'YouTube', home: 'https://www.youtube.com/', search: (q) => `https://www.youtube.com/results?search_query=${enc(q)}` },
  { id: 'wikipedia', name: 'Wikipédia', home: 'https://pt.wikipedia.org/', search: (q) => `https://pt.wikipedia.org/w/index.php?search=${enc(q)}` },
];
const siteById = (id) => SITES.find((site) => site.id === id) || null;

// O que os sites do quadro podem usar, cada recurso com a sua lista de origens: sem ela, ele vale só para a origem do
// src, e o src do quadro é sempre a página-marca (as navegações são por location.replace), então nenhum site o teria.
// Microfone, câmera, tela e ler a área de transferência usam a permissão da Sinapse, que o Chrome não pergunta de novo
// a cada site do quadro: só os sites dos botões os recebem. Os outros sites usam esses recursos numa aba (↗).
const OPEN_FEATURES = ['clipboard-write', 'fullscreen', 'autoplay', 'encrypted-media', 'picture-in-picture', 'web-share'];
const TRUSTED_FEATURES = ['microphone', 'camera', 'display-capture', 'clipboard-read'];
const TRUSTED_ORIGINS = [...new Set(SITES.map((site) => new URL(site.home).origin))].join(' ');
const FRAME_ALLOW = [...OPEN_FEATURES.map((feature) => `${feature} *`), ...TRUSTED_FEATURES.map((feature) => `${feature} ${TRUSTED_ORIGINS}`)].join('; ');

/** O texto da barra de endereço: um endereço (com ou sem https://) ou uma pesquisa. */
export function toUrl(text) {
  const value = String(text || '').trim();
  if (/^https?:\/\/\S+$/i.test(value)) return value;
  if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/\S*)?$/i.test(value)) return `https://${value}`;
  return null;
}

const favicon = (url) => {
  const icon = new URL(chrome.runtime.getURL('/_favicon/'));
  icon.searchParams.set('pageUrl', url);
  icon.searchParams.set('size', '32');
  return icon.href;
};

const ruleIdFor = (tabId) => RULE_BASE + (tabId % RULE_SPAN);

/** Libera os sites dentro dos quadros desta aba (e só dela); limpa as regras de abas que já fecharam. */
async function allowFramesIn(tabId) {
  const id = ruleIdFor(tabId);
  const stale = [];
  for (const rule of await chrome.declarativeNetRequest.getSessionRules()) {
    const owner = rule.condition?.tabIds?.[0];
    if (rule.id !== id && rule.id >= RULE_BASE && rule.id < RULE_BASE + RULE_SPAN && !(await chrome.tabs.get(owner).catch(() => null))) stale.push(rule.id);
  }
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id, ...stale],
    addRules: [
      {
        id,
        priority: 2,
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'x-frame-options', operation: 'remove' },
            { header: 'content-security-policy', operation: 'remove' },
          ],
        },
        condition: { tabIds: [tabId], resourceTypes: ['sub_frame'] },
      },
    ],
  });
}

/** O estudo da biblioteca com este endereço (o mesmo endereço normalizado), ou null. */
export const savedItemFor = (url) => {
  const wanted = url ? normalizeUrl(url) : '';
  return (wanted && store.allItems().find((item) => item.canonicalUrl === wanted)) || null;
};

/**
 * Monta o navegador em el. root ganha a classe has-web com ele aberto; split é o divisor arrastável.
 * prefsKey: onde ficam aberto ou fechado, a largura e o último endereço. area() → a largura dividida entre o conteúdo e
 * o navegador. context() → { title, itemId } do que está aberto na tela (sugestões e "salvar ligado ao estudo").
 * onToggle(aberto) avisa quando abre, fecha ou muda de largura. onSave(tipo, navegador): o ☆ e o menu de salvar.
 */
export function createWebPanel(el, { root, split, prefsKey = 'estudoteca:web', area = () => root.clientWidth, context = () => ({}), onToggle = () => {}, onSave = null }) {
  let tabId = null;
  let frameId = null;
  let ready = null;
  let list = [];
  let index = -1;
  let pending = null;
  let pendingPrompt = null;
  let shown = '';
  let commits = 0;
  let docUrl = '';
  let markSeen = null;
  let alive = true;

  const readPrefs = () => {
    try {
      return { open: false, width: 0, url: '', ...JSON.parse(localStorage.getItem(prefsKey) || '{}') };
    } catch {
      return { open: false, width: 0, url: '' };
    }
  };
  const savePrefs = (patch) => localStorage.setItem(prefsKey, JSON.stringify({ ...readPrefs(), ...patch }));

  el.innerHTML = String(html`
    <div class="web-bar">
      <button class="icon-btn" type="button" data-web="back" title="Voltar" aria-label="Voltar" disabled>←</button>
      <button class="icon-btn" type="button" data-web="forward" title="Avançar" aria-label="Avançar" disabled>→</button>
      <button class="icon-btn" type="button" data-web="reload" title="Recarregar" aria-label="Recarregar">↻</button>
      <form class="web-address" id="web-form" autocomplete="off">
        <input type="text" id="web-q" spellcheck="false" placeholder="Pesquisar no Google ou digitar um endereço" aria-label="Pesquisar ou digitar um endereço" />
      </form>
      ${onSave
        ? html`<span class="web-save-group">
            <button class="icon-btn web-save" type="button" data-web="save" title="Salvar esta página na biblioteca" aria-label="Salvar esta página" disabled>☆</button>
            <details class="menu menu-right web-save-menu">
              <summary class="icon-btn web-save-more" title="Mais formas de salvar: ligada ao estudo aberto, ou um trecho selecionado nas notas" aria-label="Mais formas de salvar">▾</summary>
              <div class="menu-list" id="web-save-list"></div>
            </details>
          </span>`
        : ''}
      <button class="icon-btn" type="button" data-web="home" title="Início do navegador" aria-label="Início do navegador">⌂</button>
      <button class="icon-btn" type="button" data-web="external" title="Abrir esta página numa aba do Chrome" aria-label="Abrir numa aba">↗</button>
      <button class="icon-btn" type="button" data-web="close" title="Fechar o navegador" aria-label="Fechar o navegador">×</button>
      ${windowControlsHtml()}
    </div>
    <nav class="web-sites" aria-label="Sites">
      ${SITES.map((site) => html`<button class="web-site" type="button" data-site="${site.id}" title="${site.tip || (site.ai ? `Perguntar ao ${site.name} (o que estiver escrito acima vai como pergunta)` : `Pesquisar no ${site.name} (o que estiver escrito acima)`)}"><img src="${favicon(site.home)}" alt="" width="14" height="14" />${site.name}</button>`)}
    </nav>
    <div class="web-stage">
      <div class="web-banner" id="web-banner" role="status" hidden></div>
      <div class="web-home" id="web-home"></div>
      <iframe
        class="web-page"
        id="web-page"
        title="Navegador"
        hidden
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-storage-access-by-user-activation allow-presentation"
        allow="${FRAME_ALLOW}"
        referrerpolicy="strict-origin-when-cross-origin"
      ></iframe>
      <div class="web-loading" id="web-loading" hidden></div>
      <div class="web-error" id="web-error" hidden></div>
    </div>`);
  const frame = el.querySelector('#web-page');
  const input = el.querySelector('#web-q');
  const home = el.querySelector('#web-home');
  const loading = el.querySelector('#web-loading');
  const errorBox = el.querySelector('#web-error');
  const bannerEl = el.querySelector('#web-banner');
  const saveButton = el.querySelector('[data-web="save"]');
  const saveMenu = el.querySelector('.web-save-menu');

  const isOpen = () => root.classList.contains('has-web');
  const current = () => (index >= 0 && !frame.hidden ? list[index] : '');

  const showAddress = (url) => {
    shown = url;
    if (document.activeElement !== input) input.value = url;
  };

  /** ☆ vira ★ quando o endereço aberto já está na biblioteca. */
  const refreshSaved = () => {
    if (!saveButton) return;
    const url = current();
    const item = savedItemFor(url);
    saveButton.disabled = !/^https?:/i.test(url);
    saveButton.textContent = item ? '★' : '☆';
    saveButton.classList.toggle('is-on', !!item);
    saveButton.title = item ? `Já está na biblioteca: ${item.title}` : 'Salvar esta página na biblioteca (com o texto, para ler e estudar depois)';
  };

  const drawSaveMenu = () => {
    const box = el.querySelector('#web-save-list');
    if (!box) return;
    const { itemId = '' } = context();
    const study = itemId ? store.getItem(itemId) : null;
    const name = study ? (study.title.length > 46 ? `${study.title.slice(0, 44)}…` : study.title) : '';
    box.innerHTML = String(html`
      <button class="menu-item" type="button" data-save="page">☆ Salvar a página na biblioteca</button>
      ${study ? html`<button class="menu-item" type="button" data-save="link" title="Salva a página e a liga a este estudo (aparece nos estudos ligados e no grafo)">🔗 Salvar ligada a “${name}”</button>` : ''}
      ${study ? html`<button class="menu-item" type="button" data-save="quote-study" title="Selecione um trecho na página do navegador antes">❝ Trecho selecionado → notas de “${name}”</button>` : ''}
      <button class="menu-item" type="button" data-save="quote-note" title="Selecione um trecho na página do navegador antes">🗒 Trecho selecionado → nova anotação</button>`);
  };

  const updateButtons = () => {
    el.querySelector('[data-web="back"]').disabled = index <= 0;
    el.querySelector('[data-web="forward"]').disabled = index >= list.length - 1;
    const host = (() => {
      try {
        return new URL(current()).hostname;
      } catch {
        return '';
      }
    })();
    for (const button of el.querySelectorAll('[data-site]')) {
      const site = siteById(button.dataset.site);
      button.classList.toggle('is-on', !!host && new URL(site.home).hostname === host);
    }
    refreshSaved();
  };

  const drawHome = () => {
    const { title = '' } = context();
    const ai = siteById(store.settings().aiProvider) || siteById('chatgpt');
    const topic = title.length > 90 ? `${title.slice(0, 88)}…` : title;
    const suggestions = topic
      ? [
          ['google', 'search', topic, `🔎 Pesquisar “${topic}” no Google`],
          [ai.id, 'ask', `Explique de forma didática, em português do Brasil, os conceitos principais de "${title}": o que é, por que importa, um exemplo e os erros mais comuns.`, `✨ Pedir ao ${ai.name} uma explicação de “${topic}”`],
          ['youtube', 'search', topic, `▶ Vídeos sobre “${topic}” no YouTube`],
          ['wikipedia', 'search', topic, `📚 “${topic}” na Wikipédia`],
        ]
      : [];
    home.innerHTML = String(html`
      <div class="web-home-in">
        <h2>Pesquise, pergunte e salve sem sair da Sinapse</h2>
        <p class="muted">Escreva na barra de cima e tecle Enter para pesquisar no Google, ou clique num site: com algo escrito, ele recebe a pergunta. Achou algo bom? O ☆ salva a página na biblioteca, com o texto para ler depois.</p>
        ${suggestions.length
          ? html`<div class="web-suggest">${suggestions.map(([site, kind, text, label]) => html`<button class="web-suggestion" type="button" data-go="${kind}" data-go-site="${site}" data-go-text="${text}">${label}</button>`)}</div>`
          : ''}
        <p class="small faint">Os sites abrem com a sua conta do Chrome. Se algum não abrir aqui, use ↗ para abrir numa aba.</p>
      </div>`);
  };

  const showFrame = (on) => {
    frame.hidden = !on;
    home.hidden = on;
    if (!on) {
      loading.hidden = true;
      errorBox.hidden = true;
    }
    updateButtons();
  };

  const showError = (message) => {
    errorBox.innerHTML = String(html`<span>${message}</span><button class="btn btn-sm" type="button" data-web="external">↗ Abrir numa aba</button>`);
    errorBox.hidden = false;
  };

  /**
   * Uma faixa no topo do navegador com o que a Sinapse está fazendo nele (ex.: esperando a resposta da IA).
   * { text, busy, actions: [{ label, onClick, primary }] }; null tira a faixa.
   */
  const banner = (state) => {
    if (!state) {
      bannerEl.hidden = true;
      bannerEl.replaceChildren();
      return;
    }
    bannerEl.innerHTML = String(html`
      ${state.busy ? html`<span class="spinner" aria-hidden="true"></span>` : ''}
      <span class="web-banner-text">${state.text}</span>
      ${(state.actions || []).map((action, i) => html`<button class="btn btn-sm${action.primary ? ' btn-primary' : ' btn-ghost'}" type="button" data-banner="${String(i)}">${action.label}</button>`)}`);
    bannerEl.hidden = false;
    bannerEl.onclick = (event) => {
      const i = event.target.closest('[data-banner]')?.dataset.banner;
      if (i != null) state.actions[Number(i)]?.onClick();
    };
  };

  const target = () => (tabId != null && frameId != null && !frame.hidden ? { tabId, frameIds: [frameId] } : null);

  /** Roda func(...args) no site aberto (precisa ser autocontida, como no chrome.scripting) e devolve o resultado. */
  const run = (func, args = [], timeoutMs) => {
    const where = target();
    if (!where) return Promise.reject(new Error('O navegador ainda não abriu nenhum site.'));
    return runInAiPage(where, func, args, timeoutMs);
  };

  const injectPending = async () => {
    const job = pendingPrompt;
    // Só numa página de verdade (a página-marca e as de erro também disparam o load do quadro).
    if (!job || frameId == null || !alive || !/^https?:/i.test(docUrl)) return;
    pendingPrompt = null;
    try {
      await run(injectPrompt, [job.prompt, store.settings().autoSend !== false], 45_000);
    } catch (error) {
      await copyText(job.prompt);
      toast(`Não deu para escrever no ${job.name} aqui (${error.message}). O pedido foi copiado: clique no campo e use Ctrl+V.`, { type: 'error', timeout: 9000 });
    }
  };

  // Navegações do quadro (cliques em links dentro dele também): o endereço, voltar e avançar. Só as do quadro do
  // navegador: o id dele vem da página-marca; sem ela (webNavigation que não avisou), o primeiro que navegar a pedido.
  const isOurs = (details) => details.tabId === tabId && (frameId != null ? details.frameId === frameId : details.parentFrameId === 0 && !!pending);
  const onCommitted = (details) => {
    if (details.tabId !== tabId) return;
    if (details.url === MARK_URL && details.parentFrameId === 0 && frameId == null) {
      frameId = details.frameId;
      docUrl = details.url;
      markSeen?.();
      return;
    }
    if (!isOurs(details)) return;
    docUrl = details.url;
    if (!/^https?:/i.test(details.url) || (frame.hidden && !pending)) return;
    frameId = details.frameId;
    commits++;
    errorBox.hidden = true;
    const redirect = details.transitionQualifiers?.includes('client_redirect');
    if (pending === 'step' || ((pending === 'replace' || redirect) && index >= 0)) list[index] = details.url;
    else if (list[index] !== details.url) {
      list = list.slice(0, index + 1);
      list.push(details.url);
      index = list.length - 1;
    }
    pending = null;
    showAddress(details.url);
    updateButtons();
    savePrefs({ url: details.url });
  };
  const onHistory = (details) => {
    if (frameId == null || !isOurs(details) || index < 0) return;
    docUrl = details.url;
    list[index] = details.url;
    showAddress(details.url);
    updateButtons();
    savePrefs({ url: details.url });
  };
  const onError = (details) => {
    if (!isOurs(details) || /ERR_ABORTED/.test(details.error)) return;
    loading.hidden = true;
    showError(`Este site não abriu aqui (${details.error.replace(/^net::/, '')}).`);
  };

  /** Abre a página-marca no quadro e guarda o id dele, que é o mesmo em todas as navegações seguintes do quadro. */
  const findFrame = async () => {
    if (frameId != null) return;
    const seen = new Promise((resolve) => {
      markSeen = resolve;
    });
    frame.src = MARK_URL;
    const deadline = Date.now() + MARK_WAIT_MS;
    while (frameId == null && alive && Date.now() < deadline) {
      await Promise.race([seen, new Promise((resolve) => setTimeout(resolve, 300))]);
      if (frameId != null) break;
      // O aviso pode ter passado antes de a Sinapse escutar: a lista de quadros da aba também diz.
      const frames = (await chrome.webNavigation?.getAllFrames({ tabId }).catch(() => null)) || [];
      const mark = frames.find((f) => f.parentFrameId === 0 && f.url === MARK_URL);
      if (mark && frameId == null) frameId = mark.frameId;
    }
    markSeen = null;
  };

  const prepare = () => {
    ready ||= (async () => {
      tabId = (await chrome.tabs.getCurrent())?.id ?? null;
      if (tabId == null) return;
      chrome.webNavigation?.onCommitted.addListener(onCommitted);
      chrome.webNavigation?.onHistoryStateUpdated.addListener(onHistory);
      chrome.webNavigation?.onErrorOccurred.addListener(onError);
      try {
        await allowFramesIn(tabId);
      } catch (error) {
        console.warn('Sinapse: sem a regra que libera sites no navegador', error);
      }
      await findFrame();
    })();
    return ready;
  };

  /** Abre url no quadro. mode: 'push' (nova entrada), 'step' (voltar/avançar) ou 'replace' (recarregar). */
  const navigate = async (url, mode = 'push') => {
    if (!isOpen()) setOpen(true);
    await prepare();
    if (!alive) return;
    pending = mode;
    errorBox.hidden = true;
    loading.hidden = false;
    showFrame(true);
    showAddress(url);
    // location.replace não deixa entradas no histórico da janela: o "voltar" do app continua voltando telas do app.
    if (frame.getAttribute('src')) {
      try {
        frame.contentWindow.location.replace(url);
        return;
      } catch {
        // quadro numa página de erro: troca o src
      }
    }
    frame.src = url;
  };

  const search = (text, siteId = 'google') => {
    const site = siteById(siteId) || SITES[0];
    const query = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!query) return navigate(site.home);
    if (site.ai) return ask(query, site.id);
    if (!site.search) {
      copyText(query).then((copied) => copied && toast(`Texto copiado: cole no ${site.name} (Ctrl+V).`, { timeout: 4000 }));
      return navigate(site.home);
    }
    return navigate(site.search(query));
  };

  /** Uma pergunta para a IA: pelo endereço quando o site aceita (ChatGPT, Perplexity), senão escrita no campo dela. */
  const ask = (prompt, siteId) => {
    const site = siteById(siteId) || siteById(store.settings().aiProvider) || siteById('chatgpt');
    const text = String(prompt || '').trim();
    if (!text) return navigate(site.home);
    if (site.ask && text.length <= MAX_URL_PROMPT) return navigate(site.ask(text));
    pendingPrompt = { prompt: text, name: site.name };
    return navigate(site.home);
  };

  const goHome = () => {
    drawHome();
    showFrame(false);
    input.value = '';
    shown = '';
    input.focus();
  };

  const widthFor = (value) => Math.round(Math.min(Math.max(MIN_WIDTH, value), Math.max(MIN_WIDTH, area() - MIN_READING)));
  const applyWidth = (value) => root.style.setProperty('--web-w', `${widthFor(value || area() * 0.42)}px`);

  function setOpen(on) {
    if (on === isOpen()) {
      if (on) applyWidth(readPrefs().width);
      return;
    }
    root.classList.toggle('has-web', on);
    savePrefs({ open: on });
    if (on) {
      applyWidth(readPrefs().width);
      prepare();
      if (index < 0 && frame.hidden) drawHome();
    }
    onToggle(on);
  }

  const toggle = () => {
    if (isOpen()) setOpen(false);
    else {
      setOpen(true);
      const last = readPrefs().url;
      if (index < 0 && last) navigate(last);
      else if (index < 0) input.focus();
    }
  };

  const onClick = (event) => {
    const site = event.target.closest('[data-site]');
    if (site) {
      const typed = input.value.trim();
      // O que está escrito e não é o endereço atual: vai como pesquisa ou pergunta para o site clicado.
      if (typed && typed !== shown && !toUrl(typed)) search(typed, site.dataset.site);
      else navigate(siteById(site.dataset.site).home);
      return;
    }
    const go = event.target.closest('[data-go]');
    if (go) {
      if (go.dataset.go === 'ask') ask(go.dataset.goText, go.dataset.goSite);
      else search(go.dataset.goText, go.dataset.goSite);
      return;
    }
    const saving = event.target.closest('[data-save]')?.dataset.save;
    if (saving) {
      onSave?.(saving, api);
      return;
    }
    const action = event.target.closest('[data-web]')?.dataset.web;
    if (action === 'back' && index > 0) {
      index -= 1;
      navigate(list[index], 'step');
    } else if (action === 'forward' && index < list.length - 1) {
      index += 1;
      navigate(list[index], 'step');
    } else if (action === 'reload' && current()) navigate(current(), 'replace');
    else if (action === 'home') goHome();
    else if (action === 'save') onSave?.('page', api);
    else if (action === 'external') {
      const url = current() || toUrl(input.value);
      if (url) chrome.tabs.create({ url });
    } else if (action === 'close') setOpen(false);
  };

  const onSubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.blur();
    const url = toUrl(text);
    if (url) navigate(url);
    else search(text);
  };

  const onKey = (event) => {
    if (event.key === 'Escape' && event.target === input) {
      event.stopPropagation();
      input.value = shown;
      input.blur();
    }
  };

  const onLoad = () => {
    loading.hidden = true;
    injectPending();
  };

  // Divisor: arrastar muda a largura (o quadro não pode roubar o ponteiro no meio do arrasto).
  const onSplitDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    split.setPointerCapture(event.pointerId);
    root.classList.add('is-web-resizing');
    const right = root.getBoundingClientRect().right;
    const move = (e) => applyWidth(right - e.clientX);
    const end = (e) => {
      split.removeEventListener('pointermove', move);
      split.removeEventListener('pointerup', end);
      split.removeEventListener('pointercancel', end);
      root.classList.remove('is-web-resizing');
      const width = widthFor(right - e.clientX);
      applyWidth(width);
      savePrefs({ width });
      onToggle(true);
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', end);
    split.addEventListener('pointercancel', end);
  };
  const onSplitReset = () => {
    savePrefs({ width: 0 });
    applyWidth(0);
    onToggle(true);
  };
  // A janela mudou de tamanho: a largura guardada continua, desde que sobre espaço para o conteúdo.
  const onResize = () => {
    if (isOpen()) applyWidth(readPrefs().width);
  };

  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  el.querySelector('#web-form').addEventListener('submit', onSubmit);
  input.addEventListener('focus', () => input.select());
  frame.addEventListener('load', onLoad);
  split.addEventListener('pointerdown', onSplitDown);
  split.addEventListener('dblclick', onSplitReset);
  saveMenu?.addEventListener('toggle', () => saveMenu.open && drawSaveMenu());
  window.addEventListener('resize', onResize);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length) refreshSaved();
  });

  const restore = () => {
    const prefs = readPrefs();
    if (!prefs.open) return;
    setOpen(true);
    if (prefs.url) navigate(prefs.url);
  };

  const api = {
    isOpen,
    toggle,
    open: () => setOpen(true),
    close: () => setOpen(false),
    restore,
    search,
    ask,
    navigate,
    banner,
    run,
    target,
    /** Prepara o navegador (a aba e a regra que libera os sites); resolve quando ele pode abrir sites. */
    ready: () => prepare(),
    /** Quantas páginas o quadro já abriu: muda a cada documento novo (para saber que uma navegação chegou). */
    commits: () => commits,
    /** O endereço aberto agora ('' na tela de início). */
    currentUrl: current,
    /** O título da página aberta (do próprio site). */
    pageTitle: () => run(() => document.title, [], 5000).catch(() => ''),
    refreshSaved,
    destroy() {
      alive = false;
      unsubscribe();
      window.removeEventListener('resize', onResize);
      chrome.webNavigation?.onCommitted.removeListener(onCommitted);
      chrome.webNavigation?.onHistoryStateUpdated.removeListener(onHistory);
      chrome.webNavigation?.onErrorOccurred.removeListener(onError);
      if (tabId != null) chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleIdFor(tabId)] }).catch(() => {});
    },
  };
  return api;
}
