import { html, raw } from '../../lib/dom.js';
import * as store from '../store.js';
import { formatMinutes, formatBytes, escapeHtml, uniqueStrings, clamp, downloadBlob, relativeTime } from '../../lib/util.js';
import { fingerprint } from '../../lib/files.js';
import { toast, confirmDialog, pickItems } from '../ui.js';
import { emptyState } from '../components.js';
import { addLinks, runTldr, isPdfItem, isMediaItem, extractPdfTextForItem, onPdfProgress, attachFileToItem, fileBlob, changeStatusWithFeedback } from '../actions.js';
import { MediaPlayer, fileUrl, isAudioMime } from '../media.js';
import { openNotebookGuide, runReadingSummary } from '../materials.js';

export const PDF_CHUNK = 10;
const EXTRA_MODES = new Set(['topic', 'pdf', 'pdftext', 'media']);
export const isExtraMode = (mode) => EXTRA_MODES.has(mode);

export function extraModes(it) {
  const modes = [];
  if (it.type === 'topic') modes.push(['topic', '💡 Tópico']);
  if (isPdfItem(it)) modes.push(['pdf', '📕 PDF'], ['pdftext', '📖 Texto do PDF']);
  if (isMediaItem(it)) modes.push(['media', isAudioMime(it.file.mime) ? '🎧 Áudio' : '🎬 Vídeo']);
  return modes;
}

export function extraDefaultMode(it) {
  if (it.type === 'topic' && !it.url && !it.file) return 'topic';
  if (isPdfItem(it)) return 'pdf';
  if (isMediaItem(it)) return 'media';
  return null;
}

/** Libera o que o modo atual segurou (player, URL do arquivo) e salva o progresso. */
export function leaveExtraMode(ctx) {
  if (ctx.mode === 'media') saveMediaProgress(ctx, true);
  ctx.unwatchPdf?.();
  ctx.unwatchPdf = null;
  if (ctx.objectUrl) {
    URL.revokeObjectURL(ctx.objectUrl);
    ctx.objectUrl = null;
  }
}

export function renderExtraMode(ctx, mode) {
  if (mode === 'topic') renderTopic(ctx);
  else if (mode === 'pdf') renderPdf(ctx);
  else if (mode === 'pdftext') renderPdfText(ctx);
  else if (mode === 'media') renderMedia(ctx);
}

// ---------- tópico ----------

function renderTopic(ctx) {
  const it = ctx.item();
  const q = encodeURIComponent(it.title);
  const sources = it.links.map(store.getItem).filter(Boolean);
  const provider = store.settings().aiProvider === 'chatgpt' ? 'ChatGPT' : 'Claude';
  ctx.pane.innerHTML = String(html`
    <div class="topic">
      <div class="topic-hero">
        <span class="topic-icon">💡</span>
        <div class="grow">
          <h2>${it.title}</h2>
          <p class="muted">${it.description || `Tópico anotado ${relativeTime(it.createdAt)} para pesquisar depois.`}</p>
        </div>
      </div>
      <h3 class="section-title">🔎 Pesquisar</h3>
      <div class="row row-wrap">
        <button class="btn btn-ai" type="button" data-topic="ai">✨ Explicar e sugerir fontes (${provider})</button>
        <button class="btn" type="button" data-topic="notebook">📓 Descobrir fontes no Gemini Notebook</button>
      </div>
      <div class="row row-wrap">
        <a class="btn btn-sm" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener noreferrer">Google</a>
        <a class="btn btn-sm" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener noreferrer">YouTube</a>
        <a class="btn btn-sm" href="https://github.com/search?q=${q}&type=repositories" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a class="btn btn-sm" href="https://scholar.google.com/scholar?q=${q}" target="_blank" rel="noopener noreferrer">Google Acadêmico</a>
        <a class="btn btn-sm" href="https://developer.mozilla.org/pt-BR/search?q=${q}" target="_blank" rel="noopener noreferrer">MDN</a>
      </div>
      <h3 class="section-title">📚 Fontes encontradas${sources.length ? ` (${sources.length})` : ''}</h3>
      ${sources.length
        ? html`<div class="links-list">${sources.map(
            (s) => html`<div class="link-row"><a class="grow ellipsis" href="#/item/${s.id}">${s.status === 'done' ? '✓ ' : ''}${s.title}</a><button class="icon-btn" type="button" data-topic-unlink="${s.id}" title="Desligar do tópico">×</button></div>`,
          )}</div>`
        : html`<p class="small muted">Achou algo bom? Cole os links aqui: eles viram estudos normais (com transcrição e leitura) ligados a este tópico no grafo.</p>`}
      <form class="topic-form" data-topic="add-form">
        <textarea id="topic-links" rows="3" placeholder="https://... (um link por linha)"></textarea>
        <div class="row row-wrap">
          <button class="btn btn-primary" type="submit">＋ Adicionar fontes</button>
          <button class="btn" type="button" data-topic="link-existing">🔗 Ligar estudo já salvo</button>
          <span class="spacer"></span>
          <button class="btn" type="button" data-topic="done">✓ Já estudei este tópico</button>
        </div>
      </form>
    </div>`);
}

export async function onTopicSubmit(ctx, event) {
  if (!event.target.matches('[data-topic="add-form"]')) return false;
  event.preventDefault();
  const text = ctx.pane.querySelector('#topic-links').value;
  if (!text.trim()) return true;
  await addLinks(text, { linkTo: ctx.id });
  if (ctx.mode === 'topic') renderTopic(ctx);
  return true;
}

// ---------- PDF ----------

async function renderPdf(ctx) {
  const token = ctx.modeToken;
  const it = ctx.item();
  const page = clamp(it.progress.page || 1, 1, it.file.pages || 1);
  ctx.pane.innerHTML = '<div class="state"><span class="spinner"></span> Abrindo o PDF…</div>';
  const url = await fileUrl(it.file.id);
  if (token !== ctx.modeToken) {
    if (url) URL.revokeObjectURL(url);
    return;
  }
  if (!url) {
    renderMissingFile(ctx);
    return;
  }
  ctx.objectUrl = url;
  ctx.pane.innerHTML = String(html`
    <div class="web pdf-view">
      <div class="reader-bar">
        <span class="small muted ellipsis" title="${it.file.name}">📕 ${it.file.pages ? `${it.file.pages} páginas · ` : ''}${formatBytes(it.file.size)}</span>
        <span class="spacer"></span>
        <label class="small" for="pdf-page">Página</label>
        <input type="number" class="input-sm" id="pdf-page" min="1" max="${String(it.file.pages || 1)}" value="${String(page)}" />
        <button class="btn btn-sm" type="button" data-pdf="go" title="Ir para a página">Ir</button>
        <button class="btn btn-sm" type="button" data-pdf="mark" title="Guarda a página em que você parou (o leitor do Chrome não informa a página atual)">📌 Parei aqui</button>
        <button class="btn btn-sm btn-ai" type="button" data-pdf="summary" title="Escolha as páginas: a IA resume e o resumo volta sozinho para a aba Materiais">📚 Resumir páginas</button>
        <button class="btn btn-sm" type="button" data-pdf="download" title="Baixar o PDF">⬇</button>
      </div>
      <div class="pdf-frame-box" id="pdf-frame-box"></div>
    </div>`);
  showPdfPage(ctx, page);
}

/** Troca o iframe inteiro: mudar só o #page de um blob já aberto não navega no leitor do Chrome. */
function showPdfPage(ctx, page) {
  const box = ctx.pane.querySelector('#pdf-frame-box');
  if (!box || !ctx.objectUrl) return;
  const frame = document.createElement('iframe');
  frame.className = 'web-frame';
  frame.title = 'PDF';
  frame.src = `${ctx.objectUrl}#page=${page}`;
  box.replaceChildren(frame);
}

function renderMissingFile(ctx) {
  const it = ctx.item();
  ctx.pane.innerHTML = String(html`
    <div class="reader">
      ${emptyState({
        icon: '📎',
        title: 'O arquivo não está nesta máquina',
        text: `"${it.file.name}" veio de um backup .json (que não leva arquivos) ou foi apagado. Anexe o mesmo arquivo para ler aqui; notas, destaques e materiais continuam valendo.`,
        actions: html`<button class="btn btn-primary" type="button" data-file="attach">📎 Anexar o arquivo</button>`,
      })}
      <input type="file" id="file-attach" accept="${isPdfItem(it) ? 'application/pdf,.pdf' : 'video/*,audio/*'}" hidden />
    </div>`);
}

async function attachFromInput(ctx, input) {
  const file = input.files[0];
  if (!file) return;
  const it = ctx.item();
  if (it.file?.sha256 && !it.file.sha256.startsWith('size:') && (await fingerprint(file, file.name)) !== it.file.sha256) {
    const ok = await confirmDialog(`"${file.name}" não é idêntico ao arquivo original "${it.file.name}". Usar mesmo assim? (O texto do PDF será extraído de novo.)`, { okLabel: 'Usar este arquivo' });
    if (!ok) return;
  }
  const working = toast('Guardando o arquivo…', { timeout: 0 });
  try {
    await attachFileToItem(ctx.id, file);
    toast('Arquivo anexado.', { type: 'ok' });
  } catch (e) {
    toast(`Não deu para anexar: ${e.message}`, { type: 'error' });
  } finally {
    working.remove();
  }
  // Sem modo = a tela do item já foi fechada enquanto o arquivo era guardado.
  if (ctx.mode) ctx.rerender();
}

async function markPdfPage(ctx, page) {
  const it = ctx.item();
  const total = it.file?.pages || 0;
  await store.updateItem(
    ctx.id,
    (cur) => {
      const patch = { progress: { ...cur.progress, page, percent: total ? Math.max(cur.progress.percent, Math.min(100, Math.round((page / total) * 100))) : cur.progress.percent } };
      if (cur.status === 'todo' && page > 1) Object.assign(patch, { status: 'doing', triaged: true });
      return patch;
    },
    'pdfpage',
  );
}

// ---------- texto do PDF ----------

/** Junta as linhas quebradas do PDF em parágrafos; linhas curtas (títulos, código, fim de parágrafo) ficam sozinhas. */
export function reflowPdfText(text) {
  const lines = String(text || '').split('\n');
  const lengths = lines.map((l) => l.trim().length).filter(Boolean).sort((a, b) => a - b);
  const full = lengths[Math.floor(lengths.length * 0.75)] || 80;
  const paragraphs = [];
  let current = '';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (current) paragraphs.push(current);
      current = '';
      continue;
    }
    if (!current) current = line;
    else if (/\p{L}-$/u.test(current) && /^\p{Ll}/u.test(line)) current = current.slice(0, -1) + line;
    else current += ` ${line}`;
    if (line.length < full * 0.8) {
      paragraphs.push(current);
      current = '';
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs;
}

async function renderPdfText(ctx) {
  const token = ctx.modeToken;
  const it = ctx.item();
  const content = await store.getContent(ctx.id);
  if (token !== ctx.modeToken) return;
  const pdfText = content?.pdfText;
  if (!pdfText) {
    const hasFile = !!(await fileBlob(it.file.id));
    if (token !== ctx.modeToken) return;
    if (!hasFile) {
      renderMissingFile(ctx);
      return;
    }
    ctx.pane.innerHTML = String(html`<div class="reader"><div class="state"><span class="spinner"></span> <span id="pt-progress">Extraindo o texto do PDF…</span></div></div>`);
    ctx.unwatchPdf?.();
    ctx.unwatchPdf = onPdfProgress((id, done, total) => {
      const el = id === ctx.id && ctx.pane.querySelector('#pt-progress');
      if (el) el.textContent = `Extraindo o texto do PDF… página ${done} de ${total}`;
    });
    // Devolve a extração em andamento, se já houver uma: o erro dela também precisa aparecer aqui.
    extractPdfTextForItem(ctx.id).catch((e) => {
      if (token === ctx.modeToken) ctx.pane.innerHTML = String(html`<div class="reader">${emptyState({ icon: '⚠', title: 'Não deu para extrair o texto', text: e.message })}</div>`);
    });
    return;
  }
  if (!pdfText.words) {
    ctx.pane.innerHTML = String(html`
      <div class="reader">${emptyState({
        icon: '🖼',
        title: 'Este PDF não tem texto selecionável',
        text: 'Provavelmente é escaneado (só imagens). Leia no modo 📕 PDF e use o Gemini Notebook, que faz OCR, para gerar resumos e flashcards.',
        actions: html`<button class="btn" type="button" data-mode-switch="pdf">📕 Ver o PDF</button><button class="btn btn-primary" type="button" data-topic="notebook">📓 Enviar ao Gemini Notebook</button>`,
      })}</div>`);
    return;
  }
  drawPdfText(ctx, pdfText);
}

function drawPdfText(ctx, pdfText) {
  const it = ctx.item();
  const total = pdfText.pages.length;
  ctx.pdfStart = clamp(ctx.pdfStart || Math.floor(((it.progress.page || 1) - 1) / PDF_CHUNK) * PDF_CHUNK + 1, 1, total);
  const start = ctx.pdfStart;
  const end = Math.min(total, start + PDF_CHUNK - 1);
  const fontSize = ctx.fontSize();
  const pages = [];
  for (let p = start; p <= end; p++) pages.push({ p, paragraphs: reflowPdfText(pdfText.pages[p - 1]) });
  ctx.pane.innerHTML = String(html`
    <div class="reader">
      <div class="reader-bar">
        <button class="btn btn-sm" type="button" data-rd="smaller" title="Diminuir a fonte">A−</button>
        <button class="btn btn-sm" type="button" data-rd="bigger" title="Aumentar a fonte">A+</button>
        <span class="small muted ellipsis">📖 ${String(total)} páginas · ${formatMinutes(Math.max(1, Math.round(pdfText.words / 200)))} de leitura</span>
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" data-pt="prev" ${start > 1 ? '' : 'disabled'} title="Páginas anteriores">◀</button>
        <input type="number" class="input-sm" id="pt-page" min="1" max="${String(total)}" value="${String(start)}" title="Ir para a página" />
        <span class="small muted">a ${String(end)} de ${String(total)}</span>
        <button class="btn btn-sm" type="button" data-pt="next" ${end < total ? '' : 'disabled'} title="Próximas páginas">▶</button>
      </div>
      <article class="reader-body pdf-text" id="reader-body" style="font-size:${String(fontSize)}px">
        ${pages.map(
          ({ p, paragraphs }) => html`<section class="pdf-page" data-page="${String(p)}">
            <div class="pdf-page-num">Página ${String(p)}</div>
            ${paragraphs.length ? raw(paragraphs.map((t) => `<p>${escapeHtml(t)}</p>`).join('')) : html`<p class="faint">(página sem texto)</p>`}
          </section>`,
        )}
      </article>
      <div class="reader-end">
        <div class="row row-wrap center">
          ${end < total
            ? html`<button class="btn btn-primary" type="button" data-pt="next">Próximas páginas ▶</button>`
            : html`<button class="btn btn-primary" type="button" data-rd="done">✓ Terminei: marcar como estudado</button>`}
          <button class="btn" type="button" data-rd="notes">📝 Resumir com minhas palavras</button>
          <button class="btn" type="button" data-rd="tldr">✨ TL;DR destas páginas</button>
        </div>
      </div>
    </div>`);
  ctx.reapplyHighlights();
}

export function setFontSizeOnReader(ctx, size) {
  const body = ctx.pane.querySelector('#reader-body');
  if (body) body.style.fontSize = `${size}px`;
}

/** Abre o trecho de páginas que contém a página informada (usado ao navegar e ao ir até um destaque). */
export function goToPdfPage(ctx, page) {
  const total = ctx.item().file?.pages || page;
  ctx.pdfStart = Math.floor((clamp(page, 1, total) - 1) / PDF_CHUNK) * PDF_CHUNK + 1;
}

async function showPdfChunk(ctx, start) {
  const token = ctx.modeToken;
  ctx.pdfStart = start;
  ctx.pane.scrollTop = 0;
  await markPdfPage(ctx, start);
  if (token === ctx.modeToken) renderPdfText(ctx);
}

// ---------- vídeo e áudio locais ----------

async function renderMedia(ctx) {
  const token = ctx.modeToken;
  const it = ctx.item();
  const audio = isAudioMime(it.file.mime);
  ctx.pane.innerHTML = '<div class="state"><span class="spinner"></span> Abrindo o arquivo…</div>';
  const url = await fileUrl(it.file.id);
  if (token !== ctx.modeToken) {
    if (url) URL.revokeObjectURL(url);
    return;
  }
  if (!url) {
    renderMissingFile(ctx);
    return;
  }
  ctx.objectUrl = url;
  ctx.pane.innerHTML = String(html`
    <div class="video-layout media-layout${audio ? ' is-audio' : ''}">
      <div class="player-box media-box" id="player-box"></div>
      <div class="player-bar">
        <button class="btn btn-sm" type="button" data-pl="back" title="Voltar 10 segundos">⟲ 10s</button>
        <button class="btn btn-sm" type="button" data-pl="fwd" title="Avançar 10 segundos">10s ⟳</button>
        <select class="select-sm" data-pl="rate" title="Velocidade">${[0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => html`<option value="${String(r)}" ${r === 1 ? 'selected' : ''}>${String(r)}x</option>`)}</select>
        <button class="btn btn-sm" type="button" data-pl="stamp" title="Insere o tempo atual nas notas">⏱ Anotar este momento</button>
        <span class="spacer"></span>
        <span class="small muted ellipsis" title="${it.file.name}">${formatBytes(it.file.size)}</span>
        <button class="btn btn-sm" type="button" data-file="download" title="Baixar o arquivo">⬇</button>
      </div>
    </div>`);
  // Um tempo clicado nas notas vale mais que a posição salva.
  const start = ctx.pendingSeek ?? (it.progress.percent < 98 ? it.progress.position : 0);
  const autoplay = ctx.pendingSeek != null;
  ctx.pendingSeek = null;
  ctx.player = new MediaPlayer(ctx.pane.querySelector('#player-box'), {
    src: url,
    audio,
    start,
    autoplay,
    onTime: (time, duration) => {
      saveMediaProgress(ctx);
      if (duration && time / duration > 0.95 && !ctx.nearEndPrompted && ctx.item()?.status !== 'done') {
        ctx.nearEndPrompted = true;
        toast('Chegou ao fim 🎉', { timeout: 12000, action: { label: '✓ Marcar como estudado', onClick: () => changeStatusWithFeedback(ctx.id, 'done') } });
      }
    },
  });
}

function saveMediaProgress(ctx, force = false) {
  const player = ctx.player;
  if (!player || ctx.mode !== 'media' || !(player.time > 0)) return;
  const now = Date.now();
  if (!force && now - (ctx.lastProgressSave || 0) < 10000) return;
  ctx.lastProgressSave = now;
  const { time, duration } = player;
  store.updateItem(
    ctx.id,
    (cur) => {
      const percent = duration ? Math.min(100, Math.max(cur.progress.percent, (time / duration) * 100)) : cur.progress.percent;
      const patch = { progress: { ...cur.progress, position: Math.floor(time), percent } };
      if (cur.status === 'todo' && (time > 60 || percent > 20)) Object.assign(patch, { status: 'doing', triaged: true });
      if (duration && cur.file && !cur.file.durationSec) {
        patch.file = { ...cur.file, durationSec: Math.round(duration) };
        if (!cur.estimatedMinutes) patch.estimatedMinutes = Math.max(1, Math.round(duration / 60));
      }
      return patch;
    },
    'player',
  );
}

// ---------- eventos ----------

/** Cliques dos modos extras. Devolve true se tratou. */
export async function onExtraPaneClick(ctx, event) {
  const t = event.target;
  const topic = t.closest('[data-topic]')?.dataset.topic;
  const unlink = t.closest('[data-topic-unlink]')?.dataset.topicUnlink;
  const pdf = t.closest('[data-pdf]')?.dataset.pdf;
  const pt = t.closest('[data-pt]')?.dataset.pt;
  const file = t.closest('[data-file]')?.dataset.file;
  if (topic === 'ai') await runTldr(ctx.id);
  else if (topic === 'notebook') await openNotebookGuide(ctx.id);
  else if (topic === 'done') await changeStatusWithFeedback(ctx.id, 'done');
  else if (topic === 'link-existing') {
    const it = ctx.item();
    const ids = await pickItems({ title: 'Ligar estudos a este tópico', exclude: new Set([it.id, ...it.links]), okLabel: 'Ligar' });
    if (ids?.length) {
      await store.updateItem(ctx.id, (cur) => ({ links: uniqueStrings([...cur.links, ...ids]) }), 'details');
      renderTopic(ctx);
    }
  } else if (unlink) {
    await store.updateItem(ctx.id, (cur) => ({ links: cur.links.filter((l) => l !== unlink) }), 'details');
    renderTopic(ctx);
  } else if (pdf === 'go' || pdf === 'mark') {
    const it = ctx.item();
    const page = clamp(parseInt(ctx.pane.querySelector('#pdf-page')?.value, 10) || 1, 1, it.file.pages || 1);
    if (pdf === 'go') showPdfPage(ctx, page);
    else {
      await markPdfPage(ctx, page);
      toast(`📌 Página ${page} guardada.`, { type: 'ok' });
    }
  } else if (pdf === 'summary') {
    await runReadingSummary(ctx.id);
  } else if (pdf === 'download' || file === 'download') {
    const it = ctx.item();
    const blob = await fileBlob(it.file.id);
    if (blob) downloadBlob(it.file.name, blob);
  } else if (file === 'attach') {
    ctx.pane.querySelector('#file-attach')?.click();
  } else if (pt === 'prev' || pt === 'next') {
    await showPdfChunk(ctx, Math.max(1, (ctx.pdfStart || 1) + (pt === 'next' ? PDF_CHUNK : -PDF_CHUNK)));
  } else {
    return false;
  }
  return true;
}

export async function onExtraPaneChange(ctx, event) {
  const el = event.target;
  if (el.id === 'file-attach') await attachFromInput(ctx, el);
  else if (el.id === 'pt-page') {
    const content = await store.getContent(ctx.id);
    const total = content?.pdfText?.pages.length || 1;
    const page = clamp(parseInt(el.value, 10) || 1, 1, total);
    await showPdfChunk(ctx, page);
  } else if (el.id === 'pdf-page' && ctx.mode === 'pdf') {
    showPdfPage(ctx, clamp(parseInt(el.value, 10) || 1, 1, ctx.item().file.pages || 1));
  } else {
    return false;
  }
  return true;
}
