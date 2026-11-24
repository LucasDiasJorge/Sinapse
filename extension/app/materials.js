import * as store from './store.js';
import { html, raw, copyText } from '../lib/dom.js';
import { MATERIAL_KINDS, MATERIAL_ORIGINS } from '../lib/db.js';
import { parseFlashcards, isDue } from '../lib/flashcards.js';
import { NOTEBOOK_INSTRUCTIONS, buildReadingSummaryPrompt, pickSummaryAnswer, pagesLabel } from '../lib/prompt.js';
import { putFile, deleteFiles } from '../lib/files.js';
import { renderMarkdown } from '../lib/markdown.js';
import { formatClock, formatBytes, relativeTime, uid, isHttpUrl, titleFromFilename, downloadBlob, wordCount, debounce } from '../lib/util.js';
import { openDialog, toast, confirmDialog, promptDialog } from './ui.js';
import { emptyState } from './components.js';
import { runMaterialPrompt, isPdfItem, fileBlob, mimeOf, withMime, openAi, ensureContent, choosePages, closeAiTab } from './actions.js';
import { waitForAiAnswer } from '../lib/ai.js';
import { MediaPlayer, fileUrl, probeDuration, isAudioMime } from './media.js';

export const NOTEBOOK_HOME = 'https://notebook.google.com/';

// ---------- dados ----------

/** touch: false para marcas passivas (visto, revisão de cartões), que não contam como edição na mesclagem entre máquinas. */
export const updateMaterial = (itemId, materialId, patch, origin = 'materials', { touch = true } = {}) =>
  store.updateItem(
    itemId,
    (cur) => ({
      materials: cur.materials.map((m) =>
        m.id === materialId ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch), ...(touch ? { updatedAt: Date.now() } : {}) } : m,
      ),
    }),
    origin,
    { touch },
  );

export async function removeMaterial(itemId, materialId) {
  const material = store.getItem(itemId)?.materials.find((m) => m.id === materialId);
  if (!material) return;
  await store.updateItem(itemId, (cur) => ({ materials: cur.materials.filter((m) => m.id !== materialId) }), 'materials');
  if (material.fileId) await deleteFiles([material.fileId]).catch(() => {});
}

/** ⚡ Associa (true), desassocia (false) ou inverte (sem valor) o conteúdo inteiro nos dias cansados. */
export async function toggleTiredItem(itemId, value = null) {
  const after = await store.updateItem(itemId, (cur) => ({ tired: value ?? !cur.tired }), 'tired');
  if (after) toast(after.tired ? '⚡ Associado aos dias cansados.' : 'Saiu dos dias cansados.', { type: after.tired ? 'ok' : 'info' });
  return after;
}

export async function markSeen(itemId, materialId) {
  if (!materialId || materialId.startsWith('own-summary:')) return;
  await updateMaterial(itemId, materialId, { seenAt: Date.now() }, 'materials-seen', { touch: false });
}

const findMaterial = (itemId, materialId) => store.getItem(itemId)?.materials.find((m) => m.id === materialId) || null;

// ---------- 📚 resumo de leitura de páginas do livro ----------

/** Salva o resumo como material; resumir de novo o mesmo intervalo substitui o anterior. Devolve o id do material. */
async function saveReadingSummary(itemId, title, text) {
  let materialId = uid('mat');
  await store.updateItem(
    itemId,
    (cur) => {
      const existing = cur.materials.find((m) => m.kind === 'summary' && m.title === title);
      if (!existing) return { materials: [...cur.materials, { id: materialId, kind: 'summary', title, text, origin: 'ai', tired: false, createdAt: Date.now() }] };
      materialId = existing.id;
      return { materials: cur.materials.map((m) => (m.id === existing.id ? { ...m, text, origin: 'ai', updatedAt: Date.now(), seenAt: null } : m)) };
    },
    'materials',
  );
  return materialId;
}

async function pasteReadingSummary(itemId, title) {
  const text = await promptDialog({ title: `📋 Colar o resumo (${title})`, label: 'Cole o resumo que a IA escreveu', multiline: true, okLabel: 'Salvar nos Materiais' });
  if (!text?.trim()) return;
  const materialId = await saveReadingSummary(itemId, title, text.trim());
  toast(`📝 "${title}" salvo nos Materiais.`, { type: 'ok', action: { label: '📖 Ler', onClick: () => openMaterial(itemId, materialId) } });
}

/** Um clique: escolhe as páginas, manda à IA, lê o resumo na aba dela, salva como material e fecha a aba. */
export async function runReadingSummary(itemId) {
  if (!isPdfItem(store.getItem(itemId) || {})) return;
  const working = toast('Lendo o texto do PDF…', { timeout: 0 });
  let content;
  try {
    content = await ensureContent(itemId);
  } finally {
    working.remove();
  }
  if (!content.pdfText?.pages?.some((p) => String(p).trim())) {
    toast('Este PDF não tem texto selecionável (escaneado?). Use o Gemini Notebook, que faz OCR.', { type: 'error' });
    return;
  }
  const item = store.getItem(itemId);
  const pages = await choosePages(item, content, '📚 Resumo de leitura', { always: true });
  if (!pages) return;
  const title = `Resumo · ${pagesLabel(...pages)}`;
  const prompt = buildReadingSummaryPrompt({ item, content, settings: store.settings(), pages });
  const job = { cancelled: false };
  const paste = () => {
    job.cancelled = true;
    pasteReadingSummary(itemId, title);
  };
  let waiting = null;
  try {
    const provider = await openAi(prompt);
    waiting = toast(`📚 ${pagesLabel(...pages)} enviadas ao ${provider.name}. O resumo volta sozinho para os Materiais (a aba fecha ao terminar).`, {
      timeout: 0,
      action: { label: '📋 Colar a resposta', onClick: paste },
    });
    const text = await waitForAiAnswer(provider.tabId, (read) => {
      const summary = pickSummaryAnswer(read);
      return summary ? { value: summary, key: summary } : null;
    }, job);
    if (text == null || job.cancelled) return;
    const materialId = await saveReadingSummary(itemId, title, text);
    await closeAiTab(provider.tabId);
    toast(`📝 "${title}" salvo nos Materiais.`, { type: 'ok', timeout: 12000, action: { label: '📖 Ler', onClick: () => openMaterial(itemId, materialId) } });
  } catch (e) {
    if (!job.cancelled) toast(`${e.message} Copie o resumo da IA e cole aqui.`, { type: 'error', timeout: 0, action: { label: '📋 Colar a resposta', onClick: paste } });
  } finally {
    waiting?.remove();
  }
}

// ---------- aba Materiais ----------

function materialMeta(m) {
  const parts = [];
  if (m.kind === 'flashcards') {
    const due = m.cards.filter((c) => isDue(c)).length;
    parts.push(`${m.cards.length} cartões`, due ? `${due} para revisar` : 'em dia');
  } else if (m.kind === 'summary') {
    parts.push(`${wordCount(m.text)} palavras`);
  } else {
    if (m.durationSec) parts.push(formatClock(m.durationSec));
    if (m.size) parts.push(formatBytes(m.size));
  }
  parts.push(MATERIAL_ORIGINS[m.origin]);
  if (m.seenAt) parts.push(`visto ${relativeTime(m.seenAt)}`);
  return parts.join(' · ');
}

export function materialRow(item, m, { compact = false } = {}) {
  const kind = MATERIAL_KINDS[m.kind];
  const main =
    m.kind === 'flashcards'
      ? html`<a class="btn btn-sm btn-primary" href="#/flashcards?item=${item.id}&deck=${m.id}">Revisar</a>`
      : html`<button class="btn btn-sm${compact ? ' btn-primary' : ''}" type="button" data-mat-act="open">${m.kind === 'summary' ? '📖 Ler' : '▶ Ver'}</button>`;
  return html`
    <div class="mat" data-mat="${m.id}" data-mat-item="${item.id}">
      <span class="mat-icon">${kind.icon}</span>
      <div class="grow mat-text">
        <div class="mat-title ellipsis" title="${m.title || kind.label}">${m.title || kind.label}</div>
        <div class="small muted ellipsis">${compact ? html`<a href="${item.href || `#/item/${item.id}`}">${item.title}</a> · ` : ''}${materialMeta(m)}</div>
      </div>
      <div class="mat-actions">
        ${main}
        ${compact
          ? ''
          : html`
            ${m.kind === 'flashcards' ? html`<button class="icon-btn" type="button" data-mat-act="cards" title="Ver e editar os cartões">✎</button>` : ''}
            ${m.kind === 'summary' ? html`<button class="icon-btn" type="button" data-mat-act="edit" title="Editar">✎</button>` : ''}
            ${m.fileId ? html`<button class="icon-btn" type="button" data-mat-act="download" title="Baixar o arquivo">⬇</button>` : ''}
            <button class="icon-btn${m.tired ? ' is-on is-tired' : ''}" type="button" data-mat-act="tired" title="${m.tired ? 'Aparece em Dias cansados (clique para tirar)' : 'Usar em Dias cansados'}">⚡</button>
            <button class="icon-btn" type="button" data-mat-act="remove" title="Remover">🗑</button>`}
      </div>
    </div>`;
}

export function renderMaterialsTab(container, itemId) {
  const it = store.getItem(itemId);
  const provider = store.settings().aiProvider === 'chatgpt' ? 'ChatGPT' : 'Claude';
  const pdf = isPdfItem(it);
  const topic = it.type === 'topic';
  const sourceHint = pdf ? `do PDF${it.hasPdfText ? '' : ' (inclusive escaneado: ele faz OCR)'}` : topic ? 'de fontes que ele mesmo descobre para o tópico' : it.url ? 'do link' : 'do conteúdo';
  container.innerHTML = String(html`
    <div class="materials">
      <label class="check tired-toggle"><input type="checkbox" data-mat-item-act="tired" ${it.tired ? 'checked' : ''} /> ⚡ Associar este conteúdo aos dias cansados</label>
      <p class="small muted">Materiais curtos (flashcards, resumos, vídeos e áudios) para revisar com pouca energia. Os marcados com ⚡ aparecem em <a href="#/cansado">Dias cansados</a>.</p>

      <h3 class="section-title">📓 Gemini Notebook</h3>
      <p class="small muted">Gera flashcards, resumos e vídeos curtos a partir ${sourceHint}. Envie, gere no Estúdio e importe aqui.</p>
      <div class="row row-wrap">
        <button class="btn btn-sm btn-primary" type="button" data-mat-item-act="notebook">📓 Enviar ao Gemini Notebook</button>
        <button class="btn btn-sm" type="button" data-mat-item-act="import">📥 Importar materiais</button>
        ${it.notebook?.url ? html`<a class="btn btn-sm" href="${it.notebook.url}" target="_blank" rel="noopener noreferrer">↗ Abrir o caderno</a>` : ''}
      </div>

      ${topic
        ? ''
        : html`
          <h3 class="section-title">✨ Gerar com IA (${provider})</h3>
          <div class="row row-wrap">
            ${pdf ? html`<button class="btn btn-sm btn-ai" type="button" data-mat-item-act="reading-summary" title="Escolha as páginas: a IA resume e o resumo volta sozinho para cá">📚 Resumir páginas</button>` : ''}
            <button class="btn btn-sm btn-ai" type="button" data-mat-item-act="ai-flashcards">🃏 Flashcards</button>
            <button class="btn btn-sm btn-ai" type="button" data-mat-item-act="ai-summary">📝 Resumo de 5 min</button>
            <button class="btn btn-sm" type="button" data-mat-item-act="paste-cards">📋 Colar flashcards</button>
          </div>`}

      <h3 class="section-title">🧠 Materiais${it.materials.length ? ` (${it.materials.length})` : ''}</h3>
      ${it.materials.length
        ? html`<div class="mat-list">${it.materials.map((m) => materialRow(it, m))}</div>`
        : emptyState({ icon: '🧠', title: 'Nenhum material ainda', text: 'Importe o que o Gemini Notebook gerou, peça flashcards à IA ou anexe um vídeo curto.' })}
      <div class="row row-wrap">
        <button class="btn btn-sm" type="button" data-mat-item-act="attach">📎 Anexar vídeo ou áudio curto</button>
      </div>
    </div>`);
}

/** Cliques da aba Materiais e das listas de materiais (Dias cansados). Devolve true se tratou. */
export async function handleMaterialClick(event, fallbackItemId = '') {
  const itemAct = event.target.closest('[data-mat-item-act]');
  if (itemAct && itemAct.type !== 'checkbox') {
    const itemId = fallbackItemId;
    const act = itemAct.dataset.matItemAct;
    if (act === 'notebook') await openNotebookGuide(itemId);
    else if (act === 'import') await openImportDialog(itemId);
    else if (act === 'paste-cards') await openImportDialog(itemId, { origin: 'ai', focus: 'cards' });
    else if (act === 'ai-flashcards') await runMaterialPrompt(itemId, 'flashcards');
    else if (act === 'ai-summary') await runMaterialPrompt(itemId, 'tired-summary');
    else if (act === 'reading-summary') await runReadingSummary(itemId);
    else if (act === 'attach') await openImportDialog(itemId, { origin: 'upload', focus: 'media' });
    return true;
  }
  const button = event.target.closest('[data-mat-act]');
  const row = button?.closest('[data-mat]');
  if (!row) return false;
  const itemId = row.dataset.matItem;
  const materialId = row.dataset.mat;
  const act = button.dataset.matAct;
  if (act === 'open') await openMaterial(itemId, materialId);
  else if (act === 'tired') await updateMaterial(itemId, materialId, (m) => ({ tired: !m.tired }));
  else if (act === 'cards') await editCards(itemId, materialId);
  else if (act === 'edit') await editSummary(itemId, materialId);
  else if (act === 'download') await downloadMaterial(itemId, materialId);
  else if (act === 'remove') {
    const m = findMaterial(itemId, materialId);
    if (m && (await confirmDialog(`Remover "${m.title || MATERIAL_KINDS[m.kind].label}"?${m.fileId ? ' O arquivo guardado também será apagado.' : ''}`, { okLabel: 'Remover', danger: true }))) {
      await removeMaterial(itemId, materialId);
    }
  }
  return true;
}

export async function handleMaterialChange(event, itemId) {
  if (event.target.matches('[data-mat-item-act="tired"]')) {
    await toggleTiredItem(itemId, event.target.checked);
    return true;
  }
  return false;
}

// ---------- Gemini Notebook ----------

/** Guia de envio: abre o Gemini Notebook, entrega a fonte (PDF, link ou tópico) e as instruções do Estúdio. */
export async function openNotebookGuide(itemId) {
  const it = store.getItem(itemId);
  const pdf = isPdfItem(it);
  const source = pdf
    ? html`Arraste o PDF <b>${it.file.name}</b> (${formatBytes(it.file.size)}) para <em>Adicionar fontes</em>. Não está à mão? <button class="btn btn-sm" type="button" data-nb="download">⬇ Baixar uma cópia</button>`
    : it.url
      ? html`Em <em>Adicionar fontes</em>, escolha site ou YouTube e cole o link. <button class="btn btn-sm" type="button" data-nb="copy-url">📋 Copiar o link</button>`
      : html`Tópico sem fonte: use <em>Descobrir fontes</em> com o texto do tópico. <button class="btn btn-sm" type="button" data-nb="copy-topic">📋 Copiar o tópico</button>`;
  const studio = [
    ['flashcards', '🃏 Flashcards', 'baixe em CSV (ou copie os cartões)'],
    ['video', '🎬 Resumo em vídeo, formato curto', 'baixe o vídeo'],
    ['audio', '🎧 Resumo em áudio', 'baixe o áudio'],
    ['summary', '📝 Relatório ou resumo (ou peça no chat)', 'copie o texto'],
  ];
  const result = await openDialog({
    title: '📓 Estudar com o Gemini Notebook',
    wide: true,
    body: html`
      <p class="dialog-text">O Gemini Notebook (antigo NotebookLM) lê a fonte e gera materiais de estudo. A Estudoteca não acessa a sua conta Google: siga os passos (leva um minuto).</p>
      <ol class="steps">
        <li>Abra o Gemini Notebook e crie um caderno para este conteúdo (ou abra o que já existe).
          <div class="row row-wrap"><button class="btn btn-sm btn-primary" type="button" data-nb="open">↗ Abrir o Gemini Notebook</button></div></li>
        <li>${source}</li>
        <li>No <em>Estúdio</em>, gere o que quiser. No lápis de personalizar, cole as instruções (assim tudo vem em português e no tamanho de um dia cansado):
          <ul class="nb-list">${studio.map(([id, label, after]) => html`<li><span class="grow">${label} <span class="faint">→ ${after}</span></span><button class="btn btn-sm" type="button" data-nb-copy="${id}">📋 Instruções</button></li>`)}</ul></li>
        <li>Traga de volta com <b>📥 Importar materiais</b> (CSV de flashcards, texto, vídeo ou áudio).</li>
      </ol>
      <div class="field">
        <label for="nb-url">Link do caderno (opcional: o botão "Abrir o caderno" passa a ir direto para ele)</label>
        <input type="url" id="nb-url" value="${it.notebook?.url || ''}" placeholder="https://notebook.google.com/notebook/..." />
      </div>`,
    actions: [
      { label: 'Fechar', value: null },
      { label: '📥 Importar materiais', primary: true, value: 'import' },
    ],
    onOpen: (d) => {
      d.querySelector('.dialog-form').addEventListener('click', async (e) => {
        const nb = e.target.closest('[data-nb]')?.dataset.nb;
        const copy = e.target.closest('[data-nb-copy]')?.dataset.nbCopy;
        if (nb === 'open') {
          const current = store.getItem(itemId);
          await chrome.tabs.create({ url: current.notebook?.url || NOTEBOOK_HOME, active: true });
          await store.updateItem(itemId, (cur) => ({ notebook: { url: cur.notebook?.url || '', requestedAt: Date.now() } }), 'materials');
        } else if (nb === 'download') {
          const blob = await fileBlob(it.file.id);
          if (blob) downloadBlob(it.file.name, blob);
          else toast('O PDF não está nesta máquina.', { type: 'error' });
        } else if (nb === 'copy-url') {
          await copyText(it.url);
          toast('Link copiado.');
        } else if (nb === 'copy-topic') {
          await copyText([it.title, it.notes.trim()].filter(Boolean).join('\n'));
          toast('Tópico copiado.');
        } else if (copy) {
          await copyText(NOTEBOOK_INSTRUCTIONS[copy]);
          toast('Instruções copiadas. Cole no campo de personalizar do Estúdio.');
        }
      });
      d.querySelector('#nb-url').addEventListener('change', (e) => saveNotebookUrl(itemId, e.target.value));
    },
  });
  if (result === 'import') await openImportDialog(itemId);
}

async function saveNotebookUrl(itemId, value) {
  const url = String(value || '').trim();
  if (url === (store.getItem(itemId)?.notebook?.url || '')) return;
  if (url && !isHttpUrl(url)) {
    toast('Cole o endereço completo do caderno (https://...).', { type: 'error' });
    return;
  }
  await store.updateItem(itemId, (cur) => ({ notebook: url || cur.notebook?.requestedAt ? { url, requestedAt: cur.notebook?.requestedAt || null } : null }), 'materials');
  if (url) toast('Link do caderno salvo.', { type: 'ok' });
}

// ---------- importação ----------

/** Um diálogo para tudo: flashcards (CSV do Gemini Notebook, P:/R:, tabela, JSON), resumo e vídeo/áudio curto. */
export async function openImportDialog(itemId, { origin = 'notebook', focus = '' } = {}) {
  const it = store.getItem(itemId);
  let mediaFiles = [];
  const result = await openDialog({
    title: '📥 Importar materiais',
    wide: true,
    body: html`
      <p class="small muted">Preencha só o que tiver. Tudo fica ligado a "${it.title}".</p>
      <div class="field-grid">
        <div class="field"><label for="im-origin">Origem</label>
          <select id="im-origin">${Object.entries(MATERIAL_ORIGINS).map(([id, label]) => html`<option value="${id}" ${id === origin ? 'selected' : ''}>${label}</option>`)}</select></div>
        <div class="field"><label for="im-title">Título (opcional)</label><input type="text" id="im-title" placeholder="ex.: Capítulo 3: replicação" /></div>
      </div>
      <fieldset class="im-block${focus === 'cards' ? ' is-focus' : ''}">
        <legend>🃏 Flashcards</legend>
        <input type="file" id="im-cards-file" accept=".csv,.tsv,.txt,.json,text/csv,text/plain,application/json" />
        <textarea id="im-cards" rows="5" placeholder="${'Ou cole aqui: o CSV do Gemini Notebook, cartões no formato\nP: O que é idempotência?\nR: Repetir a operação não muda o resultado.\nou "pergunta :: resposta", uma por linha.'}"></textarea>
        <p class="small" id="im-cards-info"></p>
      </fieldset>
      <fieldset class="im-block${focus === 'summary' ? ' is-focus' : ''}">
        <legend>📝 Resumo</legend>
        <textarea id="im-summary" rows="5" placeholder="Cole o resumo, relatório ou nota (Markdown funciona)"></textarea>
      </fieldset>
      <fieldset class="im-block${focus === 'media' ? ' is-focus' : ''}">
        <legend>🎬 Vídeo ou 🎧 áudio curto</legend>
        <input type="file" id="im-media" accept="video/*,audio/*" multiple />
        <p class="small muted">Ex.: o resumo em vídeo (formato curto) ou em áudio baixado do Gemini Notebook, ou um vídeo curto seu.</p>
      </fieldset>
      <div class="field"><label for="im-notebook">Link do caderno no Gemini Notebook (opcional)</label>
        <input type="url" id="im-notebook" value="${it.notebook?.url || ''}" placeholder="https://notebook.google.com/notebook/..." /></div>
      <label class="check"><input type="checkbox" id="im-tired" checked /> ⚡ Usar nos dias cansados</label>`,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: 'Importar',
        primary: true,
        collect: (d) => ({
          origin: d.querySelector('#im-origin').value,
          title: d.querySelector('#im-title').value.trim(),
          // Relido aqui: a prévia é atualizada com atraso e o clique pode vir antes dela.
          cards: parseFlashcards(d.querySelector('#im-cards').value),
          summary: d.querySelector('#im-summary').value.trim(),
          notebook: d.querySelector('#im-notebook').value.trim(),
          tired: d.querySelector('#im-tired').checked,
        }),
      },
    ],
    onOpen: (d) => {
      const area = d.querySelector('#im-cards');
      const info = d.querySelector('#im-cards-info');
      const parse = () => {
        const preview = parseFlashcards(area.value);
        info.className = `small ${preview.length ? 'ok-text' : 'muted'}`;
        info.textContent = area.value.trim()
          ? preview.length
            ? `✓ ${preview.length} cartão(ões) reconhecido(s). Ex.: "${preview[0].q.slice(0, 80)}"`
            : 'Nenhum cartão reconhecido. Use CSV (pergunta,resposta), "P:/R:", "pergunta :: resposta", tabela Markdown ou JSON.'
          : '';
      };
      area.addEventListener('input', debounce(parse, 250));
      d.querySelector('#im-cards-file').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        area.value = await file.text();
        parse();
      });
      d.querySelector('#im-media').addEventListener('change', (e) => (mediaFiles = [...e.target.files]));
      const focusEl = { cards: area, summary: d.querySelector('#im-summary'), media: d.querySelector('#im-media') }[focus];
      focusEl?.focus();
    },
  });
  if (!result) return;
  if (result.notebook && !isHttpUrl(result.notebook)) {
    toast('O link do caderno precisa começar com https://. O resto foi importado.', { type: 'error' });
    result.notebook = '';
  }
  const base = { origin: result.origin, tired: result.tired, createdAt: Date.now() };
  const materials = [];
  if (result.cards.length) materials.push({ ...base, id: uid('mat'), kind: 'flashcards', title: result.title || 'Flashcards', cards: result.cards });
  if (result.summary) materials.push({ ...base, id: uid('mat'), kind: 'summary', title: result.title || 'Resumo', text: result.summary });
  if (mediaFiles.length) {
    const working = toast(`Guardando ${mediaFiles.length} arquivo(s)…`, { timeout: 0 });
    try {
      for (const file of mediaFiles) {
        const fileId = uid('file');
        const mime = mimeOf(file);
        const durationSec = await probeDuration(file);
        await putFile({ id: fileId, blob: withMime(file, mime), name: file.name, type: mime, size: file.size, sha256: '' });
        const title = result.title && mediaFiles.length === 1 ? result.title : titleFromFilename(file.name);
        materials.push({ ...base, id: uid('mat'), kind: isAudioMime(mime) ? 'audio' : 'video', title, fileId, name: file.name, mime, size: file.size, durationSec });
      }
    } finally {
      working.remove();
    }
  }
  const notebookChanged = result.notebook && result.notebook !== it.notebook?.url;
  if (!materials.length && !notebookChanged) {
    toast('Nada para importar.');
    return;
  }
  await store.updateItem(
    itemId,
    (cur) => ({
      materials: [...cur.materials, ...materials],
      ...(notebookChanged ? { notebook: { url: result.notebook, requestedAt: cur.notebook?.requestedAt || null } } : {}),
    }),
    'materials',
  );
  const deck = materials.find((m) => m.kind === 'flashcards');
  toast(`${materials.length} material(is) importado(s)${materials.length && result.tired ? ' ⚡ já aparecem em Dias cansados' : ''}.`, {
    type: 'ok',
    action: deck ? { label: 'Revisar agora', onClick: () => (location.hash = `#/flashcards?item=${itemId}&deck=${deck.id}`) } : null,
  });
}

// ---------- visualização e edição ----------

async function playMedia(itemId, m) {
  const src = await fileUrl(m.fileId);
  if (!src) {
    toast('O arquivo não está nesta máquina (backups .json não levam arquivos; use o .zip).', { type: 'error', timeout: 8000 });
    return;
  }
  let player = null;
  await openDialog({
    title: `${MATERIAL_KINDS[m.kind].icon} ${m.title || MATERIAL_KINDS[m.kind].label}`,
    wide: true,
    body: html`<div class="media-box" id="mat-player"></div><p class="small muted">${materialMeta(m)}</p>`,
    onOpen: (d) => {
      player = new MediaPlayer(d.querySelector('#mat-player'), { src, audio: m.kind === 'audio', autoplay: true });
    },
  });
  player?.destroy();
  URL.revokeObjectURL(src);
}

/** Abre um material: vídeo/áudio no player, resumo para leitura. Marca como visto. */
export async function openMaterial(itemId, materialId) {
  const item = store.getItem(itemId);
  const m = materialId.startsWith('own-summary:')
    ? { id: materialId, kind: 'summary', title: 'Resumo IA', text: item.summary, origin: 'ai' }
    : findMaterial(itemId, materialId);
  if (!m) return;
  markSeen(itemId, materialId);
  if (m.kind === 'video' || m.kind === 'audio') return playMedia(itemId, m);
  if (m.kind === 'summary') {
    const action = await openDialog({
      title: `📝 ${m.title || 'Resumo'}`,
      wide: true,
      body: html`<p class="small muted"><a href="#/item/${itemId}">${item.title}</a></p><div class="markdown summary-read">${raw(renderMarkdown(m.text))}</div>`,
      actions: [
        { label: 'Fechar', value: null },
        { label: '📖 Abrir o estudo', value: 'open', primary: true },
      ],
    });
    if (action === 'open') location.hash = `#/item/${itemId}`;
  }
}

async function editSummary(itemId, materialId) {
  const m = findMaterial(itemId, materialId);
  const text = await promptDialog({ title: '✎ Editar resumo', label: 'Markdown funciona.', value: m.text, multiline: true, okLabel: 'Salvar' });
  if (text != null) await updateMaterial(itemId, materialId, { text });
}

async function downloadMaterial(itemId, materialId) {
  const m = findMaterial(itemId, materialId);
  const blob = m?.fileId ? await fileBlob(m.fileId) : null;
  if (blob) downloadBlob(m.name || `${m.title}.${m.kind === 'audio' ? 'mp3' : 'mp4'}`, blob);
  else toast('O arquivo não está nesta máquina.', { type: 'error' });
}

/** Lista os cartões de um baralho, com remoção e inclusão manual. */
async function editCards(itemId, materialId) {
  const draw = (d) => {
    const m = findMaterial(itemId, materialId);
    d.querySelector('#cards-list').innerHTML = m?.cards.length
      ? String(html`${m.cards.map(
          (c, i) => html`<div class="fc-row" data-card="${c.id}">
            <span class="faint">${String(i + 1)}.</span>
            <div class="grow"><b>${c.q}</b><div class="muted">${c.a}</div></div>
            <span class="small faint" title="Caixa de revisão (0 a 6)">📦 ${String(c.box)}</span>
            <button class="icon-btn" type="button" data-card-rm="${c.id}" title="Remover cartão">×</button>
          </div>`,
        )}`)
      : '<p class="muted">Nenhum cartão.</p>';
  };
  await openDialog({
    title: `🃏 ${findMaterial(itemId, materialId)?.title || 'Flashcards'}`,
    wide: true,
    body: html`
      <div class="field"><label for="deck-title">Nome do baralho</label><input type="text" id="deck-title" value="${findMaterial(itemId, materialId)?.title || ''}" /></div>
      <div class="cards-list" id="cards-list"></div>
      <div class="field-grid">
        <div class="field"><label for="card-q">Nova pergunta</label><textarea id="card-q" rows="2"></textarea></div>
        <div class="field"><label for="card-a">Resposta</label><textarea id="card-a" rows="2"></textarea></div>
      </div>
      <button class="btn btn-sm" type="button" data-card-add>＋ Adicionar cartão</button>`,
    onOpen: (d) => {
      draw(d);
      d.querySelector('#deck-title').addEventListener('change', (e) => e.target.value.trim() && updateMaterial(itemId, materialId, { title: e.target.value.trim() }));
      d.querySelector('.dialog-form').addEventListener('click', async (e) => {
        const rm = e.target.closest('[data-card-rm]')?.dataset.cardRm;
        if (rm) {
          await updateMaterial(itemId, materialId, (m) => ({ cards: m.cards.filter((c) => c.id !== rm) }));
          draw(d);
        } else if (e.target.closest('[data-card-add]')) {
          const q = d.querySelector('#card-q').value.trim();
          const a = d.querySelector('#card-a').value.trim();
          if (!q || !a) {
            toast('Preencha a pergunta e a resposta.');
            return;
          }
          await updateMaterial(itemId, materialId, (m) => ({ cards: [...m.cards, { id: uid('fc'), q, a, box: 0, due: 0, reviewedAt: 0 }] }));
          d.querySelector('#card-q').value = '';
          d.querySelector('#card-a').value = '';
          draw(d);
          d.querySelector('#card-q').focus();
        }
      });
    },
  });
}
