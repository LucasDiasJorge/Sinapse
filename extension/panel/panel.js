// Painel lateral da Sinapse (chrome.sidePanel), à direita, como o Gemini no Chrome. Acompanha a aba ativa da
// janela e mostra o que dá para fazer com ela: salvar com área e subcategorias, ver e mudar o que já está na
// biblioteca (com a 🎯 nota da IA chegando ao vivo), TL;DR com IA, salvar as abas da janela e anotar tópicos.
// Aberto numa aba comum (ex.: nos testes), acompanha a última aba usada da janela.
import * as db from '../lib/db.js';
import { extractFromTab, buildFromExtraction, buildFromLink, canCapture } from '../lib/capture.js';
import { STATUSES, TYPES, typeById, statusById } from '../lib/taxonomy.js';
import { buildTldrPrompt } from '../lib/prompt.js';
import { fetchTranscript, preferredLangs } from '../lib/youtube.js';
import { hintKeyForItem } from '../lib/classifier.js';
import { AUTO_SCORE_FAILED_KEY, AUTO_SCORE_PAUSE_MS, aiScore, needsAutoScore, withStatus } from '../lib/insights.js';
import { providerOf } from '../lib/ai.js';
import { html, $, applyAppearance, applyTheme, copyText, sendMessage, installImageFallback } from '../lib/dom.js';
import { watchAccent } from '../lib/accent.js';
import {
  debounce,
  fileNameOf,
  faviconUrl,
  formatMinutes,
  hostOf,
  isFileUrl,
  isHttpUrl,
  isLocalStudyFile,
  localPath,
  looksLikePdf,
  normalizeUrl,
  pdfUrlOf,
  relativeTime,
  uniqueStrings,
} from '../lib/util.js';

const EXTENSION_URL = chrome.runtime.getURL('');
const AUDIO_FILE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const RECENT_MAX = 4;
// Avisos ("Salvo", "Abrimos o Claude") sobrevivem à troca de tela que vem logo depois deles.
const FLASH_MS = 8000;

const main = document.getElementById('main');
const state = {
  meta: null,
  windowId: null,
  selfTabId: null,
  tab: null,
  view: '',
  // Cada leitura da aba ganha um número: a que terminar depois de outra começar é descartada.
  seq: 0,
  extraction: null,
  draft: null,
  existing: null,
  subs: [],
  asPlaylist: false,
  busy: false,
  flash: null,
  bulk: null,
  scoreFailure: null,
  // A próxima tela entra com animação (só quando a aba ou a página muda).
  animate: false,
};

const categoryOf = (id) => state.meta.categories.find((c) => c.id === id) || state.meta.categories.find((c) => c.id === 'outros');

// ---------- moldura ----------

function flash(type, text) {
  state.flash = { type, text, until: Date.now() + FLASH_MS };
}

function flashBox() {
  const current = state.flash;
  if (!current || Date.now() > current.until) return '';
  return html`<div class="pn-flash ${current.type}" role="status">${current.type === 'ok' ? html`<span class="pn-check" aria-hidden="true">✓</span>` : ''}<span class="grow">${current.text}</span></div>`;
}

/** Troca o conteúdo do painel; as ferramentas (salvar todas e recentes) vêm sempre no fim. */
function setMain(content) {
  main.classList.toggle('pn-enter', state.animate);
  state.animate = false;
  main.innerHTML = String(html`${flashBox()}${content}<div class="pn-tools" id="pn-tools"></div>`);
  refreshTools().catch((e) => console.warn('Sinapse: ferramentas do painel', e));
}

function showError(error) {
  const box = document.createElement('div');
  box.className = 'pn-flash error';
  box.setAttribute('role', 'alert');
  box.textContent = `Algo deu errado: ${error?.message || error}`;
  main.prepend(box);
  main.scrollTop = 0;
}

// O painel continua aberto: a tela principal vira a aba ativa e o painel passa a acompanhá-la.
const openApp = (hash) => sendMessage({ type: 'open-app', hash });

const starToggle = (id, on) =>
  html`<button type="button" class="pn-pill pn-fit is-star${on ? ' is-on' : ''}" id="${id}" aria-pressed="${String(on)}">★ Importante</button>`;
const isPressed = (selector) => $(selector)?.getAttribute('aria-pressed') === 'true';

function bindToggle(selector, onChange) {
  $(selector)?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    const on = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('is-on', on);
    onChange?.(on);
  });
}

function bindPills(selector, onPick) {
  const buttons = main.querySelectorAll(`${selector} [data-status]`);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const other of buttons) {
        other.classList.toggle('is-on', other === button);
        other.setAttribute('aria-pressed', String(other === button));
      }
      onPick?.(button.dataset.status);
    });
  }
}

const statusPills = (id, ids, current) =>
  html`<div class="pn-pills" id="${id}" role="group" aria-label="Status">${ids.map((s) => {
    const status = statusById(s);
    return html`<button type="button" class="pn-pill is-${s}${current === s ? ' is-on' : ''}" data-status="${s}" aria-pressed="${String(current === s)}">${status.icon} ${status.label}</button>`;
  })}</div>`;

/** O cartão da página aberta: miniatura (ou ícone), site, tipo, título e detalhes. */
function pageCard({ url, thumbnail = '', icon = '', type, title, meta = [], badge = '', extra = '' }) {
  const site = isHttpUrl(url) ? html`<img src="${faviconUrl(url, 32)}" alt="" /><span class="ellipsis">${hostOf(url)}</span>` : html`<span class="ellipsis" title="${localPath(url)}">${localPath(url)}</span>`;
  const typeChip = html`<span class="pn-type">${type.icon} ${type.label}</span>`;
  const details = meta.filter(Boolean);
  return html`
    <article class="pn-card pn-page">
      ${thumbnail
        ? html`<div class="pn-page-media"><img src="${thumbnail}" data-fallback="${faviconUrl(url, 64)}" alt="" referrerpolicy="no-referrer" />${typeChip}</div>`
        : html`<div class="pn-page-icon" aria-hidden="true">${icon || type.icon}</div>`}
      <div class="pn-page-body">
        <div class="pn-site">${site}${thumbnail ? '' : typeChip}${badge}</div>
        ${title}
        ${details.length ? html`<div class="pn-meta">${details.map((detail) => html`<span>${detail}</span>`)}</div>` : ''}
        ${extra}
      </div>
    </article>`;
}

const aiChips = () => html`
  <p class="pn-section-title">Com IA</p>
  <div class="pn-ai" role="group" aria-label="TL;DR com IA">
    <button class="pn-ai-chip" type="button" data-ai="claude" title="Salva o conteúdo, copia o prompt e abre o Claude numa nova aba">✨ Resumir com Claude</button>
    <button class="pn-ai-chip" type="button" data-ai="chatgpt" title="Salva o conteúdo, copia o prompt e abre o ChatGPT numa nova aba">✨ Resumir com ChatGPT</button>
  </div>`;

function bindAi() {
  for (const button of main.querySelectorAll('[data-ai]')) button.addEventListener('click', () => tldr(button.dataset.ai));
}

// ---------- qual aba o painel acompanha ----------

/** A aba ativa da janela; aberto numa aba comum, a última usada antes dele. */
async function targetTab() {
  const [active] = await chrome.tabs.query({ active: true, windowId: state.windowId });
  if (active && active.id !== state.selfTabId) return active;
  const others = (await chrome.tabs.query({ windowId: state.windowId })).filter((tab) => tab.id !== state.selfTabId);
  return others.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

async function load() {
  const seq = ++state.seq;
  const tab = await targetTab();
  if (seq !== state.seq) return;
  Object.assign(state, { tab, extraction: null, draft: null, existing: null, subs: [], asPlaylist: false, animate: true });
  const url = tab?.url || '';
  const show = (view, render) => {
    state.view = view;
    return render();
  };
  if (url.startsWith(EXTENSION_URL)) return show('app', renderAppTab);
  if (isLocalStudyFile(url)) return show('file', renderLocalFile);
  if (!tab || !canCapture(url)) return show('unsupported', renderUnsupported);
  const existing = await db.findItemByUrl(url);
  if (seq !== state.seq) return;
  if (existing) {
    state.existing = existing;
    return show('existing', renderExisting);
  }
  if (looksLikePdf(url)) return show('pdf', renderWebPdf);
  show('loading', renderLoading);
  const extraction = await extractFromTab(tab);
  if (seq !== state.seq) return;
  state.extraction = extraction;
  // PDF sem ".pdf" no endereço (ex.: download?id=42): o tipo do documento entrega.
  if (/pdf/i.test(extraction.contentType || '')) return show('pdf', renderWebPdf);
  rebuildDraft();
  return show('form', renderForm);
}

const reload = debounce(() => load().catch(showError), 150);

// ---------- estados sem formulário ----------

function renderLoading() {
  main.classList.add('pn-enter');
  main.innerHTML = String(html`
    <article class="pn-card pn-page" aria-busy="true" aria-label="Lendo a página">
      <div class="pn-skel pn-skel-media"></div>
      <div class="pn-page-body">
        <div class="pn-skel pn-skel-line" style="width:45%"></div>
        <div class="pn-skel pn-skel-line" style="width:92%"></div>
        <div class="pn-skel pn-skel-line" style="width:70%"></div>
      </div>
    </article>
    <p class="pn-hint">Lendo a página: título, tipo, área sugerida e subcategorias…</p>`);
}

function renderUnsupported() {
  const local = isFileUrl(state.tab?.url);
  setMain(html`
    <section class="pn-card pn-empty">
      <div class="pn-empty-icon" aria-hidden="true">${local ? '📄' : '🔒'}</div>
      <h2>${local ? 'Este arquivo não entra na Sinapse' : 'Esta página não pode ser salva'}</h2>
      <p>${local ? 'Do computador, a Sinapse guarda PDFs, vídeos e áudios.' : 'Páginas internas do Chrome e da Chrome Web Store não podem ser lidas por extensões.'}</p>
      <p class="small">Abra um artigo, vídeo, curso, documentação ou PDF: o painel acompanha a aba e mostra como salvá-la.</p>
      <button class="pn-secondary" id="go-app" type="button">📚 Abrir a Sinapse</button>
    </section>`);
  $('#go-app').addEventListener('click', () => openApp('#/painel'));
}

function renderAppTab() {
  setMain(html`
    <section class="pn-card pn-empty">
      <div class="pn-empty-icon" aria-hidden="true">📚</div>
      <h2>Você está na Sinapse</h2>
      <p>Abra um artigo, vídeo, curso, documentação ou PDF em outra aba: o painel acompanha a aba e mostra como salvá-la.</p>
    </section>`);
}

// ---------- PDF (do computador ou da web), vídeo e áudio ----------

/** A tela principal guarda o arquivo (só ela tem o leitor de PDF) e abre o estudo. */
const importHash = (src, important = false) => `#/importar?${new URLSearchParams({ src, ...(important ? { important: '1' } : {}), t: String(Date.now()) })}`;

/** Título da aba, se já for o do PDF: antes de ler o arquivo, o Chrome mostra o nome do arquivo ou o endereço. */
function realTitle(tab) {
  const title = String(tab?.title || '').trim();
  let url = String(tab?.url || '');
  try {
    url = decodeURIComponent(url);
  } catch {
    // endereço com % solto: compara como veio
  }
  return title && !url.includes(title) ? title : '';
}

async function renderLocalFile() {
  const seq = state.seq;
  const url = state.tab.url;
  const name = fileNameOf(url);
  const isPdf = /\.pdf$/i.test(name);
  const icon = isPdf ? '📕' : AUDIO_FILE.test(name) ? '🎧' : '🎬';
  const allowed = await chrome.extension.isAllowedFileSchemeAccess();
  if (seq !== state.seq) return;
  setMain(html`
    ${pageCard({ url, icon, type: { icon, label: isPdf ? 'PDF do computador' : 'Arquivo do computador' }, title: html`<div class="pn-title">${realTitle(state.tab) || name}</div>` })}
    ${allowed
      ? html`
        <p class="pn-hint">A Sinapse guarda uma cópia para você ler, destacar e anotar na tela principal${isPdf ? ', gerar TL;DR e flashcards do texto inteiro e mandar ao Gemini Notebook' : ''}.</p>
        <div class="pn-row">${starToggle('file-important', false)}</div>
        <div class="pn-actions"><button class="pn-primary" id="file-save" type="button">📥 Salvar e abrir na Sinapse</button></div>`
      : html`
        <div class="pn-flash">Para salvar arquivos do computador por aqui, o Chrome precisa de uma permissão: nos <b>detalhes</b> da extensão, ligue <b>Permitir acesso aos URLs de arquivo</b> e volte a esta aba.</div>
        <div class="pn-actions">
          <button class="pn-primary" id="file-details" type="button">Abrir os detalhes da extensão</button>
          <button class="pn-secondary" id="file-pick" type="button" title="Copia o caminho do arquivo para colar na janela de escolher arquivo">Escolher o arquivo na Sinapse</button>
        </div>`}`);
  bindToggle('#file-important');
  $('#file-save')?.addEventListener('click', () => openApp(importHash(url, isPressed('#file-important'))));
  $('#file-details')?.addEventListener('click', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
  $('#file-pick')?.addEventListener('click', async () => {
    await copyText(localPath(url));
    await openApp(importHash(url));
  });
}

function renderWebPdf() {
  const url = state.tab.url;
  setMain(html`
    ${pageCard({ url, icon: '📕', type: { icon: '📕', label: 'PDF da web' }, title: html`<div class="pn-title">${realTitle(state.tab) || fileNameOf(url) || url}</div>` })}
    <p class="pn-hint">Com o arquivo, a Sinapse lê offline, destaca por página, gera TL;DR e flashcards do texto inteiro e manda ao Gemini Notebook.</p>
    <div class="pn-row">${starToggle('file-important', false)}</div>
    <div class="pn-actions">
      <button class="pn-primary" id="file-save" type="button">📥 Salvar e abrir na Sinapse</button>
      <button class="pn-secondary" id="pdf-link" type="button">Salvar só o link</button>
    </div>`);
  bindToggle('#file-important');
  $('#file-save').addEventListener('click', () => openApp(importHash(url, isPressed('#file-important'))));
  $('#pdf-link').addEventListener('click', async () => {
    // Sem título de verdade, fica provisório: ao guardar o arquivo depois, vale o título do próprio PDF.
    const item = buildFromLink(url, realTitle(state.tab), state.meta);
    if (item.type === 'article') item.type = 'paper';
    if (isPressed('#file-important')) item.important = true;
    try {
      const result = await sendMessage({ type: 'save-capture', item });
      flash('ok', result.duplicate ? 'Esse link já estava salvo; nada foi duplicado.' : 'Link salvo na sua biblioteca.');
      await load();
    } catch (e) {
      showError(e);
    }
  });
}

// ---------- item já salvo ----------

/** 🎯 A nota do item; sem nota, avisa que a IA está dando a nota (ou por que a nota automática pausou). */
function scoreBox(it) {
  const settings = state.meta.settings;
  const ai = it.aiPriority;
  if (ai) {
    const current = aiScore(it, settings) != null;
    const origin = ai.source === 'roadmap' ? `Importância no ${ai.goal}` : current ? 'Prioridade da IA para o seu objetivo' : 'Dada para outro objetivo: priorize de novo na Sinapse';
    return html`
      <div class="pn-score${current ? '' : ' is-stale'}" id="pn-score">
        <span class="pn-score-num" title="Nota de 0 a 10">${String(ai.score)}</span>
        <div class="grow small"><b>🎯 ${origin}</b>${ai.reason ? html`<div class="muted">${ai.reason}</div>` : ''}</div>
      </div>`;
  }
  if (!settings.autoScore || !settings.mainGoal.trim() || !needsAutoScore(it)) return '';
  const failure = state.scoreFailure;
  if (failure && Date.now() - failure.at < AUTO_SCORE_PAUSE_MS) {
    return html`<div class="pn-score is-off" id="pn-score"><span class="pn-score-icon" aria-hidden="true">🎯</span><div class="grow small muted">A nota da IA pausou: ${failure.error}. Use o 🎯 Priorizar com IA na Sinapse.</div></div>`;
  }
  return html`
    <div class="pn-score is-pending" id="pn-score">
      <span class="pn-score-num" aria-hidden="true">…</span>
      <div class="grow small">🎯 <b class="pn-shimmer">A IA está dando a nota de importância…</b><div class="muted">Ela aparece aqui em alguns segundos.</div></div>
    </div>`;
}

function renderExisting() {
  const it = state.existing;
  const cat = categoryOf(it.category);
  const percent = Math.round(it.progress.percent || 0);
  setMain(html`
    ${pageCard({
      url: it.url,
      thumbnail: it.thumbnail,
      type: typeById(it.type),
      title: html`<div class="pn-title">${it.important ? html`<span class="pn-star" aria-label="Importante">★</span> ` : ''}${it.title}</div>`,
      badge: html`<span class="pn-in-library">✓ Na biblioteca</span>`,
      meta: [`salvo ${relativeTime(it.createdAt)}`, it.estimatedMinutes ? `⏱ ${formatMinutes(it.estimatedMinutes)}` : '', percent ? `${percent}% estudado` : ''],
      extra: percent ? html`<div class="progress"><span style="width:${String(percent)}%"></span></div>` : '',
    })}
    ${scoreBox(it)}
    <section class="pn-card pn-pad">
      <div>
        <span class="pn-label">Área e subcategorias</span>
        <div class="chips"><span class="chip chip-cat" style="--cat:${cat.color}">${cat.icon} ${cat.name}</span>${it.subcategories.map((s) => html`<span class="chip">${s}</span>`)}</div>
      </div>
      <div><span class="pn-label">Status</span>${statusPills('ex-status', STATUSES.map((s) => s.id), it.status)}</div>
      <div class="pn-row">${starToggle('ex-important', it.important)}</div>
    </section>
    <div class="pn-actions">
      <button class="pn-primary" id="ex-open" type="button">📖 Abrir na Sinapse</button>
      ${!it.file && (pdfUrlOf(it.url) || looksLikePdf(state.tab.url))
        ? html`<button class="pn-secondary" id="ex-pdf" type="button" title="Guarda uma cópia do PDF: leitura offline, texto inteiro para TL;DR e flashcards e envio ao Gemini Notebook">📥 Guardar o arquivo do PDF</button>`
        : ''}
    </div>
    ${aiChips()}`);

  $('#ex-open').addEventListener('click', () => openApp(`#/item/${it.id}`));
  $('#ex-pdf')?.addEventListener('click', () => openApp(importHash(state.tab.url)));
  bindPills('#ex-status', async (status) => {
    const fresh = (await db.getItem(it.id)) || it;
    state.existing = await db.saveItem(withStatus(fresh, status, state.meta.settings));
    renderExisting();
  });
  bindToggle('#ex-important', async (important) => {
    const fresh = (await db.getItem(it.id)) || it;
    state.existing = await db.saveItem({ ...fresh, important });
    renderExisting();
  });
  bindAi();
}

// ---------- novo item ----------

function rebuildDraft() {
  state.draft = buildFromExtraction(state.extraction, state.meta, { asPlaylist: state.asPlaylist });
  state.subs = [...state.draft.item.subcategories];
}

function subSuggestions(categoryId) {
  const cat = categoryOf(categoryId);
  return uniqueStrings([...(cat?.subcategories || []).map((s) => s.name), ...state.meta.categories.flatMap((c) => c.subcategories.map((s) => s.name))]);
}

function renderChips() {
  const box = $('#f-sub-chips');
  box.innerHTML = String(html`${state.subs.map((s, i) => html`<span class="chip">${s}<button type="button" data-remove="${i}" title="Remover">×</button></span>`)}`);
  for (const button of box.querySelectorAll('[data-remove]')) {
    button.addEventListener('click', () => {
      state.subs.splice(Number(button.dataset.remove), 1);
      renderChips();
    });
  }
}

function renderForm() {
  const { item, playlistId, selection } = state.draft;
  const cat = categoryOf(item.category);
  const settings = state.meta.settings;
  setMain(html`
    ${state.extraction.error ? html`<div class="pn-flash error">Não consegui ler o conteúdo desta página. Vou salvar o link e o título; o texto pode ser carregado depois na Sinapse.</div>` : ''}
    ${pageCard({
      url: item.url,
      thumbnail: item.thumbnail,
      type: typeById(item.type),
      title: html`<textarea id="f-title" class="pn-title-input" rows="1" aria-label="Título">${item.title}</textarea>`,
      meta: [item.source.author, item.estimatedMinutes ? `⏱ ${formatMinutes(item.estimatedMinutes)}` : ''],
    })}
    ${playlistId ? html`<label class="check"><input type="checkbox" id="as-playlist" ${state.asPlaylist ? 'checked' : ''} /> Salvar a playlist inteira como curso</label>` : ''}
    <p class="pn-section-title">Organização sugerida</p>
    <section class="pn-card pn-pad">
      <div class="pn-row">
        <select id="f-category" class="pn-select pn-cat" style="--cat:${cat.color}" aria-label="Área principal">${state.meta.categories.map((c) => html`<option value="${c.id}" ${c.id === item.category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
        <select id="f-type" class="pn-select" aria-label="Tipo">${TYPES.map((t) => html`<option value="${t.id}" ${t.id === item.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`)}</select>
      </div>
      <div>
        <label class="pn-label" for="f-sub-input">Subcategorias</label>
        <div class="chip-input"><span class="chips" id="f-sub-chips"></span><input id="f-sub-input" type="text" list="sub-suggestions" placeholder="Adicionar e Enter" /></div>
        <datalist id="sub-suggestions">${subSuggestions(item.category).map((s) => html`<option value="${s}"></option>`)}</datalist>
      </div>
    </section>
    <p class="pn-section-title">Seu estudo</p>
    <section class="pn-card pn-pad">
      ${statusPills('f-status', ['todo', 'doing', 'done'], item.status)}
      <div class="pn-row">
        ${starToggle('f-important', false)}
        <label class="pn-minutes" title="Tempo estimado">⏱<input id="f-minutes" class="pn-minutes-input" type="number" min="1" value="${item.estimatedMinutes || ''}" aria-label="Tempo estimado em minutos" />min</label>
      </div>
      ${selection ? html`<label class="check"><input type="checkbox" id="f-selection" checked /> Salvar o texto selecionado como destaque</label>` : ''}
      <textarea id="f-note" class="pn-note" rows="2" placeholder="Nota rápida: por que salvei isto? O que quero aprender?" aria-label="Nota rápida"></textarea>
    </section>
    <div class="pn-actions">
      <button class="pn-primary" id="save" type="button" title="Ctrl+Enter">Salvar na biblioteca</button>
      <button class="pn-secondary" id="save-open" type="button">Salvar e estudar agora</button>
      ${settings.autoScore && settings.mainGoal.trim() ? html`<p class="pn-hint">🎯 A IA dá a nota de importância logo depois de salvar.</p>` : ''}
    </div>
    ${aiChips()}`);

  renderChips();
  $('#as-playlist')?.addEventListener('change', (e) => {
    state.asPlaylist = e.target.checked;
    rebuildDraft();
    renderForm();
  });
  $('#f-category').addEventListener('change', (e) => {
    e.target.style.setProperty('--cat', categoryOf(e.target.value).color);
    $('#sub-suggestions').innerHTML = String(html`${subSuggestions(e.target.value).map((s) => html`<option value="${s}"></option>`)}`);
  });
  $('#f-sub-input').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    const value = e.target.value.trim().replace(/,$/, '');
    if (value) state.subs = uniqueStrings([...state.subs, value]);
    e.target.value = '';
    renderChips();
  });
  bindPills('#f-status');
  bindToggle('#f-important');
  $('#save').addEventListener('click', () => save(false));
  $('#save-open').addEventListener('click', () => save(true));
  bindAi();
}

function collectDraft() {
  const base = state.draft.item;
  const pending = $('#f-sub-input')?.value.trim();
  if (pending) state.subs = uniqueStrings([...state.subs, pending]);
  const item = { ...base, subcategories: [...state.subs] };
  item.title = $('#f-title').value.trim() || base.title;
  const category = $('#f-category').value;
  if (category !== base.category) {
    item.category = category;
    item.categorySource = 'user';
  }
  item.type = $('#f-type').value;
  item.important = isPressed('#f-important');
  const minutes = parseInt($('#f-minutes').value, 10);
  item.estimatedMinutes = minutes > 0 ? minutes : null;
  const note = $('#f-note').value.trim();
  if (note) item.notes = note;
  const status = main.querySelector('#f-status .is-on')?.dataset.status || 'todo';
  return withStatus(item, status, state.meta.settings);
}

async function save(openAfter) {
  if (state.busy || state.view !== 'form') return;
  state.busy = true;
  const buttons = [$('#save'), $('#save-open')];
  for (const button of buttons) button.disabled = true;
  $('#save').textContent = 'Salvando…';
  try {
    const item = collectDraft();
    if (item.categorySource === 'user') await db.rememberHint(hintKeyForItem(item), item.category);
    const selection = $('#f-selection')?.checked ? state.draft.selection : '';
    const result = await sendMessage({ type: 'save-capture', item, content: state.draft.content, selection });
    flash('ok', result.duplicate ? 'Esse link já estava salvo; nada foi duplicado.' : 'Salvo na sua biblioteca.');
    // A página vira "na biblioteca" aqui; com "estudar agora", a tela principal abre no estudo.
    if (openAfter) await openApp(`#/item/${result.id}`);
    await load();
  } catch (e) {
    showError(e);
    for (const button of buttons) if (button.isConnected) button.disabled = false;
    if ($('#save')) $('#save').textContent = 'Salvar na biblioteca';
  } finally {
    state.busy = false;
  }
}

// ---------- TL;DR ----------

async function tldr(providerId) {
  if (state.busy) return;
  state.busy = true;
  const provider = providerOf(providerId);
  const chips = [...main.querySelectorAll('[data-ai]')];
  for (const chip of chips) chip.disabled = true;
  const status = document.createElement('div');
  status.className = 'pn-flash';
  status.innerHTML = '<span class="spinner"></span><span class="grow">Preparando o pedido para a IA…</span>';
  chips[0]?.closest('.pn-ai')?.after(status);
  try {
    let item;
    let content;
    if (state.existing) {
      item = state.existing;
      content = (await db.getContent(item.id)) || {};
    } else {
      item = collectDraft();
      content = { ...(state.draft.content || {}) };
    }
    let fetchedTranscript = null;
    if (item.video?.id && !content.transcript) {
      try {
        fetchedTranscript = (await fetchTranscript(item.video.id, preferredLangs(state.meta.settings))).transcript;
        content.transcript = fetchedTranscript;
      } catch {
        // sem transcrição: o prompt usa a descrição
      }
    }
    const cat = categoryOf(item.category);
    const prompt = buildTldrPrompt({ item, content, categoryName: cat.name, typeLabel: typeById(item.type).label, settings: state.meta.settings });
    await copyText(prompt);
    if (state.existing) {
      if (fetchedTranscript) {
        await db.saveContent(item.id, { transcript: fetchedTranscript });
        const fresh = (await db.getItem(item.id)) || item;
        await db.saveItem({ ...fresh, hasTranscript: true });
      }
    } else {
      if (fetchedTranscript) item.hasTranscript = true;
      if (item.categorySource === 'user') await db.rememberHint(hintKeyForItem(item), item.category);
      await sendMessage({ type: 'save-capture', item, content: Object.keys(content).length ? content : null });
    }
    await sendMessage({ type: 'tldr', provider: provider.id, prompt, autoSend: state.meta.settings.autoSend });
    flash('ok', `Abrimos o ${provider.name} numa nova aba com o pedido; o prompt também foi copiado.`);
    reload();
  } catch (e) {
    status.remove();
    showError(e);
    for (const chip of chips) chip.disabled = false;
  } finally {
    state.busy = false;
  }
}

// ---------- ferramentas: salvar todas as abas e recentes ----------

function bulkCard(eligible) {
  const bulk = state.bulk;
  if (bulk?.saving) {
    return html`<section class="pn-card pn-pad"><div class="pn-tool"><span class="spinner"></span><div class="grow small">Salvando ${String(bulk.saving)} aba(s)… pode levar alguns segundos.</div></div></section>`;
  }
  if (bulk?.result && Date.now() < bulk.until) {
    const r = bulk.result;
    return html`
      <section class="pn-card pn-pad">
        <div class="pn-tool">
          <span class="pn-tool-icon" aria-hidden="true">✅</span>
          <div class="grow small">${r.saved} salva(s) · ${r.duplicates} já existia(m)${r.skipped ? ` · ${r.skipped} ignorada(s)` : ''}${r.failed ? ` · ${r.failed} com erro` : ''}</div>
          <button class="btn btn-sm" type="button" id="bulk-open">Ver na biblioteca</button>
        </div>
      </section>`;
  }
  if (!eligible.length) return '';
  return html`
    <section class="pn-card pn-pad">
      <div class="pn-tool">
        <span class="pn-tool-icon" aria-hidden="true">🗂️</span>
        <div class="grow"><b class="small">Salvar todas as abas</b><div class="small muted">${eligible.length} aba(s) com conteúdo nesta janela</div></div>
        <button class="btn btn-sm" type="button" id="bulk-save">Salvar todas</button>
      </div>
      <label class="check small"><input type="checkbox" id="bulk-close" ${state.meta.settings.closeTabsAfterBulk ? 'checked' : ''} /> Fechar as abas salvas (limpa a janela)</label>
    </section>`;
}

function recentList(items) {
  if (!items.length) return '';
  const settings = state.meta.settings;
  return html`
    <p class="pn-section-title">Salvos recentemente</p>
    <section class="pn-card pn-recent">
      ${items.map((it) => {
        const type = typeById(it.type);
        const ai = it.aiPriority;
        return html`
          <button class="pn-recent-item" type="button" data-open="${it.id}" title="Abrir na Sinapse">
            <span class="pn-recent-icon">${isHttpUrl(it.url) ? html`<img src="${faviconUrl(it.url, 32)}" alt="" />` : type.icon}</span>
            <span class="pn-recent-text"><b>${it.title}</b><span>${type.icon} ${type.label} · ${relativeTime(it.createdAt)}</span></span>
            ${ai ? html`<span class="badge badge-ai${aiScore(it, settings) != null ? '' : ' is-stale'}" title="Nota de 0 a 10">🎯 ${String(ai.score)}</span>` : ''}
          </button>`;
      })}
    </section>`;
}

async function refreshTools() {
  const box = document.getElementById('pn-tools');
  if (!box) return;
  const [tabs, items] = await Promise.all([chrome.tabs.query({ windowId: state.windowId }), db.listItems()]);
  if (!box.isConnected) return;
  const eligible = tabs.filter((tab) => canCapture(tab.url) && !(state.meta.settings.skipPinnedTabs && tab.pinned));
  const recents = items.filter((it) => it.status !== 'discarded').sort((a, b) => b.createdAt - a.createdAt).slice(0, RECENT_MAX);
  box.innerHTML = String(html`${bulkCard(eligible)}${recentList(recents)}`);
  box.querySelector('#bulk-save')?.addEventListener('click', () => saveAllTabs(eligible, box.querySelector('#bulk-close').checked));
  box.querySelector('#bulk-open')?.addEventListener('click', () => openApp('#/biblioteca?sort=recent'));
  for (const button of box.querySelectorAll('[data-open]')) button.addEventListener('click', () => openApp(`#/item/${button.dataset.open}`));
}

const refreshToolsSoon = debounce(() => refreshTools().catch(() => {}), 300);

async function saveAllTabs(eligible, closeTabs) {
  state.bulk = { saving: eligible.length };
  refreshToolsSoon();
  try {
    const result = await sendMessage({ type: 'save-tabs', tabIds: eligible.map((tab) => tab.id), closeTabs });
    state.bulk = { result, until: Date.now() + 15000 };
  } catch (e) {
    state.bulk = null;
    showError(e);
  }
  refreshToolsSoon();
}

// ---------- tópico rápido ----------

function initTopicForm() {
  const status = $('#topic-status');
  let hideStatus = null;
  $('#topic-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#topic-input');
    const title = input.value.trim();
    if (!title) {
      input.focus();
      return;
    }
    const seenAt = state.tab && canCapture(state.tab.url) ? { title: state.tab.title || '', url: state.tab.url } : null;
    try {
      const result = await sendMessage({ type: 'save-topic', title, seenAt });
      input.value = '';
      status.textContent = result.duplicate ? `Já estava anotado: "${result.title}".` : `💡 Anotado: "${result.title}".`;
      status.hidden = false;
      clearTimeout(hideStatus);
      hideStatus = setTimeout(() => (status.hidden = true), 6000);
    } catch (err) {
      showError(err);
    }
  });
}

// ---------- acompanhar a aba e a biblioteca ----------

function watch() {
  chrome.tabs.onActivated.addListener(({ windowId }) => {
    if (windowId === state.windowId) reload();
  });
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (tabId !== state.tab?.id) return;
    // Outra página na mesma aba (inclusive a navegação interna do YouTube) ou a leitura que esperava a página carregar.
    if (change.url && change.url !== state.tab.url) reload();
    else if (change.status === 'complete' && state.view === 'loading') reload();
  });
  chrome.tabs.onCreated.addListener(refreshToolsSoon);
  chrome.tabs.onRemoved.addListener(refreshToolsSoon);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && AUTO_SCORE_FAILED_KEY in changes) {
      state.scoreFailure = changes[AUTO_SCORE_FAILED_KEY].newValue ?? null;
      if (state.view === 'existing') renderExisting();
      return;
    }
    if (area !== 'local') return;
    if (changes.meta?.newValue) {
      state.meta = db.normalizeMeta(changes.meta.newValue);
      applyAppearance(state.meta.settings);
    }
    let items = false;
    for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
      if (!key.startsWith(db.ITEM_PREFIX)) continue;
      items = true;
      const id = key.slice(db.ITEM_PREFIX.length);
      if (state.existing?.id === id) {
        // O item da página mudou (status, nota da IA chegando) ou foi excluído.
        if (!newValue) reload();
        else if (state.view === 'existing') {
          state.existing = db.normalizeItem(newValue);
          renderExisting();
        }
      } else if (newValue && !oldValue && ['form', 'pdf'].includes(state.view) && newValue.canonicalUrl === normalizeUrl(state.tab?.url || '')) {
        // A página entrou na biblioteca por outro caminho (salvar todas, atalho, menu).
        reload();
      }
    }
    if (items && state.view !== 'existing') refreshToolsSoon();
  });
}

// ---------- início ----------

async function init() {
  installImageFallback();
  state.meta = await db.getMeta();
  applyAppearance(state.meta.settings);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(state.meta.settings.theme));
  watchAccent();
  state.windowId = (await chrome.windows.getCurrent()).id;
  state.selfTabId = (await chrome.tabs.getCurrent())?.id ?? null;
  state.scoreFailure = (await chrome.storage.session.get(AUTO_SCORE_FAILED_KEY))[AUTO_SCORE_FAILED_KEY] ?? null;
  $('#open-app').addEventListener('click', () => openApp('#/painel'));
  $('#open-settings').addEventListener('click', () => openApp('#/config'));
  initTopicForm();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && state.view === 'form') {
      e.preventDefault();
      save(false);
    }
  });
  watch();
  await load();
}

init().catch(showError);
