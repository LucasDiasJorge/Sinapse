import * as db from '../lib/db.js';
import { extractFromTab, buildFromExtraction, buildFromLink, canCapture } from '../lib/capture.js';
import { STATUSES, TYPES, typeById, statusById } from '../lib/taxonomy.js';
import { buildTldrPrompt } from '../lib/prompt.js';
import { fetchTranscript, preferredLangs } from '../lib/youtube.js';
import { hintKeyForItem } from '../lib/classifier.js';
import { withStatus } from '../lib/insights.js';
import { providerOf } from '../lib/ai.js';
import { html, $, applyTheme, copyText, sendMessage, installImageFallback } from '../lib/dom.js';
import { formatMinutes, hostOf, faviconUrl, relativeTime, uniqueStrings, isFileUrl, isLocalStudyFile, fileNameOf, localPath, looksLikePdf, pdfUrlOf } from '../lib/util.js';

const main = document.getElementById('main');
const footer = document.getElementById('bulk');
const state = { meta: null, tab: null, extraction: null, draft: null, existing: null, subs: [], asPlaylist: false, busy: false };

const categoryOf = (id) => state.meta.categories.find((c) => c.id === id) || state.meta.categories.find((c) => c.id === 'outros');
const setMain = (content) => {
  main.innerHTML = String(content);
};

async function openApp(hash) {
  await sendMessage({ type: 'open-app', hash });
  window.close();
}

function showError(error) {
  const box = document.createElement('div');
  box.className = 'notice error';
  box.textContent = `Algo deu errado: ${error?.message || error}`;
  main.prepend(box);
}

const tldrButtons = () => html`
  <div class="tldr">
    <span class="small muted">TL;DR com IA:</span>
    <button class="btn btn-sm" type="button" data-ai="claude">Claude</button>
    <button class="btn btn-sm" type="button" data-ai="chatgpt">ChatGPT</button>
    <span class="spacer"></span>
    <span class="small faint" title="Copia o prompt, salva o conteúdo e abre a IA em uma nova aba">ⓘ</span>
  </div>`;

function bindTldr() {
  for (const button of main.querySelectorAll('[data-ai]')) button.addEventListener('click', () => tldr(button.dataset.ai));
}

// ---------- página não suportada ----------

function renderUnsupported() {
  const local = isFileUrl(state.tab?.url);
  setMain(html`
    <div class="notice">${local
      ? 'Deste tipo de arquivo não dá: do computador, a Estudoteca guarda PDFs, vídeos e áudios.'
      : 'Esta página não pode ser salva: páginas internas do Chrome e da Chrome Web Store não podem ser lidas por extensões.'}</div>
    <p class="small muted">PDFs, vídeos e áudios do computador: abra o arquivo no Chrome e clique aqui, arraste-o para a Estudoteca ou use <b>＋ Adicionar → Arquivos</b>.</p>
    <div class="actions"><button class="btn btn-primary" id="go-app" type="button">Abrir a Estudoteca</button></div>`);
  $('#go-app').addEventListener('click', () => openApp('#/painel'));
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

const fileCard = (icon, title, detail) => html`
  <div class="file-card">
    <span class="file-icon">${icon}</span>
    <div class="grow file-text"><b class="file-title">${title}</b><div class="small muted ellipsis" title="${detail}">${detail}</div></div>
  </div>`;

async function renderLocalFile() {
  const url = state.tab.url;
  const name = fileNameOf(url);
  const isPdf = /\.pdf$/i.test(name);
  const icon = isPdf ? '📕' : /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(name) ? '🎧' : '🎬';
  const allowed = await chrome.extension.isAllowedFileSchemeAccess();
  setMain(html`
    ${fileCard(icon, realTitle(state.tab) || name, localPath(url))}
    ${allowed
      ? html`
        <p class="small muted">Arquivo do seu computador. A Estudoteca guarda uma cópia para você ler, destacar e anotar na tela principal${isPdf ? ', gerar TL;DR e flashcards do texto inteiro e mandar ao Gemini Notebook' : ''}.</p>
        <label class="check"><input type="checkbox" id="file-important" /> ★ Importante</label>
        <div class="actions"><button class="btn btn-primary" id="file-save" type="button">📥 Salvar e abrir na Estudoteca</button></div>`
      : html`
        <div class="notice">Para salvar arquivos do computador por aqui, o Chrome precisa de uma permissão: nos <b>detalhes</b> da extensão, ligue <b>Permitir acesso aos URLs de arquivo</b> e clique no ícone de novo.</div>
        <div class="actions">
          <button class="btn btn-primary" id="file-details" type="button">Abrir os detalhes da extensão</button>
          <button class="btn" id="file-pick" type="button" title="Copia o caminho do arquivo para colar na janela de escolher arquivo">Escolher o arquivo na Estudoteca</button>
        </div>`}`);
  $('#file-save')?.addEventListener('click', () => openApp(importHash(url, $('#file-important').checked)));
  $('#file-details')?.addEventListener('click', async () => {
    await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    window.close();
  });
  $('#file-pick')?.addEventListener('click', async () => {
    await copyText(localPath(url));
    await openApp(importHash(url));
  });
}

function renderWebPdf() {
  const url = state.tab.url;
  setMain(html`
    ${fileCard('📕', realTitle(state.tab) || fileNameOf(url) || url, hostOf(url))}
    <p class="small muted">PDF da web. Com o arquivo, a Estudoteca lê offline, destaca por página, gera TL;DR e flashcards do texto inteiro e manda ao Gemini Notebook.</p>
    <label class="check"><input type="checkbox" id="file-important" /> ★ Importante</label>
    <div class="actions">
      <button class="btn btn-primary" id="file-save" type="button">📥 Salvar e abrir na Estudoteca</button>
      <button class="btn" id="pdf-link" type="button">Salvar só o link</button>
    </div>`);
  $('#file-save').addEventListener('click', () => openApp(importHash(url, $('#file-important').checked)));
  $('#pdf-link').addEventListener('click', async () => {
    // Sem título de verdade, fica provisório: ao guardar o arquivo depois, vale o título do próprio PDF.
    const item = buildFromLink(url, realTitle(state.tab), state.meta);
    if (item.type === 'article') item.type = 'paper';
    if ($('#file-important').checked) Object.assign(item, { important: true, triaged: true });
    try {
      renderSaved(await sendMessage({ type: 'save-capture', item }));
    } catch (e) {
      showError(e);
    }
  });
}

// ---------- item já salvo ----------

function renderExisting() {
  const it = state.existing;
  const cat = categoryOf(it.category);
  const status = statusById(it.status);
  setMain(html`
    <div class="notice ok">✓ Já está na sua biblioteca (salvo ${relativeTime(it.createdAt)}).</div>
    <div class="existing">
      <div class="row row-wrap">
        <span class="chip chip-cat" style="--cat:${cat.color}">${cat.icon} ${cat.name}</span>
        <span class="badge badge-${it.status}">${status.icon} ${status.label}</span>
        ${it.important ? html`<span class="badge" style="color:var(--star)">★ Importante</span>` : ''}
      </div>
      <h3>${it.title}</h3>
      ${it.subcategories.length ? html`<div class="chips">${it.subcategories.map((s) => html`<span class="chip">${s}</span>`)}</div>` : ''}
      <div class="field" style="margin-top:10px">
        <label>Marcar como</label>
        <div class="segmented" id="ex-status">
          ${STATUSES.map((s) => html`<button type="button" data-status="${s.id}" class="${it.status === s.id ? 'is-on' : ''}">${s.icon} ${s.label}</button>`)}
        </div>
      </div>
      <label class="check"><input type="checkbox" id="ex-important" ${it.important ? 'checked' : ''} /> ★ Importante</label>
    </div>
    <div class="actions">
      <button class="btn btn-primary" id="ex-open" type="button">Abrir na Estudoteca</button>
      ${!it.file && (pdfUrlOf(it.url) || looksLikePdf(state.tab.url))
        ? html`<button class="btn" id="ex-pdf" type="button" title="Guarda uma cópia do PDF: leitura offline, texto inteiro para TL;DR e flashcards e envio ao Gemini Notebook">📥 Guardar o arquivo do PDF</button>`
        : ''}
    </div>
    ${tldrButtons()}`);

  $('#ex-open').addEventListener('click', () => openApp(`#/item/${it.id}`));
  $('#ex-pdf')?.addEventListener('click', () => openApp(importHash(state.tab.url)));
  for (const button of main.querySelectorAll('#ex-status [data-status]')) {
    button.addEventListener('click', async () => {
      const fresh = (await db.getItem(it.id)) || it;
      state.existing = await db.saveItem(withStatus(fresh, button.dataset.status, state.meta.settings));
      renderExisting();
    });
  }
  $('#ex-important').addEventListener('change', async (e) => {
    const fresh = (await db.getItem(it.id)) || it;
    state.existing = await db.saveItem({ ...fresh, important: e.target.checked, triaged: true });
    renderExisting();
  });
  bindTldr();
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
  for (const b of box.querySelectorAll('[data-remove]')) {
    b.addEventListener('click', () => {
      state.subs.splice(Number(b.dataset.remove), 1);
      renderChips();
    });
  }
}

function renderForm() {
  const { item, playlistId, selection } = state.draft;
  const type = typeById(item.type);
  const failed = state.extraction.error;
  setMain(html`
    ${failed ? html`<div class="notice error">Não consegui ler o conteúdo desta página. Vou salvar o link e o título; o texto pode ser carregado depois na Estudoteca.</div>` : ''}
    ${playlistId ? html`<label class="check"><input type="checkbox" id="as-playlist" ${state.asPlaylist ? 'checked' : ''} /> Salvar a playlist inteira como curso</label>` : ''}
    <div class="preview">
      ${item.thumbnail ? html`<img class="thumb" src="${item.thumbnail}" data-fallback="${faviconUrl(item.url, 32)}" alt="" referrerpolicy="no-referrer" />` : html`<img class="favicon" src="${faviconUrl(item.url, 32)}" alt="" />`}
      <div class="grow">
        <textarea id="f-title" class="title-input" rows="2" aria-label="Título">${item.title}</textarea>
        <div class="small muted ellipsis">${type.icon} ${type.label} · ${item.source.author || hostOf(item.url)}${item.estimatedMinutes ? ` · ${formatMinutes(item.estimatedMinutes)}` : ''}</div>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="f-category">Categoria principal</label>
        <select id="f-category">${state.meta.categories.map((c) => html`<option value="${c.id}" ${c.id === item.category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
      </div>
      <div class="field">
        <label for="f-type">Tipo</label>
        <select id="f-type">${TYPES.map((t) => html`<option value="${t.id}" ${t.id === item.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`)}</select>
      </div>
    </div>
    <div class="field">
      <label for="f-sub-input">Subcategorias</label>
      <div class="chip-input"><span class="chips" id="f-sub-chips"></span><input id="f-sub-input" type="text" list="sub-suggestions" placeholder="Adicionar e Enter" /></div>
      <datalist id="sub-suggestions">${subSuggestions(item.category).map((s) => html`<option value="${s}"></option>`)}</datalist>
    </div>
    <div class="field">
      <label>Status</label>
      <div class="segmented" id="f-status">
        ${['todo', 'doing', 'done'].map((s) => html`<button type="button" data-status="${s}" class="${item.status === s ? 'is-on' : ''}">${statusById(s).icon} ${statusById(s).label}</button>`)}
      </div>
    </div>
    <div class="field-row">
      <label class="check"><input type="checkbox" id="f-important" /> ★ Importante</label>
      <div class="field"><label for="f-minutes">Tempo estimado (min)</label><input id="f-minutes" type="number" min="1" value="${item.estimatedMinutes || ''}" /></div>
    </div>
    ${selection ? html`<label class="check"><input type="checkbox" id="f-selection" checked /> Salvar o texto selecionado como destaque</label>` : ''}
    <div class="field">
      <label for="f-note">Nota rápida (opcional)</label>
      <textarea id="f-note" rows="2" placeholder="Por que salvei isto? O que quero aprender?"></textarea>
    </div>
    <div class="actions">
      <button class="btn btn-primary" id="save" type="button" title="Ctrl+Enter">Salvar</button>
      <button class="btn" id="save-open" type="button">Salvar e estudar agora</button>
    </div>
    ${tldrButtons()}`);

  renderChips();
  $('#as-playlist')?.addEventListener('change', (e) => {
    state.asPlaylist = e.target.checked;
    rebuildDraft();
    renderForm();
  });
  $('#f-category').addEventListener('change', (e) => {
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
  for (const button of main.querySelectorAll('#f-status [data-status]')) {
    button.addEventListener('click', () => {
      main.querySelectorAll('#f-status [data-status]').forEach((b) => b.classList.toggle('is-on', b === button));
    });
  }
  $('#save').addEventListener('click', () => save(false));
  $('#save-open').addEventListener('click', () => save(true));
  bindTldr();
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
  item.important = $('#f-important').checked;
  const minutes = parseInt($('#f-minutes').value, 10);
  item.estimatedMinutes = minutes > 0 ? minutes : null;
  const note = $('#f-note').value.trim();
  if (note) item.notes = note;
  const status = main.querySelector('#f-status .is-on')?.dataset.status || 'todo';
  return withStatus(item, status, state.meta.settings);
}

async function save(openAfter) {
  if (state.busy) return;
  state.busy = true;
  try {
    const item = collectDraft();
    if (item.categorySource === 'user') await db.rememberHint(hintKeyForItem(item), item.category);
    const selection = $('#f-selection')?.checked ? state.draft.selection : '';
    const result = await sendMessage({ type: 'save-capture', item, content: state.draft.content, selection });
    if (openAfter) {
      await openApp(`#/item/${result.id}`);
      return;
    }
    renderSaved(result);
  } catch (e) {
    showError(e);
  } finally {
    state.busy = false;
  }
}

function renderSaved(result) {
  setMain(html`
    <div class="notice ok">${result.duplicate ? 'Esse link já estava salvo; nada foi duplicado.' : '✓ Salvo na sua biblioteca.'}</div>
    <h3 style="margin:6px 0 12px">${result.title}</h3>
    <div class="actions">
      <button class="btn btn-primary" id="saved-open" type="button">Abrir na Estudoteca</button>
      <button class="btn" id="saved-close" type="button">Fechar</button>
    </div>`);
  $('#saved-open').addEventListener('click', () => openApp(`#/item/${result.id}`));
  $('#saved-close').addEventListener('click', () => window.close());
}

// ---------- TL;DR ----------

async function tldr(providerId) {
  if (state.busy) return;
  state.busy = true;
  const provider = providerOf(providerId);
  main.querySelectorAll('[data-ai]').forEach((b) => (b.disabled = true));
  const status = document.createElement('div');
  status.className = 'state';
  status.innerHTML = '<span class="spinner"></span> Preparando o prompt…';
  main.append(status);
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
    window.close();
  } catch (e) {
    status.remove();
    showError(e);
    main.querySelectorAll('[data-ai]').forEach((b) => (b.disabled = false));
  } finally {
    state.busy = false;
  }
}

// ---------- salvar todas as abas ----------

async function renderBulk() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const eligible = tabs.filter((t) => canCapture(t.url) && !(state.meta.settings.skipPinnedTabs && t.pinned));
  footer.innerHTML = String(html`
    <div class="row">
      <div class="grow small"><strong>${eligible.length}</strong> aba(s) com conteúdo nesta janela</div>
      <button class="btn btn-sm" id="bulk-save" type="button" ${eligible.length ? '' : 'disabled'}>Salvar todas</button>
    </div>
    <label class="check small"><input type="checkbox" id="bulk-close" ${state.meta.settings.closeTabsAfterBulk ? 'checked' : ''} /> Fechar as abas salvas (limpa a janela)</label>`);
  $('#bulk-save').addEventListener('click', async () => {
    const closeTabs = $('#bulk-close').checked;
    footer.innerHTML = String(html`<div class="row small"><span class="spinner"></span> Salvando ${eligible.length} aba(s)… pode levar alguns segundos.</div>`);
    try {
      const r = await sendMessage({ type: 'save-tabs', tabIds: eligible.map((t) => t.id), closeTabs });
      footer.innerHTML = String(html`
        <div class="notice ok">✓ ${r.saved} salva(s) · ${r.duplicates} já existia(m)${r.skipped ? ` · ${r.skipped} ignorada(s)` : ''}${r.failed ? ` · ${r.failed} com erro` : ''}</div>
        <button class="btn btn-sm btn-primary" id="bulk-triage" type="button">Fazer a triagem agora</button>`);
      $('#bulk-triage').addEventListener('click', () => openApp('#/triagem'));
    } catch (e) {
      footer.innerHTML = '';
      showError(e);
    }
  });
}

// ---------- tópico rápido ----------

function initTopicForm() {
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
      $('#topic-status').textContent = result.duplicate ? `Já estava anotado: "${result.title}".` : `💡 Anotado: "${result.title}".`;
    } catch (err) {
      showError(err);
    }
  });
}

// ---------- início ----------

async function init() {
  installImageFallback();
  state.meta = await db.getMeta();
  applyTheme(state.meta.settings.theme);
  $('#open-app').addEventListener('click', () => openApp('#/painel'));
  $('#open-settings').addEventListener('click', () => openApp('#/config'));
  initTopicForm();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && $('#save')) {
      e.preventDefault();
      save(false);
    }
  });
  [state.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  renderBulk();
  if (isLocalStudyFile(state.tab?.url)) {
    await renderLocalFile();
    return;
  }
  if (!state.tab || !canCapture(state.tab.url)) {
    renderUnsupported();
    return;
  }
  state.existing = await db.findItemByUrl(state.tab.url);
  if (state.existing) {
    renderExisting();
    return;
  }
  if (looksLikePdf(state.tab.url)) {
    renderWebPdf();
    return;
  }
  setMain(html`<div class="state"><span class="spinner"></span> Analisando a página…</div>`);
  state.extraction = await extractFromTab(state.tab);
  // PDF sem ".pdf" no endereço (ex.: download?id=42): o tipo do documento entrega.
  if (/pdf/i.test(state.extraction.contentType || '')) {
    renderWebPdf();
    return;
  }
  rebuildDraft();
  renderForm();
}

init().catch(showError);
