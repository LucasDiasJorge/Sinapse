import { html, raw, copyText } from '../../lib/dom.js';
import { isListenable, readAloud } from '../read-aloud.js';
import * as store from '../store.js';
import { categoryChip, statusBadge, progressBar, emptyState, aiBadge } from '../components.js';
import { STATUSES, TYPES, typeById } from '../../lib/taxonomy.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { sanitizeHtml } from '../../lib/sanitize.js';
import { formatClock, formatMinutes, formatDate, relativeTime, hostOf, debounce, throttle, uid, uniqueStrings, isHttpUrl, normalizeText, escapeHtml, wordCount, formatBytes, looksLikePdf, pdfUrlOf } from '../../lib/util.js';
import { parsePastedTranscript } from '../../lib/youtube.js';
import { classify } from '../../lib/classifier.js';
import { waitForTabComplete } from '../../lib/capture.js';
import { isAiChatUrl } from '../../lib/ai.js';
import { transcriptToText } from '../../lib/prompt.js';
import { splitTldr } from '../../lib/tldr.js';
import { nextReview, hasProgress, aiScore } from '../../lib/insights.js';
import { YouTubePlayer, PLAYER_ERRORS } from '../player.js';
import { applyHighlights, flashText, clearHighlights, setSelectionHandler } from '../highlight.js';
import { startFocus, isFocusing, stopFocus, onFocusChange } from '../focus.js';
import { toast, confirmDialog, promptDialog, pickItems, chipsEditor } from '../ui.js';
import { runTldr, copyTldrPrompt, loadArticleForItem, loadTranscriptForItem, loadLinkMetadata, canReadArticle, openOriginal, changeStatusWithFeedback, resetProgressWithFeedback, createProjectFromItems, isPdfItem, isMediaItem, savePdfFromUrl } from '../actions.js';
import { extraModes, extraDefaultMode, isExtraMode, renderExtraMode, leaveExtraMode, onExtraPaneClick, onExtraPaneChange, onTopicSubmit, goToPdfPage } from './item-extra.js';
import { renderMaterialsTab, handleMaterialClick, handleMaterialChange, toggleTiredItem } from '../materials.js';
import { isReadable } from '../palette.js';
import { renderDiagrams } from '../diagrams.js';
import { zoomFigureOnClick } from '../figure-zoom.js';
import { cancelTldr, onTldrChange, takeTldrNow, tldrJob } from '../tldr-ai.js';
import { setDockContext } from '../web-dock.js';
import { loadCatalog, lessonsOfItem } from '../course/catalog.js';
import { jobOf, onJobsChange, openCreateDialog } from '../course/jobs.js';

// Preferências da sessão (sobrevivem à troca de item).
const prefs = { side: 'notes', notesMode: 'edit', summaryMode: 'preview', follow: true, fontSize: null };
const QUIET_ORIGINS = new Set(['notes', 'summary', 'player', 'scroll', 'open', 'focus', 'details', 'course', 'settings', 'hints', 'tired', 'pdfpage', 'materials-seen']);
const SIDE_TABS = [
  ['notes', '📝 Notas'],
  ['summary', '✨ Resumo IA'],
  ['materials', '🧠 Materiais'],
  ['highlights', '🖍 Destaques'],
  ['details', '⚙ Detalhes'],
];
const hasTimeline = (it) => !!it.video?.id || isMediaItem(it);
const AI_NAMES = { claude: 'Claude', chatgpt: 'ChatGPT' };

// ---------- cabeçalho ----------

function renderHead(ctx) {
  const it = ctx.item();
  if (!it) return;
  const type = typeById(it.type);
  const focusing = isFocusing(it.id);
  const done = it.status === 'done';
  const discarded = it.status === 'discarded';
  // O botão principal usa a IA escolhida nas Configurações; a outra fica no menu "⋯".
  const provider = store.settings().aiProvider === 'chatgpt' ? 'chatgpt' : 'claude';
  const other = provider === 'chatgpt' ? 'claude' : 'chatgpt';
  const head = ctx.view.querySelector('#head');
  // O cabeçalho é redesenhado a cada gravação de progresso (o vídeo tocando, por exemplo): o menu aberto continua aberto.
  const menuOpen = !!head.querySelector('details.menu')?.open;
  // A aula interativa feita deste estudo (pelo Claude Code): abrir, acompanhar a criação ou criar.
  const readable = isReadable(it);
  const lesson = readable ? lessonsOfItem(it.id)[0] : null;
  const job = readable ? jobOf(it.id) : null;
  head.innerHTML = String(html`
    <a class="icon-btn" href="#/biblioteca" title="Voltar para a biblioteca">←</a>
    <div class="grow study-title">
      <div class="row row-wrap small">
        ${categoryChip(it.category)}
        ${it.subcategories.slice(0, 4).map((s) => html`<a class="chip" href="#/biblioteca?sub=${encodeURIComponent(s)}">${s}</a>`)}
        <span class="muted">${[`${type.icon} ${type.label}`, it.estimatedMinutes ? formatMinutes(it.estimatedMinutes) : '', it.source.author || it.source.siteName || hostOf(it.url)].filter(Boolean).join(' · ')}</span>
        ${statusBadge(it.status)}
        ${aiBadge(it)}
        ${it.tired ? html`<span class="badge badge-tired" title="Aparece em Dias cansados">⚡ Dia cansado</span>` : ''}
      </div>
      <h1 title="${it.title}">${it.important ? html`<span class="star">★</span> ` : ''}${it.title}</h1>
      ${progressBar(it.progress.percent)}
    </div>
    <div class="study-actions">
      <button class="btn btn-sm is-done${done ? ' is-on' : ''}" type="button" data-head="done" title="${done ? 'Estudado (clique para desfazer)' : 'Marcar como estudado'}">✓ Estudado</button>
      <button class="icon-btn is-star${it.important ? ' is-on' : ''}" type="button" data-head="important" title="${it.important ? 'Importante (clique para desmarcar)' : 'Marcar como importante'}" aria-pressed="${String(it.important)}">★</button>
      <button class="icon-btn is-tired${it.tired ? ' is-on' : ''}" type="button" data-head="tired" title="${it.tired ? 'Associado aos dias cansados (clique para tirar)' : 'Associar aos dias cansados (aparece na lista de até 15 min)'}" aria-pressed="${String(it.tired)}">⚡</button>
      <span class="divider"></span>
      ${isReadable(it) ? html`<a class="btn btn-sm" href="#/estudar/${it.id}" title="Ler sem distrações, na aba Estudar: só o texto, com sumário e notas ao lado">📖 Estudar</a>` : ''}
      ${lesson ? html`<a class="btn btn-sm" href="#/aula/${lesson.id}" title="${`Aula interativa feita deste estudo: ${lesson.title}`}">🧭 Aula</a>` : ''}
      ${!lesson && job ? html`<button class="btn btn-sm" type="button" disabled title="${job.stage || 'O Claude Code está escrevendo a aula'}"><span class="cs-spinner"></span> Criando aula…</button>` : ''}
      ${isListenable(it) ? html`<button class="btn btn-sm" type="button" data-head="listen" title="Ouvir com a voz neural, num player com pausar, continuar e ±10 s">🔊 Ouvir</button>` : ''}
      <button class="btn btn-sm btn-ai" type="button" data-head="tldr" data-provider="${provider}" title="Abre o ${AI_NAMES[provider]} com o conteúdo e pede uma explicação enxuta e estruturada">✨ TL;DR</button>
      <button class="btn btn-sm${focusing ? ' is-on' : ''}" type="button" data-head="focus" title="${focusing ? 'Encerrar a sessão de foco' : `Sessão de foco de ${store.settings().focusMinutes} min, com pausa no fim`}">${focusing ? '■ Parar foco' : '⏱ Foco'}</button>
      <details class="menu menu-right">
        <summary class="icon-btn" title="Mais ações" aria-label="Mais ações">⋯</summary>
        <div class="menu-list">
          <button class="menu-item" type="button" data-head="tldr" data-provider="${other}">✨ TL;DR com ${AI_NAMES[other]}</button>
          ${readable && !job ? html`<button class="menu-item" type="button" data-head="lesson" title="O Claude Code lê este estudo e escreve uma aula com passos e diagrama animado, na trilha da área">${lesson ? '🧭 Refazer a aula com o Claude Code…' : '🧭 Criar aula interativa com o Claude Code…'}</button>` : ''}
          ${isHttpUrl(it.url) ? html`<button class="menu-item" type="button" data-head="original">↗ Abrir o original em outra aba</button>` : ''}
          ${hasProgress(it) ? html`<button class="menu-item" type="button" data-head="reset" title="Estudar de novo do começo: zera posição, página, rolagem e aulas e volta para A estudar. Notas, destaques e materiais ficam">↺ Reiniciar progresso</button>` : ''}
          <button class="menu-item${discarded ? '' : ' is-danger'}" type="button" data-head="discard">${discarded ? '↩ Tirar dos descartáveis' : '🗑 Marcar como descartável'}</button>
        </div>
      </details>
    </div>`);
  if (menuOpen) head.querySelector('details.menu').open = true;
}

async function onHeadClick(ctx, event) {
  const button = event.target.closest('[data-head]');
  if (!button) return;
  const action = button.dataset.head;
  if (action === 'done') await changeStatusWithFeedback(ctx.id, 'done');
  else if (action === 'discard') await changeStatusWithFeedback(ctx.id, 'discarded');
  else if (action === 'reset') await resetProgressWithFeedback([ctx.id], { before: () => stopTracking(ctx), after: () => ctx.mode && ctx.rerender() });
  else if (action === 'lesson') {
    button.closest('details')?.removeAttribute('open');
    openCreateDialog(ctx.item(), { redo: lessonsOfItem(ctx.id).length > 0 });
  } else if (action === 'important') await store.toggleImportant(ctx.id);
  else if (action === 'tired') await toggleTiredItem(ctx.id);
  else if (action === 'tldr') await startTldr(ctx, button.dataset.provider);
  else if (action === 'focus') (isFocusing(ctx.id) ? stopFocus : startFocus)(ctx.id);
  else if (action === 'original') await openOriginal(ctx.id);
  else if (action === 'listen') readAloud(ctx.id);
}

/** Para o player e a leitura sem salvar, para a posição atual não voltar a ser gravada ao reiniciar ou desfazer. */
function stopTracking(ctx) {
  if (!ctx.mode) return;
  ctx.player?.destroy();
  ctx.player = null;
  ctx.pendingSeek = null;
  ctx.nearEndPrompted = false;
  ctx.pdfStart = 0;
  ctx.pane.replaceChildren();
}

// ---------- modos do conteúdo ----------

function modesFor(it) {
  const modes = extraModes(it);
  if (it.video?.id) modes.push(['video', '🎬 Vídeo + transcrição']);
  else if (it.video?.playlistId) modes.push(['video', '▶ Playlist']);
  if (it.type === 'course') modes.push(['course', '🎓 Progresso do curso']);
  if (!it.video && !it.file && it.type !== 'topic') modes.push(['reader', '📖 Leitura']);
  if (isHttpUrl(it.url)) modes.push(['web', '🌐 Página original']);
  if (it.summary.trim()) modes.push(['tldr', '✨ TL;DR']);
  return modes;
}

function defaultMode(it) {
  const extra = extraDefaultMode(it);
  if (extra) return extra;
  if (it.video) return 'video';
  if (it.type === 'course') return 'course';
  if ((looksLikePdf(it.url) && !it.hasArticle) || it.type === 'podcast') return 'web';
  return modesFor(it).some(([id]) => id === 'reader') ? 'reader' : modesFor(it)[0]?.[0] || 'reader';
}

function renderModeTabs(ctx) {
  const modes = modesFor(ctx.item());
  ctx.view.querySelector('#mode-tabs').innerHTML = String(
    html`${modes.map(([id, label]) => html`<button type="button" class="tab${ctx.mode === id ? ' is-on' : ''}" data-mode="${id}">${label}</button>`)}`,
  );
}

function setMode(ctx, mode) {
  ctx.modeToken++;
  savePlayerProgress(ctx, true);
  leaveExtraMode(ctx);
  ctx.player?.destroy();
  ctx.player = null;
  ctx.blocks = [];
  ctx.currentBlock = -1;
  clearHighlights();
  ctx.mode = mode;
  renderModeTabs(ctx);
  ctx.pane.scrollTop = 0;
  ctx.pane.className = `study-pane mode-${mode}`;
  if (isExtraMode(mode)) renderExtraMode(ctx, mode);
  else if (mode === 'video') renderVideo(ctx);
  else if (mode === 'course') renderCourse(ctx);
  else if (mode === 'web') renderWeb(ctx);
  else if (mode === 'tldr') renderTldrPage(ctx);
  else renderReader(ctx);
}

// ---------- vídeo + transcrição ----------

function youtubeUrl(it, seconds = 0) {
  if (!it.video?.id) return `https://www.youtube.com/playlist?list=${it.video?.playlistId || ''}`;
  return `https://www.youtube.com/watch?v=${it.video.id}${seconds > 5 ? `&t=${Math.floor(seconds)}s` : ''}`;
}

function renderVideo(ctx) {
  const it = ctx.item();
  const video = it.video;
  ctx.pane.innerHTML = String(html`
    <div class="video-layout">
      <div class="player-box" id="player-box"></div>
      <div class="player-bar">
        ${video.id
          ? html`
            <button class="btn btn-sm" type="button" data-pl="back" title="Voltar 10 segundos">⟲ 10s</button>
            <button class="btn btn-sm" type="button" data-pl="fwd" title="Avançar 10 segundos">10s ⟳</button>
            <select class="select-sm" data-pl="rate" title="Velocidade">${[0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => html`<option value="${String(r)}" ${r === 1 ? 'selected' : ''}>${String(r)}x</option>`)}</select>
            <button class="btn btn-sm" type="button" data-pl="stamp" title="Insere o tempo atual nas notas">⏱ Anotar este momento</button>`
          : ''}
        <span class="spacer"></span>
        <a class="btn btn-sm" href="${youtubeUrl(it, it.progress.position)}" target="_blank" rel="noopener noreferrer">↗ Abrir no YouTube</a>
      </div>
      ${video.id
        ? html`
          <div class="transcript">
            <div class="transcript-head">
              <input type="search" id="tr-search" placeholder="Buscar na transcrição…" />
              <span class="small faint" id="tr-count"></span>
              <select class="select-sm" id="tr-track" title="Idioma da transcrição" hidden></select>
              <label class="check small" title="Rola a transcrição junto com o vídeo"><input type="checkbox" id="tr-follow" ${prefs.follow ? 'checked' : ''} /> Seguir o vídeo</label>
              <button class="btn btn-sm" type="button" data-tr="copy" title="Copiar a transcrição">📋</button>
              <button class="btn btn-sm" type="button" data-tr="paste" title="Colar uma transcrição manualmente">📝</button>
              <button class="btn btn-sm" type="button" data-tr="reload" title="Buscar de novo no YouTube">↻</button>
            </div>
            <div class="transcript-body" id="tr-body"></div>
          </div>`
        : html`<p class="small muted pad">Playlist salva como curso. Use a aba "Progresso do curso" para marcar as aulas assistidas.</p>`}
    </div>`);

  const start = video.id && it.progress.percent < 98 ? it.progress.position : 0;
  ctx.player = new YouTubePlayer(ctx.pane.querySelector('#player-box'), {
    videoId: video.id,
    playlistId: video.id ? null : video.playlistId,
    start,
    onTime: (t, d) => onPlayerTime(ctx, t, d),
    onError: (code) => showPlayerError(ctx, code),
    onReady: () => {
      if (ctx.pendingSeek != null) {
        ctx.player.seek(ctx.pendingSeek);
        ctx.pendingSeek = null;
      }
    },
  });
  if (video.id) loadTranscript(ctx);
}

function showPlayerError(ctx, code) {
  const box = ctx.pane.querySelector('#player-box');
  if (!box) return;
  const it = ctx.item();
  const notice = document.createElement('div');
  notice.className = 'player-error';
  notice.innerHTML = String(html`
    <p>O YouTube não deixou tocar o vídeo aqui (${PLAYER_ERRORS[code] || `erro ${code}`}).</p>
    <a class="btn btn-primary" href="${youtubeUrl(it, it.progress.position)}" target="_blank" rel="noopener noreferrer">↗ Assistir no YouTube</a>
    ${it.video?.id ? html`<p class="small muted">A transcrição, as notas e o TL;DR continuam funcionando aqui.</p>` : ''}`);
  box.append(notice);
}

function groupSegments(segments) {
  const blocks = [];
  let current = null;
  for (const seg of segments) {
    const breakHere = !current || seg.s - current.s >= 20 || current.t.length > 280 || (/[.!?]$/.test(current.t) && current.t.length > 140);
    if (breakHere) {
      current = { s: seg.s, t: seg.t };
      blocks.push(current);
    } else {
      current.t += ` ${seg.t}`;
    }
  }
  return blocks;
}

async function loadTranscript(ctx, { force = false, trackKey = '' } = {}) {
  const body = ctx.pane.querySelector('#tr-body');
  if (!body) return;
  let content = await store.getContent(ctx.id);
  if (!content?.transcript || force) {
    body.innerHTML = '<div class="state"><span class="spinner"></span> Buscando a transcrição no YouTube…</div>';
    try {
      await loadTranscriptForItem(ctx.id, trackKey);
      content = await store.getContent(ctx.id);
    } catch (e) {
      if (body.isConnected) showTranscriptError(ctx, e.message);
      return;
    }
  }
  if (body.isConnected && ctx.mode === 'video' && content?.transcript) drawTranscript(ctx, content.transcript);
}

function showTranscriptError(ctx, message) {
  const body = ctx.pane.querySelector('#tr-body');
  if (!body) return;
  body.innerHTML = String(html`
    <div class="empty small-empty">
      <div class="empty-icon">💬</div>
      <h3>Sem transcrição por aqui</h3>
      <p class="muted">${message}</p>
      <div class="row row-wrap center">
        <button class="btn btn-sm" type="button" data-tr="reload">↻ Tentar de novo</button>
        <button class="btn btn-sm" type="button" data-tr="capture" title="Abre o vídeo em uma aba em segundo plano e lê o painel 'Mostrar transcrição'">📥 Ler da página do YouTube</button>
        <button class="btn btn-sm" type="button" data-tr="paste">📝 Colar manualmente</button>
      </div>
    </div>`);
}

function drawTranscript(ctx, transcript) {
  const body = ctx.pane.querySelector('#tr-body');
  if (!body) return;
  ctx.transcript = transcript;
  ctx.blocks = groupSegments(transcript.segments || []);
  ctx.currentBlock = -1;
  const kind = { asr: 'gerada automaticamente', manual: 'legenda', pasted: 'colada manualmente', page: 'lida da página do YouTube' }[transcript.kind] || '';
  body.innerHTML = String(html`
    ${ctx.blocks.map((b, i) => html`<p class="seg" data-i="${String(i)}" data-ts="${formatClock(b.s)}">${b.t}</p>`)}
    <p class="tr-info small faint">Transcrição ${transcript.label ? `${transcript.label} ` : ''}(${kind}) · clique em um trecho para pular o vídeo · selecione texto para destacar.</p>`);
  const select = ctx.pane.querySelector('#tr-track');
  const tracks = transcript.tracks || [];
  if (select && tracks.length > 1) {
    select.hidden = false;
    select.innerHTML = String(html`${tracks.map((t) => {
      const key = `${t.lang}:${t.kind}`;
      return html`<option value="${key}" ${key === `${transcript.lang}:${transcript.kind}` ? 'selected' : ''}>${t.label}${t.kind === 'asr' ? ' (auto)' : ''}</option>`;
    })}`);
  }
  if (ctx.player) syncTranscript(ctx, ctx.player.time);
  reapplyHighlights(ctx);
}

function syncTranscript(ctx, time) {
  if (!ctx.blocks.length) return;
  let lo = 0;
  let hi = ctx.blocks.length - 1;
  let index = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.blocks[mid].s <= time + 0.25) {
      index = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (index === ctx.currentBlock) return;
  const body = ctx.pane.querySelector('#tr-body');
  if (!body) return;
  body.querySelector('.seg.is-current')?.classList.remove('is-current');
  const el = body.querySelector(`.seg[data-i="${index}"]`);
  el?.classList.add('is-current');
  ctx.currentBlock = index;
  if (prefs.follow && el && !el.hidden && Date.now() - ctx.lastUserScroll > 4000) {
    body.scrollTo({ top: Math.max(0, el.offsetTop - body.clientHeight / 3), behavior: 'smooth' });
  }
}

function onPlayerTime(ctx, time, duration) {
  syncTranscript(ctx, time);
  savePlayerProgress(ctx);
  const it = ctx.item();
  if (duration && time / duration > 0.95 && !ctx.nearEndPrompted && it?.status !== 'done') {
    ctx.nearEndPrompted = true;
    toast('Chegou ao fim do vídeo 🎉', { timeout: 12000, action: { label: '✓ Marcar como estudado', onClick: () => changeStatusWithFeedback(ctx.id, 'done') } });
  }
}

function savePlayerProgress(ctx, force = false) {
  const player = ctx.player;
  const it = ctx.item();
  if (!player || !it?.video?.id || !(player.time > 0)) return;
  const now = Date.now();
  if (!force && now - (ctx.lastProgressSave || 0) < 10000) return;
  ctx.lastProgressSave = now;
  const time = player.time;
  const duration = player.duration || it.video.durationSec;
  store.updateItem(
    ctx.id,
    (cur) => {
      const percent = duration ? Math.min(100, Math.max(cur.progress.percent, (time / duration) * 100)) : cur.progress.percent;
      const patch = { progress: { ...cur.progress, position: Math.floor(time), percent } };
      if (cur.status === 'todo' && time > 60) Object.assign(patch, { status: 'doing' });
      if (duration && !cur.video.durationSec) {
        patch.video = { ...cur.video, durationSec: Math.round(duration) };
        if (!cur.estimatedMinutes) patch.estimatedMinutes = Math.max(1, Math.round(duration / 60));
      }
      return patch;
    },
    'player',
  );
}

async function captureTranscriptFromPage(ctx) {
  const it = ctx.item();
  const body = ctx.pane.querySelector('#tr-body');
  if (!body) return;
  body.innerHTML = '<div class="state"><span class="spinner"></span> Abrindo o vídeo em segundo plano para ler a transcrição…</div>';
  let tab;
  try {
    tab = await chrome.tabs.create({ url: youtubeUrl(it), active: false });
    await waitForTabComplete(tab.id, 30000);
    await new Promise((r) => setTimeout(r, 2500));
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib/vendor/readability/Readability.js', 'content/extract.js'] });
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => globalThis.__estudotecaScrapeTranscript() });
    const { segments = [], reason = '' } = res?.result || {};
    if (!segments.length) throw new Error(reason || 'Não encontrei a transcrição na página.');
    const transcript = { lang: '', label: '', kind: 'page', segments, fetchedAt: Date.now() };
    await store.saveContent(ctx.id, { transcript });
    await store.updateItem(ctx.id, { hasTranscript: true }, 'transcript');
    if (ctx.mode === 'video') drawTranscript(ctx, transcript);
  } catch (e) {
    showTranscriptError(ctx, e.message);
  } finally {
    if (tab) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function pasteTranscript(ctx) {
  const text = await promptDialog({
    title: 'Colar transcrição',
    label: 'Cole a transcrição. Linhas com tempo (0:12) viram trechos clicáveis; sem tempo, vira um bloco único.',
    multiline: true,
    placeholder: '0:00\nOlá, neste vídeo...\n0:12\nPrimeiro conceito...',
    okLabel: 'Salvar transcrição',
  });
  if (!text?.trim()) return;
  const segments = parsePastedTranscript(text);
  const transcript = { lang: '', label: '', kind: 'pasted', segments, fetchedAt: Date.now() };
  await store.saveContent(ctx.id, { transcript });
  await store.updateItem(ctx.id, { hasTranscript: true }, 'transcript');
  if (ctx.mode === 'video') drawTranscript(ctx, transcript);
  toast(`Transcrição salva (${segments.length} trecho(s)).`, { type: 'ok' });
}

function filterTranscript(ctx, query) {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const el of ctx.pane.querySelectorAll('#tr-body .seg')) {
    const match = !words.length || words.every((w) => normalizeText(el.textContent).includes(w));
    el.hidden = !match;
    if (match) shown++;
  }
  const count = ctx.pane.querySelector('#tr-count');
  if (count) count.textContent = words.length ? `${shown} trecho(s)` : '';
}

// ---------- leitura ----------

async function renderReader(ctx) {
  const it = ctx.item();
  ctx.pane.innerHTML = '<div class="reader"><div class="state"><span class="spinner"></span> Carregando o texto…</div></div>';
  let content = await store.getContent(ctx.id);
  if (!content?.article && canReadArticle(it)) {
    const state = ctx.pane.querySelector('.state');
    if (state) state.innerHTML = '<span class="spinner"></span> Buscando o texto no site e montando a leitura limpa…';
    try {
      await loadArticleForItem(ctx.id);
      content = await store.getContent(ctx.id);
    } catch (e) {
      if (ctx.mode === 'reader') showReaderError(ctx, e.message);
      return;
    }
  }
  if (ctx.mode !== 'reader') return;
  if (!content?.article) {
    showReaderError(ctx, 'Ainda não há texto salvo para este item.');
    return;
  }
  drawArticle(ctx, content.article);
}

function showReaderError(ctx, message) {
  ctx.pane.innerHTML = String(html`
    <div class="reader">
      <div class="empty">
        <div class="empty-icon">📄</div>
        <h3>Não deu para montar a leitura</h3>
        <p class="muted">${message}</p>
        <div class="row row-wrap center">
          <button class="btn" type="button" data-rd="reload">↻ Tentar de novo</button>
          ${isHttpUrl(ctx.item().url) ? html`<button class="btn" type="button" data-mode-switch="web">🌐 Ver a página original aqui</button>` : ''}
          <button class="btn" type="button" data-rd="paste">📝 Colar o texto manualmente</button>
        </div>
      </div>
    </div>`);
}

function drawArticle(ctx, article) {
  const it = ctx.item();
  const fontSize = prefs.fontSize || store.settings().readerFontSize;
  const body = article.html
    ? sanitizeHtml(article.html, it.url)
    : escapeHtml(article.text)
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
  const minutes = Math.max(1, Math.round((article.wordCount || wordCount(article.text)) / 200));
  const origin = { tab: 'capturado da aba', fetch: 'baixado do site', manual: 'colado manualmente', markdown: `importado de ${article.fileName || 'um .md'}` }[article.source] || '';
  const chat = article.chat ? ` · conversa no ${article.chat}${article.prompts ? ` (${article.prompts} prompt${article.prompts > 1 ? 's' : ''})` : ''}` : '';
  const reloadTitle = isAiChatUrl(it.url) ? 'Ler a conversa inteira de novo na aba da IA' : 'Baixar o texto de novo do site';
  ctx.pane.innerHTML = String(html`
    <div class="reader">
      <div class="reader-bar">
        <button class="btn btn-sm" type="button" data-rd="smaller" title="Diminuir a fonte">A−</button>
        <button class="btn btn-sm" type="button" data-rd="bigger" title="Aumentar a fonte">A+</button>
        <span class="small muted ellipsis">📖 ${formatMinutes(minutes)} de leitura${chat}${article.byline ? ` · ${article.byline}` : ''}${origin ? ` · ${origin} ${relativeTime(article.fetchedAt)}` : ''}</span>
        <span class="spacer"></span>
        ${canReadArticle(it) ? html`<button class="btn btn-sm" type="button" data-rd="reload" title="${reloadTitle}">↻ Atualizar</button>` : ''}
      </div>
      <article class="reader-body markdown" id="reader-body" style="font-size:${String(fontSize)}px">
        <h1 class="reader-title">${article.title || it.title}</h1>
        ${raw(body)}
      </article>
      <div class="reader-end">
        <p class="muted">Fim do texto. E agora?</p>
        <div class="row row-wrap center">
          <button class="btn btn-primary" type="button" data-rd="done">✓ Marcar como estudado</button>
          <button class="btn" type="button" data-rd="notes">📝 Resumir com minhas palavras</button>
          <button class="btn" type="button" data-rd="tldr">✨ TL;DR para revisar</button>
        </div>
      </div>
    </div>`);
  reapplyHighlights(ctx);
  renderDiagrams(ctx.pane.querySelector('#reader-body'))
    .then((drawn) => drawn && reapplyHighlights(ctx))
    .catch((error) => console.warn('Sinapse: diagramas', error));
  requestAnimationFrame(() => {
    const max = ctx.pane.scrollHeight - ctx.pane.clientHeight;
    if (it.progress.scroll > 0.02 && max > 0) ctx.pane.scrollTop = it.progress.scroll * max;
  });
}

async function pasteArticle(ctx) {
  const text = await promptDialog({ title: 'Colar texto', label: 'Cole o texto do artigo (parágrafos separados por linha em branco).', multiline: true, okLabel: 'Salvar texto' });
  if (!text?.trim()) return;
  const it = ctx.item();
  const article = { html: '', text: text.trim(), title: it.title, byline: '', siteName: '', lang: '', wordCount: wordCount(text), source: 'manual', fetchedAt: Date.now() };
  await store.saveContent(ctx.id, { article });
  await store.updateItem(ctx.id, { hasArticle: true, estimatedMinutes: it.estimatedMinutes || Math.max(1, Math.round(article.wordCount / 200)) }, 'article');
  if (ctx.mode === 'reader') drawArticle(ctx, article);
}

function saveReadProgress(ctx) {
  if (ctx.mode !== 'reader' || !ctx.pane.querySelector('#reader-body')) return;
  const max = ctx.pane.scrollHeight - ctx.pane.clientHeight;
  if (max <= 0) return;
  const ratio = Math.min(1, ctx.pane.scrollTop / max);
  store.updateItem(
    ctx.id,
    (cur) => {
      const patch = { progress: { ...cur.progress, scroll: ratio, percent: Math.max(cur.progress.percent, Math.round(ratio * 100)) } };
      if (cur.status === 'todo' && ratio > 0.15) Object.assign(patch, { status: 'doing' });
      return patch;
    },
    'scroll',
  );
}

// ---------- página original ----------

function renderWeb(ctx) {
  const it = ctx.item();
  // O Chrome não abre o visualizador de PDF em iframe com sandbox; para o resto, o sandbox impede o site de navegar a Sinapse.
  const pdf = it.type === 'paper' || looksLikePdf(it.url);
  ctx.pane.innerHTML = String(html`
    <div class="web">
      <div class="reader-bar">
        <span class="small muted">🌐 Página original embutida. Sites que exigem login ou bloqueiam scripts podem não funcionar aqui.</span>
        <span class="spacer"></span>
        ${pdfUrlOf(it.url) && !it.file ? html`<button class="btn btn-sm btn-primary" type="button" data-web="save-pdf" title="Baixa o PDF para ler offline, extrair o texto (TL;DR do conteúdo inteiro) e enviar ao Gemini Notebook">📥 Guardar o PDF</button>` : ''}
        <button class="btn btn-sm" type="button" data-web="reload">↻ Recarregar</button>
        <button class="btn btn-sm" type="button" data-web="open">↗ Abrir em nova aba</button>
      </div>
      ${pdf
        ? html`<iframe class="web-frame" id="web-frame" src="${it.url}" title="Página original" allow="fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
        : html`<iframe class="web-frame" id="web-frame" src="${it.url}" title="Página original"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-presentation"
            allow="fullscreen; clipboard-write" referrerpolicy="strict-origin-when-cross-origin"></iframe>`}
    </div>`);
}

// ---------- curso ----------

function coursePercent(it) {
  if (!it.lessons.length) return Math.round(it.progress.percent);
  return Math.round((it.lessons.filter((l) => l.done).length / it.lessons.length) * 100);
}

function renderCourse(ctx) {
  const it = ctx.item();
  const total = it.lessons.length;
  const done = it.lessons.filter((l) => l.done).length;
  const pct = coursePercent(it);
  ctx.pane.innerHTML = String(html`
    <div class="course">
      <div class="course-head">
        <div class="course-pct"><b>${String(pct)}%</b><span class="small muted">${total ? `${done} de ${total} aulas` : 'progresso manual'}</span></div>
        <div class="grow"><div class="progress progress-lg"><span style="width:${String(pct)}%"></span></div></div>
        <button class="btn btn-primary" type="button" data-course="continue" ${isHttpUrl(it.url) ? '' : 'disabled'}>▶ Continuar no site</button>
      </div>
      <p class="small muted">${it.openedAt ? `Última vez aberto ${relativeTime(it.openedAt)}. ` : ''}Cursos parados há mais de 7 dias aparecem em destaque no painel para você não esquecer.</p>
      ${total
        ? ''
        : html`<label class="field-label" for="course-manual">Progresso manual: <b id="manual-pct">${String(pct)}%</b></label>
            <input type="range" id="course-manual" min="0" max="100" step="5" value="${String(pct)}" data-course="manual" />`}
      <h3 class="section-title">Aulas e módulos</h3>
      ${total
        ? html`<ul class="lessons">${it.lessons.map(
            (l) => html`<li class="${l.done ? 'is-done' : ''}">
              <label class="check"><input type="checkbox" data-lesson="${l.id}" ${l.done ? 'checked' : ''} /> <span>${l.title}</span></label>
              <button class="icon-btn" type="button" data-lesson-rm="${l.id}" title="Remover">×</button>
            </li>`,
          )}</ul>`
        : html`<p class="muted small">Nenhuma aula cadastrada. Cole o sumário do curso (uma aula por linha) para acompanhar aula por aula.</p>`}
      <form class="row lesson-form" data-course="add-form">
        <input type="text" id="lesson-new" placeholder="Nova aula ou módulo" />
        <button class="btn" type="submit">Adicionar</button>
        <button class="btn" type="button" data-course="paste">📋 Colar lista</button>
      </form>
    </div>`);
}

async function updateLessons(ctx, mutate) {
  const after = await store.updateItem(
    ctx.id,
    (cur) => {
      const lessons = mutate(cur.lessons.map((l) => ({ ...l })));
      const pct = lessons.length ? Math.round((lessons.filter((l) => l.done).length / lessons.length) * 100) : cur.progress.percent;
      const patch = { lessons, progress: { ...cur.progress, percent: pct } };
      if (cur.status === 'todo' && lessons.some((l) => l.done)) Object.assign(patch, { status: 'doing' });
      return patch;
    },
    'course',
  );
  renderCourse(ctx);
  if (after.lessons.length && after.lessons.every((l) => l.done) && after.status !== 'done') {
    toast('Todas as aulas concluídas! 🎉', { timeout: 12000, action: { label: '✓ Marcar curso como estudado', onClick: () => changeStatusWithFeedback(ctx.id, 'done') } });
  }
}

// ---------- TL;DR ----------

/** A resposta da IA (o Resumo IA) em HTML, com a seção TL;DR em destaque no lugar dela. */
function tldrHtml(it) {
  const { before, tldr, after } = splitTldr(it.summary);
  const highlight = tldr ? `<section class="tldr-highlight">${markdownOf(it, tldr)}</section>` : '';
  return markdownOf(it, before) + highlight + markdownOf(it, after);
}

/**
 * Aba ✨ TL;DR, ao lado da Leitura e da Página original nos conteúdos com Resumo IA: a resposta da IA inteira numa tela
 * de leitura, com a mesma fonte do texto, e a seção TL;DR em destaque.
 */
function renderTldrPage(ctx, body = tldrHtml(ctx.item())) {
  const it = ctx.item();
  ctx.tldrShown = body;
  ctx.pane.innerHTML = String(html`
    <div class="reader">
      <div class="reader-bar">
        <button class="btn btn-sm" type="button" data-rd="smaller" title="Diminuir a fonte">A−</button>
        <button class="btn btn-sm" type="button" data-rd="bigger" title="Aumentar a fonte">A+</button>
        <span class="small muted ellipsis">✨ Resposta da IA · ${formatMinutes(Math.max(1, Math.round(wordCount(it.summary) / 200)))} de leitura</span>
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" data-tldr="copy" title="Copiar a resposta em Markdown">📋 Copiar</button>
        <button class="btn btn-sm" type="button" data-tldr="edit" title="Editar na aba Resumo IA">✎ Editar</button>
      </div>
      <article class="reader-body markdown" id="tldr-body" style="font-size:${String(ctx.fontSize())}px">${raw(body)}</article>
      <div class="reader-end">
        <div class="row row-wrap center">
          <button class="btn btn-primary" type="button" data-rd="done">✓ Marcar como estudado</button>
          <button class="btn" type="button" data-rd="notes">📝 Resumir com minhas palavras</button>
        </div>
      </div>
    </div>`);
}

/** Acompanha o Resumo IA: redesenha só quando a resposta muda, sem perder a rolagem, e sai da aba se ela foi apagada. */
function refreshTldrPage(ctx) {
  const it = ctx.item();
  if (!it.summary.trim()) {
    setMode(ctx, defaultMode(it));
    return;
  }
  const body = tldrHtml(it);
  if (body === ctx.tldrShown) return;
  const top = ctx.pane.scrollTop;
  renderTldrPage(ctx, body);
  ctx.pane.scrollTop = top;
}

// ---------- painel lateral ----------

function renderSideTabs(ctx) {
  const it = ctx.item();
  ctx.view.querySelector('#side-tabs').innerHTML = String(html`${SIDE_TABS.map(([id, label]) => {
    const total = id === 'highlights' ? it.highlights.length : id === 'materials' ? it.materials.length : 0;
    const count = total ? ` (${total})` : '';
    return html`<button type="button" class="tab${ctx.sideTab === id ? ' is-on' : ''}" data-side="${id}">${label}${count}</button>`;
  })}`);
}

function setSide(ctx, tab) {
  ctx.editor?.save.flush();
  ctx.sideTab = SIDE_TABS.some(([id]) => id === tab) ? tab : 'notes';
  prefs.side = ctx.sideTab;
  renderSideTabs(ctx);
  renderSide(ctx);
}

function renderSide(ctx) {
  // Salva o que ainda está no debounce antes de recriar o editor a partir do estado.
  ctx.editor?.save.flush();
  ctx.editor = null;
  if (ctx.sideTab === 'summary') renderEditor(ctx, 'summary');
  else if (ctx.sideTab === 'materials') renderMaterialsTab(ctx.side, ctx.id);
  else if (ctx.sideTab === 'highlights') renderHighlights(ctx);
  else if (ctx.sideTab === 'details') renderDetails(ctx);
  else renderEditor(ctx, 'notes');
}

const EDITORS = {
  notes: {
    field: 'notes',
    modeKey: 'notesMode',
    placeholder: 'Anote com suas palavras: o que é, por que importa, exemplos, dúvidas…\n\nMarkdown: **negrito**, `código`, - listas, - [ ] tarefas.\n[[ ]] liga a outro estudo · ⏱ marca o tempo do vídeo.',
  },
  summary: {
    field: 'summary',
    modeKey: 'summaryMode',
    placeholder: 'Cole aqui o TL;DR que a IA gerou, para revisar depois sem reabrir o conteúdo.',
  },
};

function renderEditor(ctx, kind) {
  const cfg = EDITORS[kind];
  const it = ctx.item();
  const value = it[cfg.field];
  const mode = value.trim() ? prefs[cfg.modeKey] : 'edit';
  ctx.side.innerHTML = String(html`
    ${kind === 'summary'
      ? html`<div class="summary-intro">
          <p class="small muted">✨ Gere o TL;DR: a IA abre no navegador ao lado com o conteúdo e um pedido de explicação enxuta e estruturada. Quando ela termina, a resposta vem sozinha para cá (e para a aba ✨ TL;DR, ao lado da Leitura). Se a IA pedir para entrar na conta, entre lá e a Sinapse continua.</p>
          <div class="row row-wrap">
            <button class="btn btn-sm btn-ai" type="button" data-ed="tldr" data-provider="claude">✨ Claude</button>
            <button class="btn btn-sm btn-ai" type="button" data-ed="tldr" data-provider="chatgpt">✨ ChatGPT</button>
            <button class="btn btn-sm" type="button" data-ed="copy-prompt">📋 Copiar o prompt</button>
          </div>
          <div class="tldr-job" id="tldr-job" role="status" hidden></div>
          <label class="check small"><input type="checkbox" id="summary-tired" ${it.summaryTired ? 'checked' : ''} /> ⚡ Usar este resumo nos dias cansados</label>
        </div>`
      : ''}
    <div class="md-box">
      <div class="md-toolbar">
        <button type="button" data-md="bold" title="Negrito"><b>B</b></button>
        <button type="button" data-md="italic" title="Itálico"><i>I</i></button>
        <button type="button" data-md="code" title="Código">{ }</button>
        <button type="button" data-md="heading" title="Título">H</button>
        <button type="button" data-md="list" title="Lista">•</button>
        <button type="button" data-md="task" title="Tarefa">☐</button>
        <button type="button" data-md="quote" title="Citação">❝</button>
        <button type="button" data-md="link" title="Link">🔗</button>
        ${hasTimeline(it) ? html`<button type="button" data-md="stamp" title="Inserir o tempo atual do vídeo">⏱</button>` : ''}
        <button type="button" data-md="wiki" title="Ligar a outro estudo ([[ ]])">[[ ]]</button>
        <span class="spacer"></span>
        <span class="small faint" id="ed-state"></span>
        <button type="button" class="${mode === 'edit' ? 'is-on' : ''}" data-md-mode="edit" title="Editar">✎</button>
        <button type="button" class="${mode === 'preview' ? 'is-on' : ''}" data-md-mode="preview" title="Visualizar">👁</button>
      </div>
      <textarea class="md-editor" id="editor" placeholder="${cfg.placeholder}" ${mode === 'preview' ? 'hidden' : ''}>${value}</textarea>
      <div class="md-preview markdown" id="preview" ${mode === 'edit' ? 'hidden' : ''}></div>
    </div>`);
  const el = ctx.side.querySelector('#editor');
  const stateEl = ctx.side.querySelector('#ed-state');
  const save = debounce(async () => {
    await store.updateItem(ctx.id, { [cfg.field]: el.value }, kind);
    stateEl.textContent = 'Salvo ✓';
  }, 600);
  el.addEventListener('input', () => {
    stateEl.textContent = 'Salvando…';
    save();
  });
  ctx.editor = { kind, cfg, el, save };
  if (mode === 'preview') renderPreview(ctx);
  if (kind === 'summary') refreshTldrJob(ctx);
}

/** O TL;DR em andamento, no Resumo IA: a etapa (abrindo, respondendo, copiando) e "Usar a resposta" ou "Cancelar". */
function refreshTldrJob(ctx) {
  const box = ctx.side.querySelector('#tldr-job');
  if (!box) return;
  const job = tldrJob(ctx.id);
  const markup = job
    ? String(html`
        <span class="spinner" aria-hidden="true"></span>
        <span class="grow small">${job.text}</span>
        <span class="tldr-job-actions">
          ${job.canTake ? html`<button class="btn btn-sm btn-primary" type="button" data-ed="tldr-take" title="Guardar agora o que a IA já escreveu no navegador ao lado">✓ Usar a resposta</button>` : ''}
          <button class="btn btn-sm btn-ghost" type="button" data-ed="tldr-cancel" title="Parar de esperar (a conversa continua no navegador ao lado)">Cancelar</button>
        </span>`)
    : '';
  box.hidden = !job;
  if (box.dataset.html !== markup) {
    box.innerHTML = markup;
    box.dataset.html = markup;
  }
  for (const button of ctx.side.querySelectorAll('[data-ed="tldr"]')) button.disabled = !!job;
}

/** ✨ TL;DR do estudo: o Resumo IA fica à vista, para acompanhar o pedido e ver a resposta chegar. */
async function startTldr(ctx, providerId) {
  if (ctx.sideTab !== 'summary') setSide(ctx, 'summary');
  await runTldr(ctx.id, providerId);
}

function renderPreview(ctx) {
  const it = ctx.item();
  const preview = ctx.side.querySelector('#preview');
  if (!preview || !ctx.editor) return;
  const value = ctx.editor.el.value;
  preview.innerHTML = value.trim() ? markdownOf(it, value) : '<p class="muted">Nada escrito ainda.</p>';
}

/** Markdown do item na tela: [12:34] vira botão que leva ao momento do vídeo e [[ ]] liga a outro estudo. */
function markdownOf(it, value) {
  return renderMarkdown(value, {
    timestamps: hasTimeline(it),
    resolveWiki: (target) => {
      const ref = store.resolveItemRef(target);
      return ref ? { id: ref.id, title: ref.title } : null;
    },
  });
}

/** Leva o vídeo ou áudio ao momento pedido; fora desse modo, abre o modo e vai assim que o player estiver pronto. */
function seekMedia(ctx, seconds) {
  const it = ctx.item();
  if ((ctx.mode === 'video' || ctx.mode === 'media') && ctx.player) ctx.player.seek(seconds);
  else if (it.video?.id || isMediaItem(it)) {
    ctx.pendingSeek = seconds;
    setMode(ctx, it.video?.id ? 'video' : 'media');
  }
}

function editAt(el, transform) {
  const { selectionStart: start, selectionEnd: end, value } = el;
  const { text, selectFrom, selectTo } = transform(value.slice(start, end), start);
  el.setRangeText(text, start, end, 'end');
  if (selectFrom != null) el.setSelectionRange(selectFrom, selectTo);
  el.focus();
  el.dispatchEvent(new Event('input'));
}

const wrap = (before, after = before, placeholder = 'texto') => (selected, start) => {
  const inner = selected || placeholder;
  return { text: `${before}${inner}${after}`, selectFrom: start + before.length, selectTo: start + before.length + inner.length };
};

function prefixLines(el, prefix) {
  const { value } = el;
  const lineStart = value.lastIndexOf('\n', el.selectionStart - 1) + 1;
  let lineEnd = value.indexOf('\n', el.selectionEnd);
  if (lineEnd < 0) lineEnd = value.length;
  const block = value.slice(lineStart, lineEnd);
  el.setSelectionRange(lineStart, lineEnd);
  editAt(el, () => ({ text: block.split('\n').map((line) => `${prefix}${line}`).join('\n') }));
}

function insertText(el, text) {
  editAt(el, () => ({ text }));
}

function insertStamp(ctx) {
  if (!ctx.player || !(ctx.mode === 'media' || ctx.item().video?.id)) {
    toast('Abra o vídeo para marcar o tempo.');
    return;
  }
  const stamp = `[${formatClock(ctx.player.time)}] `;
  if (ctx.sideTab !== 'notes') setSide(ctx, 'notes');
  const el = ctx.editor.el;
  if (el.hidden) setEditorMode(ctx, 'edit');
  const needsBreak = el.value && !el.value.endsWith('\n') && el.selectionStart === el.value.length;
  insertText(el, `${needsBreak ? '\n' : ''}${stamp}`);
}

function setEditorMode(ctx, mode) {
  if (!ctx.editor) return;
  prefs[ctx.editor.cfg.modeKey] = mode;
  ctx.editor.el.hidden = mode !== 'edit';
  ctx.side.querySelector('#preview').hidden = mode !== 'preview';
  ctx.side.querySelectorAll('[data-md-mode]').forEach((b) => b.classList.toggle('is-on', b.dataset.mdMode === mode));
  if (mode === 'preview') renderPreview(ctx);
  else ctx.editor.el.focus();
}

async function appendToNotes(ctx, text) {
  if (ctx.sideTab !== 'notes') setSide(ctx, 'notes');
  setEditorMode(ctx, 'edit');
  const el = ctx.editor.el;
  el.setSelectionRange(el.value.length, el.value.length);
  insertText(el, `${el.value && !el.value.endsWith('\n') ? '\n\n' : ''}${text}\n`);
  el.scrollTop = el.scrollHeight;
}

function renderHighlights(ctx) {
  const it = ctx.item();
  if (!it.highlights.length) {
    ctx.side.innerHTML = String(
      emptyState({
        icon: '🖍',
        title: 'Nenhum destaque ainda',
        text: 'Selecione um trecho do artigo ou da transcrição e clique em "Destacar". Ele fica marcado no texto e listado aqui.',
      }),
    );
    return;
  }
  ctx.side.innerHTML = String(html`
    <div class="hl-list">
      ${[...it.highlights].reverse().map(
        (h) => html`<div class="hl" data-hl="${h.id}">
          <blockquote>${h.text}</blockquote>
          <div class="row small">
            <span class="faint">${h.source === 'transcript' ? '🎬 transcrição' : h.page ? `📖 p. ${h.page}` : '📖 texto'} · ${relativeTime(h.createdAt)}</span>
            <span class="spacer"></span>
            <button class="btn btn-sm btn-ghost" type="button" data-hl-act="go">Ir ao trecho</button>
            <button class="btn btn-sm btn-ghost" type="button" data-hl-act="note">→ Notas</button>
            <button class="btn btn-sm btn-ghost btn-danger" type="button" data-hl-act="rm">Remover</button>
          </div>
        </div>`,
      )}
    </div>`);
}

function reapplyHighlights(ctx) {
  const roots = [ctx.pane.querySelector('#reader-body'), ctx.pane.querySelector('#tr-body')].filter(Boolean);
  if (roots.length) applyHighlights(roots, ctx.item().highlights.map((h) => h.text));
}

function goToHighlight(ctx, highlight) {
  const it = ctx.item();
  const target = highlight.source === 'transcript' ? 'video' : isPdfItem(it) ? 'pdftext' : 'reader';
  const roots = () => [ctx.pane.querySelector('#reader-body'), ctx.pane.querySelector('#tr-body')].filter(Boolean);
  if (target === 'pdftext' && highlight.page) {
    const before = ctx.pdfStart;
    goToPdfPage(ctx, highlight.page);
    if (ctx.mode === 'pdftext' && before !== ctx.pdfStart) setMode(ctx, 'pdftext');
  }
  if (ctx.mode !== target && modesFor(it).some(([id]) => id === target)) setMode(ctx, target);
  let tries = 0;
  const attempt = () => {
    if (flashText(roots(), highlight.text) || ++tries > 20) return;
    setTimeout(attempt, 300);
  };
  attempt();
}

// ---------- detalhes ----------

function subSuggestions(categoryId) {
  const own = store.category(categoryId).subcategories.map((s) => s.name);
  const used = store.allItems().flatMap((i) => i.subcategories);
  return uniqueStrings([...own, ...used]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

// Os ícones da aba: os do Segoe Fluent Icons, como os da barra lateral.
const GLYPHS = {
  url: '\uE71B',
  file: '\uE723',
  source: '\uE721',
  type: '\uE8A5',
  time: '\uE823',
  category: '\uE8B7',
  subs: '\uE8EC',
  important: '\uE734',
  links: '\uEC26',
  projects: '\uF158',
  review: '\uE787',
  priority: '\uE7C1',
  info: '\uE946',
  copy: '\uE8C8',
  suggest: '\uE72C',
  remove: '\uE711',
  add: '\uE710',
  trash: '\uE74D',
};
const glyph = (code) => html`<span class="fi" aria-hidden="true">${code}</span>`;
const displayUrl = (url) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

/** Uma propriedade, como as de uma página do Notion: o rótulo com ícone e, ao lado, o valor. */
function detailProp(icon, label, value, { forId = '', top = false, nowrap = false } = {}) {
  const cls = `d-label${top ? ' is-top' : ''}`;
  return html`${forId ? html`<label class="${cls}" for="${forId}">${glyph(icon)}${label}</label>` : html`<span class="${cls}">${glyph(icon)}${label}</span>`}
    <div class="d-val${nowrap ? ' is-nowrap' : ''}">${value}</div>`;
}

/** Um cartão da aba: ícone, título, quantos itens tem e uma ação à direita do cabeçalho. */
const detailCard = (icon, title, body, { count = 0, extra = '' } = {}) => html`
  <section class="d-card">
    <header class="d-card-head">${glyph(icon)}<h3>${title}</h3>${count ? html`<span class="d-count">${String(count)}</span>` : ''}${extra}</header>
    ${body}
  </section>`;

const cardAction = (act, label, title) => html`<button class="btn btn-sm btn-ghost d-card-action" type="button" data-d="${act}" title="${title}">${glyph(GLYPHS.add)}${label}</button>`;

function renderDetails(ctx) {
  const it = ctx.item();
  const projects = store.allProjects();
  const inProjects = store.projectsOfItem(it.id);
  const available = projects.filter((p) => !p.itemIds.includes(it.id));
  const outgoing = it.links.map(store.getItem).filter(Boolean);
  const incoming = store.allItems().filter((o) => o.links.includes(it.id) && !it.links.includes(o.id));
  const category = store.category(it.category);
  const ai = it.aiPriority;
  const fileFacts = it.file ? [formatBytes(it.file.size), it.file.pages ? `${it.file.pages} páginas` : '', it.file.durationSec ? formatClock(it.file.durationSec) : ''].filter(Boolean) : [];

  const source = it.url
    ? detailProp(
        GLYPHS.url,
        'Endereço',
        html`<a class="d-url ellipsis" href="${it.url}" target="_blank" rel="noopener noreferrer" title="${it.url}">${displayUrl(it.url)}</a>
          <button class="icon-btn d-icon-btn" type="button" data-d="copy-url" title="Copiar o endereço" aria-label="Copiar o endereço">${glyph(GLYPHS.copy)}</button>`,
        { nowrap: true },
      )
    : it.file
      ? detailProp(GLYPHS.file, 'Arquivo', html`<span class="d-file">${it.file.name}${fileFacts.length ? html`<span class="faint"> · ${fileFacts.join(' · ')}</span>` : ''}<span class="d-note">Guardado só neste computador; vai junto no backup .zip.</span></span>`, { top: true })
      : detailProp(GLYPHS.source, 'Fonte', html`<span class="muted">Sem fonte ainda (tópico para pesquisar)</span>`);

  const links = outgoing.length || incoming.length
    ? html`<div class="d-links">
        ${outgoing.map((o) => html`<div class="d-link"><span class="d-link-icon" aria-hidden="true">${typeById(o.type).icon}</span><a class="grow ellipsis" href="#/item/${o.id}" title="${o.title}">${o.title}</a><button class="icon-btn d-icon-btn d-link-rm" type="button" data-unlink="${o.id}" title="Remover a ligação" aria-label="Remover a ligação com ${o.title}">${glyph(GLYPHS.remove)}</button></div>`)}
        ${incoming.map((o) => html`<div class="d-link"><span class="d-link-icon" aria-hidden="true">${typeById(o.type).icon}</span><a class="grow ellipsis" href="#/item/${o.id}" title="${o.title}">${o.title}</a><span class="d-tag" title="Este estudo liga para cá">liga para cá</span></div>`)}
      </div>`
    : html`<p class="d-text muted">Ligue estudos relacionados para vê-los conectados no grafo (ou use [[ ]] nas notas).</p>`;

  const projectList = html`
    ${inProjects.length ? '' : html`<p class="d-text muted">Ainda não faz parte de nenhum projeto.</p>`}
    ${inProjects.length || available.length
      ? html`<div class="chips d-chips">
          ${inProjects.map((p) => html`<a class="chip" href="#/projeto/${p.id}" title="${p.name}">${p.name}</a>`)}
          ${available.length ? html`<select id="d-project" class="d-select d-add" aria-label="Adicionar a um projeto"><option value="">＋ Adicionar a um projeto…</option>${available.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select>` : ''}
        </div>`
      : ''}`;

  const review = it.review?.nextAt
    ? html`<p class="d-text">Próxima revisão: <b>${formatDate(it.review.nextAt)}</b> (${relativeTime(it.review.nextAt)}) · etapa ${String(it.review.stage + 1)}</p>
        <div class="d-actions"><button class="btn btn-sm" type="button" data-d="reviewed">✓ Revisei agora</button><button class="btn btn-sm btn-ghost" type="button" data-d="cancel-review">Cancelar revisões</button></div>`
    : it.status === 'done'
      ? html`<p class="d-text muted">Sem revisões agendadas.</p><div class="d-actions"><button class="btn btn-sm" type="button" data-d="schedule-review">Agendar revisões</button></div>`
      : html`<p class="d-text muted">Ao marcar como estudado, a revisão é agendada automaticamente.</p>`;

  // A nota dada para outro objetivo fica apagada: ela não pesa na prioridade.
  const stale = !!ai && ai.source !== 'roadmap' && aiScore(it, store.settings()) == null;
  const priority = ai
    ? html`<div class="d-meter${stale ? ' is-stale' : ''}" aria-hidden="true"><span style="width:${String(ai.score * 10)}%"></span></div>
        ${ai.reason ? html`<p class="d-text">${ai.reason}</p>` : ''}
        ${ai.source === 'roadmap'
          ? html`<p class="d-note">Nota de importância do ${ai.goal}. Vale para qualquer objetivo até você usar o 🎯 Priorizar com IA.</p>`
          : html`<p class="d-note">Dada ${relativeTime(ai.at)} para o objetivo: "${ai.goal}"${stale ? ' (diferente do objetivo atual, não pesa na prioridade)' : ''}.</p>`}`
    : html`<p class="d-text muted">Sem nota ainda. ${store.settings().autoScore && store.settings().mainGoal.trim() ? 'Os conteúdos novos recebem a nota da IA sozinhos, logo depois de salvos; para os outros, ' : 'Para dar a nota, '}use 🎯 Priorizar com IA no painel ou na biblioteca.</p>`;

  const facts = [
    ['Salvo', `${formatDate(it.createdAt)} (${relativeTime(it.createdAt)})`],
    ['Última abertura', it.openedAt ? relativeTime(it.openedAt) : '—'],
    ['Estudado em', it.studiedAt ? formatDate(it.studiedAt) : '—'],
    ['Tempo de foco', formatMinutes(it.timeSpentSec / 60) || '—'],
    ['Conteúdo salvo', [it.hasArticle ? 'texto' : '', it.hasTranscript ? 'transcrição' : '', it.hasPdfText ? 'texto do PDF' : '', it.file ? 'arquivo' : ''].filter(Boolean).join(', ') || 'nenhum'],
    ['Fonte', [it.source.author, it.source.siteName, it.source.domain].filter(Boolean).join(' · ') || '—', 'is-wide'],
  ];

  ctx.side.innerHTML = String(html`
    <div class="details">
      <div class="d-grid">
        <div class="d-main">
          <textarea id="d-title" class="d-title" rows="1" maxlength="500" aria-label="Título" placeholder="Sem título">${it.title}</textarea>
          <div class="segmented d-status" id="d-status" role="group" aria-label="Status">${STATUSES.map((s) => html`<button type="button" data-status="${s.id}" class="${it.status === s.id ? 'is-on' : ''}" aria-pressed="${String(it.status === s.id)}">${s.icon} ${s.label}</button>`)}</div>
          <div class="d-props">
            ${source}
            ${detailProp(GLYPHS.type, 'Tipo', html`<select id="d-type" class="d-select">${TYPES.map((t) => html`<option value="${t.id}" ${t.id === it.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`)}</select>`, { forId: 'd-type' })}
            ${detailProp(GLYPHS.time, 'Tempo estimado', html`<span class="d-num"><input type="number" id="d-minutes" min="1" placeholder="—" value="${it.estimatedMinutes ? String(it.estimatedMinutes) : ''}" /><span class="faint">min</span></span>`, { forId: 'd-minutes' })}
            ${detailProp(
              GLYPHS.category,
              'Categoria',
              html`<select id="d-category" class="d-select d-cat" style="--cat:${category.color}">${store.state.meta.categories.map((c) => html`<option value="${c.id}" ${c.id === it.category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
                ${it.categorySource === 'auto' ? html`<span class="d-tag d-cat-tag" title="A Sinapse sugeriu esta categoria pelo conteúdo. Escolha outra para corrigir">sugerida</span>` : ''}
                <button class="icon-btn d-icon-btn" type="button" data-d="reclassify" title="Sugerir de novo a partir do conteúdo" aria-label="Sugerir a categoria de novo">${glyph(GLYPHS.suggest)}</button>`,
              { forId: 'd-category', nowrap: true },
            )}
            ${detailProp(GLYPHS.subs, 'Subcategorias', html`<div class="d-subs" id="d-subs"></div>`, { top: true })}
            ${detailProp(GLYPHS.important, 'Importante', html`<input type="checkbox" class="switch" id="d-important" role="switch" ${it.important ? 'checked' : ''} />`, { forId: 'd-important' })}
          </div>
        </div>
        <div class="d-cards">
          ${detailCard(GLYPHS.links, 'Conexões', links, { count: outgoing.length + incoming.length, extra: cardAction('link', 'Ligar', 'Ligar a outro estudo') })}
          ${detailCard(GLYPHS.projects, 'Projetos', projectList, { count: inProjects.length, extra: cardAction('new-project', 'Novo projeto', 'Criar um projeto com este estudo') })}
          ${detailCard(GLYPHS.review, 'Revisão', review)}
          ${detailCard(GLYPHS.priority, 'Prioridade da IA', priority, { extra: ai ? html`<span class="d-score"><b>${String(ai.score)}</b>/10</span>` : '' })}
          ${detailCard(GLYPHS.info, 'Informações', html`<dl class="d-info">${facts.map(([term, value, cls = '']) => html`<div class="${cls}"><dt>${term}</dt><dd>${value}</dd></div>`)}</dl>`)}
          <div class="d-danger"><button class="btn btn-sm btn-ghost btn-danger" type="button" data-d="delete">${glyph(GLYPHS.trash)}Excluir este estudo</button></div>
        </div>
      </div>
    </div>`);
  chipsEditor(ctx.side.querySelector('#d-subs'), {
    values: it.subcategories,
    suggestions: subSuggestions(it.category),
    onChange: (subs) => store.updateItem(ctx.id, { subcategories: subs }, 'details').then(() => renderHead(ctx)),
  });
  // O título é uma linha: Enter grava (o change do campo) em vez de quebrar a linha.
  ctx.side.querySelector('#d-title').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.target.blur();
  });
}

async function reclassify(ctx) {
  const it = ctx.item();
  const content = (await store.getContent(ctx.id)) || {};
  const text = content.article?.text || (content.transcript?.segments || []).map((s) => s.t).join(' ') || (content.pdfText?.pages || []).join('\n').slice(0, 15000);
  const result = classify(
    { title: it.title, url: it.url, description: [it.description, it.notes].join('\n'), channel: it.video ? it.source.author : '', content: text, siteName: it.source.siteName },
    store.state.meta.categories,
    store.state.meta.hints,
  );
  await store.updateItem(ctx.id, { category: result.category, subcategories: result.subcategories, categorySource: 'auto' }, 'details');
  const cat = store.category(result.category);
  toast(`Sugestão: ${cat.icon} ${cat.name}${result.subcategories.length ? ` › ${result.subcategories.join(', ')}` : ''}`, { type: 'ok' });
  renderHead(ctx);
  renderDetails(ctx);
}

async function onDetailsClick(ctx, event) {
  const action = event.target.closest('[data-d]')?.dataset.d;
  const statusButton = event.target.closest('#d-status [data-status]');
  const unlink = event.target.closest('[data-unlink]')?.dataset.unlink;
  const it = ctx.item();
  if (statusButton) {
    await store.setStatus(ctx.id, statusButton.dataset.status, 'details');
    renderHead(ctx);
    renderDetails(ctx);
  } else if (unlink) {
    await store.updateItem(ctx.id, { links: it.links.filter((l) => l !== unlink) }, 'details');
    renderDetails(ctx);
  } else if (action === 'copy-url') {
    await copyText(it.url);
    toast('Endereço copiado.');
  } else if (action === 'reclassify') {
    await reclassify(ctx);
  } else if (action === 'link') {
    const ids = await pickItems({ title: 'Ligar a outros estudos', exclude: new Set([it.id, ...it.links]), okLabel: 'Ligar' });
    if (ids?.length) {
      await store.updateItem(ctx.id, (cur) => ({ links: uniqueStrings([...cur.links, ...ids]) }), 'details');
      renderDetails(ctx);
      toast(`${ids.length} conexão(ões) criada(s). Veja no grafo.`, { type: 'ok' });
    }
  } else if (action === 'new-project') {
    await createProjectFromItems([ctx.id], `Projeto: ${it.title}`.slice(0, 120));
  } else if (action === 'reviewed') {
    await store.markReviewed(ctx.id);
    renderDetails(ctx);
  } else if (action === 'cancel-review') {
    await store.updateItem(ctx.id, { review: null }, 'details');
    renderDetails(ctx);
  } else if (action === 'schedule-review') {
    await store.updateItem(ctx.id, (cur) => ({ review: nextReview({ ...cur, review: null }, store.settings()) }), 'details');
    renderDetails(ctx);
  } else if (action === 'delete') {
    if (!(await confirmDialog('Excluir este item definitivamente? Notas, destaques e conteúdo salvo serão apagados.', { okLabel: 'Excluir', danger: true }))) return;
    ctx.deleted = true;
    await store.deleteItems([ctx.id]);
    toast('Item excluído.');
    location.hash = '#/biblioteca';
  }
}

async function onDetailsChange(ctx, event) {
  const el = event.target;
  if (el.id === 'd-title' && el.value.trim()) await store.updateItem(ctx.id, { title: el.value.trim(), provisionalTitle: false }, 'details');
  else if (el.id === 'd-type') {
    await store.updateItem(ctx.id, { type: el.value }, 'details');
    renderModeTabs(ctx);
  } else if (el.id === 'd-minutes') {
    const minutes = parseInt(el.value, 10);
    await store.updateItem(ctx.id, { estimatedMinutes: minutes > 0 ? minutes : null }, 'details');
  } else if (el.id === 'd-category') {
    await store.setCategory(ctx.id, el.value, 'details');
    toast('Categoria atualizada. Novos conteúdos desta fonte vão sugerir essa categoria.', { type: 'ok' });
    // A cor da pílula, a etiqueta "sugerida" e as sugestões de subcategoria seguem a categoria nova.
    renderDetails(ctx);
  } else if (el.id === 'd-important') {
    await store.updateItem(ctx.id, { important: el.checked }, 'details');
  } else if (el.id === 'd-project' && el.value) {
    const project = store.getProject(el.value);
    await store.updateProject(el.value, (p) => ({ itemIds: uniqueStrings([...p.itemIds, ctx.id]) }));
    toast(`Adicionado ao projeto "${project.name}".`, { type: 'ok' });
    renderDetails(ctx);
  } else {
    return;
  }
  renderHead(ctx);
}

// ---------- eventos ----------

async function onSideClick(ctx, event) {
  const t = event.target;
  const tab = t.closest('[data-side]')?.dataset.side;
  if (tab) {
    setSide(ctx, tab);
    return;
  }
  if (ctx.sideTab === 'materials' && (await handleMaterialClick(event, ctx.id))) return;
  const md = t.closest('[data-md]')?.dataset.md;
  if (md && ctx.editor) {
    const el = ctx.editor.el;
    if (el.hidden) setEditorMode(ctx, 'edit');
    if (md === 'bold') editAt(el, wrap('**'));
    else if (md === 'italic') editAt(el, wrap('_'));
    else if (md === 'code') editAt(el, el.value.slice(el.selectionStart, el.selectionEnd).includes('\n') ? wrap('```\n', '\n```', 'código') : wrap('`', '`', 'código'));
    else if (md === 'heading') prefixLines(el, '## ');
    else if (md === 'list') prefixLines(el, '- ');
    else if (md === 'task') prefixLines(el, '- [ ] ');
    else if (md === 'quote') prefixLines(el, '> ');
    else if (md === 'link') editAt(el, (selected, start) => ({ text: `[${selected || 'texto'}](https://)`, selectFrom: start + (selected || 'texto').length + 3, selectTo: start + (selected || 'texto').length + 11 }));
    else if (md === 'stamp') insertStamp(ctx);
    else if (md === 'wiki') {
      const ids = await pickItems({ title: 'Ligar a outro estudo', exclude: new Set([ctx.id]), okLabel: 'Inserir link' });
      if (ids?.length) {
        insertText(el, ids.map((id) => `[[${id}|${store.getItem(id).title.replace(/[[\]|]/g, '')}]]`).join(' '));
        await store.updateItem(ctx.id, (cur) => ({ links: uniqueStrings([...cur.links, ...ids]) }), ctx.editor.kind);
      }
    }
    return;
  }
  const mode = t.closest('[data-md-mode]')?.dataset.mdMode;
  if (mode) {
    setEditorMode(ctx, mode);
    return;
  }
  const seek = t.closest('.ts[data-seek]');
  if (seek) {
    seekMedia(ctx, Number(seek.dataset.seek));
    return;
  }
  const ed = t.closest('[data-ed]');
  if (ed?.dataset.ed === 'tldr') await startTldr(ctx, ed.dataset.provider);
  else if (ed?.dataset.ed === 'tldr-take') await takeTldrNow(ctx.id);
  else if (ed?.dataset.ed === 'tldr-cancel') cancelTldr(ctx.id);
  else if (ed?.dataset.ed === 'copy-prompt') await copyTldrPrompt(ctx.id);
  const hlButton = t.closest('[data-hl-act]');
  if (hlButton) {
    const id = hlButton.closest('[data-hl]').dataset.hl;
    const highlight = ctx.item().highlights.find((h) => h.id === id);
    if (!highlight) return;
    const act = hlButton.dataset.hlAct;
    if (act === 'go') goToHighlight(ctx, highlight);
    else if (act === 'note') await appendToNotes(ctx, `> ${highlight.text.replace(/\s*\n+\s*/g, ' ')}`);
    else if (act === 'rm') {
      await store.updateItem(ctx.id, (cur) => ({ highlights: cur.highlights.filter((h) => h.id !== id) }), 'highlight');
      renderHighlights(ctx);
    }
    return;
  }
  if (ctx.sideTab === 'details') await onDetailsClick(ctx, event);
}

async function onSideChange(ctx, event) {
  if (event.target.id === 'summary-tired') {
    await store.updateItem(ctx.id, { summaryTired: event.target.checked }, 'tired');
    toast(event.target.checked ? '⚡ O resumo aparece nos dias cansados.' : 'O resumo saiu dos dias cansados.');
  } else if (ctx.sideTab === 'materials') await handleMaterialChange(event, ctx.id);
  else if (ctx.sideTab === 'details') await onDetailsChange(ctx, event);
}

async function savePdfFromWeb(ctx) {
  const working = toast('Baixando o PDF…', { timeout: 0 });
  try {
    await savePdfFromUrl(ctx.id);
    toast('PDF guardado. O texto está sendo extraído para TL;DR, leitura e flashcards.', { type: 'ok' });
    setMode(ctx, 'pdf');
  } catch (e) {
    toast(`Não deu para guardar o PDF: ${e.message}`, { type: 'error', timeout: 9000 });
  } finally {
    working.remove();
  }
}

async function onPaneClick(ctx, event) {
  const t = event.target;
  if (zoomFigureOnClick(event, ctx.pane.querySelector('#reader-body'))) return;
  if (await onExtraPaneClick(ctx, event)) return;
  const modeSwitch = t.closest('[data-mode-switch]')?.dataset.modeSwitch;
  if (modeSwitch) {
    setMode(ctx, modeSwitch);
    return;
  }
  const seek = t.closest('.ts[data-seek]');
  if (seek) {
    seekMedia(ctx, Number(seek.dataset.seek));
    return;
  }
  const tldr = t.closest('[data-tldr]')?.dataset.tldr;
  if (tldr === 'copy') {
    await copyText(ctx.item().summary.trim());
    toast('Resposta da IA copiada.', { type: 'ok' });
    return;
  }
  if (tldr === 'edit') {
    prefs.summaryMode = 'edit';
    setSide(ctx, 'summary');
    ctx.side.querySelector('#editor')?.focus();
    return;
  }
  const seg = t.closest('.seg');
  if (seg && ctx.player && getSelection().isCollapsed) {
    const block = ctx.blocks[Number(seg.dataset.i)];
    if (block) ctx.player.seek(block.s);
    return;
  }
  const pl = t.closest('[data-pl]')?.dataset.pl;
  if (pl === 'back') ctx.player?.seek(Math.max(0, ctx.player.time - 10));
  else if (pl === 'fwd') ctx.player?.seek(ctx.player.time + 10);
  else if (pl === 'stamp') insertStamp(ctx);

  const tr = t.closest('[data-tr]')?.dataset.tr;
  if (tr === 'copy') {
    if (!ctx.transcript) return;
    await copyText(transcriptToText(ctx.transcript.segments, 60));
    toast('Transcrição copiada.');
  } else if (tr === 'paste') await pasteTranscript(ctx);
  else if (tr === 'reload') await loadTranscript(ctx, { force: true });
  else if (tr === 'capture') await captureTranscriptFromPage(ctx);

  const rd = t.closest('[data-rd]')?.dataset.rd;
  if (rd === 'smaller' || rd === 'bigger') {
    const current = prefs.fontSize || store.settings().readerFontSize;
    prefs.fontSize = Math.min(28, Math.max(13, current + (rd === 'bigger' ? 1 : -1)));
    const body = ctx.pane.querySelector('.reader-body');
    if (body) body.style.fontSize = `${prefs.fontSize}px`;
    store.updateSettings({ readerFontSize: prefs.fontSize });
  } else if (rd === 'reload') {
    const loading = isAiChatUrl(ctx.item().url) ? 'Lendo a conversa inteira na aba da IA…' : 'Baixando o texto do site…';
    ctx.pane.innerHTML = `<div class="reader"><div class="state"><span class="spinner"></span> ${loading}</div></div>`;
    try {
      const article = await loadArticleForItem(ctx.id);
      if (ctx.mode === 'reader') drawArticle(ctx, article);
    } catch (e) {
      if (ctx.mode === 'reader') showReaderError(ctx, e.message);
    }
  } else if (rd === 'paste') await pasteArticle(ctx);
  else if (rd === 'done') await changeStatusWithFeedback(ctx.id, 'done');
  else if (rd === 'tldr') await startTldr(ctx);
  else if (rd === 'notes') setSide(ctx, 'notes');

  const web = t.closest('[data-web]')?.dataset.web;
  if (web === 'reload') {
    const frame = ctx.pane.querySelector('#web-frame');
    if (frame) frame.src = ctx.item().url;
  } else if (web === 'open') await openOriginal(ctx.id);
  else if (web === 'save-pdf') await savePdfFromWeb(ctx);

  const course = t.closest('[data-course]')?.dataset.course;
  if (course === 'continue') {
    await openOriginal(ctx.id);
  } else if (course === 'paste') {
    const text = await promptDialog({ title: 'Colar lista de aulas', label: 'Uma aula ou módulo por linha (numeração e marcadores são removidos).', multiline: true, okLabel: 'Adicionar aulas' });
    const titles = String(text || '')
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)-]|\[[ xX]\])\s*/, '').trim())
      .filter(Boolean);
    if (titles.length) await updateLessons(ctx, (lessons) => [...lessons, ...titles.map((title) => ({ id: uid('lsn'), title, done: false }))]);
  }
  const lessonRm = t.closest('[data-lesson-rm]')?.dataset.lessonRm;
  if (lessonRm) await updateLessons(ctx, (lessons) => lessons.filter((l) => l.id !== lessonRm));
}

async function onPaneChange(ctx, event) {
  const el = event.target;
  if (await onExtraPaneChange(ctx, event)) return;
  if (el.matches('[data-pl="rate"]')) ctx.player?.setRate(Number(el.value));
  else if (el.id === 'tr-follow') prefs.follow = el.checked;
  else if (el.id === 'tr-track') await loadTranscript(ctx, { force: true, trackKey: el.value });
  else if (el.matches('[data-lesson]')) await updateLessons(ctx, (lessons) => lessons.map((l) => (l.id === el.dataset.lesson ? { ...l, done: el.checked } : l)));
  else if (el.matches('[data-course="manual"]')) {
    await store.updateItem(ctx.id, (cur) => ({ progress: { ...cur.progress, percent: Number(el.value) }, ...(cur.status === 'todo' && Number(el.value) > 0 ? { status: 'doing' } : {}) }), 'course');
  }
}

function selectionPage() {
  const node = getSelection()?.anchorNode;
  const el = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('[data-page]');
  return el ? Number(el.dataset.page) || 0 : 0;
}

async function onSelectionAction(ctx, action, text, zone) {
  const page = ctx.mode === 'pdftext' ? selectionPage() : 0;
  if (action === 'highlight') {
    await store.updateItem(ctx.id, (cur) => ({ highlights: [...cur.highlights, { id: uid('hl'), text, source: zone, ...(page ? { page } : {}), createdAt: Date.now() }] }), 'highlight');
    toast('🖍 Destaque salvo.', { type: 'ok' });
  } else if (action === 'note') {
    let stamp = page ? ` (p. ${page})` : '';
    if (zone === 'transcript') {
      const node = getSelection()?.anchorNode;
      const seg = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('.seg');
      if (seg) stamp = ` [${seg.dataset.ts}]`;
    }
    await appendToNotes(ctx, `> ${text.replace(/\s*\n+\s*/g, ' ')}${stamp}`);
  } else if (action === 'ai') {
    await runTldr(ctx.id, store.settings().aiProvider, { selection: text });
  } else if (action === 'copy') {
    await copyText(text);
    toast('Copiado.');
  }
}

function onStoreChange(ctx, change) {
  if (ctx.deleted) return;
  const it = ctx.item();
  if (!it) {
    if (change.items.includes(ctx.id)) {
      toast('Este item foi excluído.');
      location.hash = '#/biblioteca';
    }
    return;
  }
  if (change.items.includes(ctx.id) || change.meta) {
    renderHead(ctx);
    renderSideTabs(ctx);
    renderModeTabs(ctx);
    if (ctx.mode === 'tldr') refreshTldrPage(ctx);
    // O ⚡ do topo também muda o item; a aba Materiais não é redesenhada (origem silenciosa), então só acompanha a caixa.
    const tiredBox = ctx.side.querySelector('[data-mat-item-act="tired"]');
    if (tiredBox) tiredBox.checked = it.tired;
    if (change.origin === 'highlight') {
      reapplyHighlights(ctx);
      if (ctx.sideTab === 'highlights') renderHighlights(ctx);
    }
    const editing = ctx.side.contains(document.activeElement) && /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName);
    // O TL;DR que a IA mandou entra no Resumo IA mesmo com o cursor nele: senão, digitar ali gravaria o texto antigo.
    const arrived = change.origin === 'summary-ai' && ctx.sideTab === 'summary';
    if (arrived) ctx.editor?.save.cancel?.();
    if (!QUIET_ORIGINS.has(change.origin) && change.origin !== 'highlight' && (!editing || arrived)) renderSide(ctx);
  }
  const textArrived = change.contents.includes(ctx.id) || (change.items.includes(ctx.id) && change.origin === 'pdftext');
  if (textArrived) {
    if (ctx.mode === 'video' && it.video?.id && !ctx.blocks.length) loadTranscript(ctx);
    if (ctx.mode === 'reader' && !ctx.pane.querySelector('#reader-body')) renderReader(ctx);
    if (ctx.mode === 'pdftext' && !ctx.pane.querySelector('#reader-body')) renderExtraMode(ctx, 'pdftext');
  }
}

// ---------- montagem ----------

export function render(view, route) {
  const id = route.id;
  if (!store.getItem(id)) {
    view.innerHTML = String(
      emptyState({
        icon: '🔎',
        title: 'Item não encontrado',
        text: 'Ele pode ter sido excluído, ou o link veio de outra máquina antes da importação.',
        actions: html`<a class="btn" href="#/biblioteca">Voltar para a biblioteca</a>`,
      }),
    );
    return () => {};
  }
  const ctx = {
    id,
    view,
    item: () => store.getItem(id),
    mode: null,
    player: null,
    transcript: null,
    blocks: [],
    currentBlock: -1,
    lastUserScroll: 0,
    nearEndPrompted: false,
    pendingSeek: null,
    sideTab: 'notes',
    editor: null,
    // O HTML da aba TL;DR na tela: só redesenha quando o Resumo IA muda.
    tldrShown: null,
    // Muda a cada troca de modo e ao sair: carregamentos assíncronos de um modo antigo se descartam.
    modeToken: 0,
    pdfStart: 0,
    objectUrl: null,
    unwatchPdf: null,
    fontSize: () => prefs.fontSize || store.settings().readerFontSize,
    reapplyHighlights: () => reapplyHighlights(ctx),
    rerender: () => setMode(ctx, modesFor(ctx.item()).some(([m]) => m === ctx.mode) ? ctx.mode : defaultMode(ctx.item())),
  };
  // Abrir não é editar: senão, só abrir o item na outra máquina faria a versão de lá vencer a mesclagem.
  store.updateItem(id, { openedAt: Date.now() }, 'open', { touch: false });
  if (ctx.item().provisionalTitle && !ctx.item().video && isHttpUrl(ctx.item().url)) loadLinkMetadata(id).catch(() => {});

  view.innerHTML = String(html`
    <div class="study">
      <header class="study-head" id="head"></header>
      <div class="study-body">
        <section class="study-main">
          <nav class="tabs" id="mode-tabs"></nav>
          <div class="study-pane" id="pane"></div>
        </section>
        <aside class="study-side">
          <nav class="tabs" id="side-tabs"></nav>
          <div class="side-pane" id="side"></div>
        </aside>
      </div>
    </div>`);
  ctx.pane = view.querySelector('#pane');
  ctx.side = view.querySelector('#side');

  renderHead(ctx);
  setMode(ctx, defaultMode(ctx.item()));
  setSide(ctx, route.params.get('tab') || prefs.side);

  const head = view.querySelector('#head');
  const modeTabs = view.querySelector('#mode-tabs');
  const sideTabs = view.querySelector('#side-tabs');
  head.addEventListener('click', (e) => onHeadClick(ctx, e));
  modeTabs.addEventListener('click', (e) => {
    const mode = e.target.closest('[data-mode]')?.dataset.mode;
    if (mode && mode !== ctx.mode) setMode(ctx, mode);
  });
  sideTabs.addEventListener('click', (e) => onSideClick(ctx, e));
  ctx.side.addEventListener('click', (e) => onSideClick(ctx, e));
  ctx.side.addEventListener('change', (e) => onSideChange(ctx, e));
  ctx.pane.addEventListener('click', (e) => onPaneClick(ctx, e));
  ctx.pane.addEventListener('change', (e) => onPaneChange(ctx, e));
  ctx.pane.addEventListener('input', (e) => {
    if (e.target.id === 'tr-search') filterTranscript(ctx, e.target.value);
    if (e.target.matches('[data-course="manual"]')) {
      const label = ctx.pane.querySelector('#manual-pct');
      if (label) label.textContent = `${e.target.value}%`;
    }
  });
  ctx.pane.addEventListener('submit', async (e) => {
    if (await onTopicSubmit(ctx, e)) return;
    if (!e.target.matches('[data-course="add-form"]')) return;
    e.preventDefault();
    const input = ctx.pane.querySelector('#lesson-new');
    const title = input.value.trim();
    if (title) await updateLessons(ctx, (lessons) => [...lessons, { id: uid('lsn'), title, done: false }]);
    ctx.pane.querySelector('#lesson-new')?.focus();
  });
  const markUserScroll = (e) => {
    if (e.target.closest?.('#tr-body')) ctx.lastUserScroll = Date.now();
  };
  ctx.pane.addEventListener('wheel', markUserScroll, { passive: true });
  ctx.pane.addEventListener('touchmove', markUserScroll, { passive: true });
  ctx.pane.addEventListener('scroll', throttle(() => saveReadProgress(ctx), 1500));

  setSelectionHandler({
    zoneFor: (node) => {
      const el = node?.nodeType === 1 ? node : node?.parentElement;
      if (el?.closest('#reader-body')) return 'article';
      if (el?.closest('#tr-body')) return 'transcript';
      return null;
    },
    onAction: (action, text, zone) => onSelectionAction(ctx, action, text, zone),
  });

  const unsubscribe = store.subscribe((change) => onStoreChange(ctx, change));
  const unfocus = onFocusChange(() => renderHead(ctx));
  const offTldr = onTldrChange(() => refreshTldrJob(ctx));
  // As aulas do workspace vêm do cache da sincronização: quando ele chega ou muda (ou uma criação anda), o botão 🧭 muda.
  const offJobs = onJobsChange(() => renderHead(ctx));
  const onLessons = () => loadCatalog({ force: true }).then(() => renderHead(ctx));
  window.addEventListener('estudoteca:aulas', onLessons);
  loadCatalog().then(() => renderHead(ctx));
  // O navegador ao lado sabe qual estudo está aberto: sugere pesquisas sobre ele e salva páginas ligadas a ele.
  const offDockContext = setDockContext(() => ({ title: ctx.item()?.title || '', itemId: id }));

  return () => {
    ctx.editor?.save.flush();
    savePlayerProgress(ctx, true);
    if (ctx.mode === 'reader') saveReadProgress(ctx);
    leaveExtraMode(ctx);
    ctx.player?.destroy();
    ctx.player = null;
    ctx.modeToken++;
    ctx.mode = null;
    clearHighlights();
    setSelectionHandler(null);
    unsubscribe();
    unfocus();
    offTldr();
    offJobs();
    window.removeEventListener('estudoteca:aulas', onLessons);
    offDockContext();
  };
}
