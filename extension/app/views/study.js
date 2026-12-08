// Aba Estudar: leitura sem distrações, boa para documentos .md. Só o texto, com o sumário dos títulos, o progresso e a
// posição salvos, largura e fonte ajustáveis, notas ao lado quando quiser, destaques e atalhos de teclado. Em tela
// larga, o texto fica como um livro aberto: duas páginas (colunas) lado a lado, que viram para o lado com uma animação
// suave; o sumário fica à esquerda e as notas ou o navegador (para pesquisar e usar IAs) à direita. A barra do topo tem
// só o essencial: o tamanho da letra, a largura e livro ou rolagem ficam no menu Aa. PDFs abrem nas páginas de verdade
// (com as figuras), uma página do arquivo por página do livro, e o sumário vem dos marcadores do PDF; o menu Aa troca
// para só o texto extraído.
import { html, raw, copyText } from '../../lib/dom.js';
import * as store from '../store.js';
import { emptyState } from '../components.js';
import { sanitizeHtml } from '../../lib/sanitize.js';
import { markdownArticle, MARKDOWN_SITE } from '../../lib/capture.js';
import { buildSelectionPrompt } from '../../lib/prompt.js';
import { debounce, escapeHtml, formatClock, formatMinutes, normalizeText, slugify, uid, wordCount } from '../../lib/util.js';
import { typeById } from '../../lib/taxonomy.js';
import { applyHighlights, clearHighlights, setSelectionHandler } from '../highlight.js';
import { currentFocus, onFocusChange, startFocus, stopFocus, togglePause } from '../focus.js';
import { addFiles, changeStatusWithFeedback, fileBlob, isImageFile, isMarkdownFile, isPdfItem, markdownImages } from '../actions.js';
import { toast } from '../ui.js';
import { isReadable } from '../palette.js';
import { setImmersive } from '../shell.js';
import { openStudyBar } from '../study-bar.js';
import { dock, onDockToggle, setDockContext } from '../web-dock.js';
import { windowControlsHtml } from '../window-frame.js';
import { renderDiagrams } from '../diagrams.js';
import { closeFigureZoom, zoomFigureOnClick } from '../figure-zoom.js';
import { isListenable, readAloud } from '../read-aloud.js';
import { perfProfile } from '../../lib/performance.js';
import { ambientState, onAmbientChange, toggleAmbientMenu } from '../ambient.js';
import { lessonResults, mountCourseHome } from './course.js';

const PREFS_KEY = 'estudoteca:study';
const WIDTHS = ['narrow', 'medium', 'wide', 'full'];
const WIDTH_LABELS = { narrow: 'estreita', medium: 'média', wide: 'larga', full: 'toda' };
// Largura de cada página (coluna) do livro, em letras (ch): a mesma medida de leitura em qualquer fonte.
const COLUMN_MEASURE = { narrow: '50ch', medium: '60ch', wide: '70ch', full: '84ch' };
// auto: livro (duas páginas lado a lado) quando as duas cabem; senão, rolagem. columns: sempre livro; scroll: rolagem.
const LAYOUTS = ['auto', 'columns', 'scroll'];
// Virada de página: a duração da animação, e a pausa da roda do mouse que separa um gesto do seguinte.
const TURN_MS = 460;
const WHEEL_GESTURE_MS = 200;
const WORDS_PER_MINUTE = 200;
// Para estimar o tempo de um PDF em páginas antes de o texto dele ser extraído.
const WORDS_PER_PDF_PAGE = 250;
const FILE_ID = 'arquivo';
const KEYS = { t: 'toc', n: 'notes', w: 'width', c: 'layout', p: 'pdf', b: 'web', '-': 'smaller', '=': 'bigger', '+': 'bigger', f: 'focus', r: 'spotlight', '[': 'prev', ']': 'next', j: 'down', k: 'up' };
const TURN_KEYS = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
const svgIcon = (body) => raw(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`);
const ICONS = {
  back: svgIcon('<path d="M19 12H5m6-6-6 6 6 6" />'),
  toc: svgIcon('<path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />'),
  notes: svgIcon('<path d="M12.5 20h7M16.2 4.3a2 2 0 0 1 2.9 2.9L7.5 18.8l-3.8.9.9-3.8z" />'),
  web: svgIcon('<circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z" />'),
  timer: svgIcon('<circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.5l2.3 1.4M9.5 3h5" />'),
  check: svgIcon('<path d="m5 12.5 4.5 4.5L19 7.5" />'),
  sound: svgIcon('<path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" />'),
  listen: svgIcon('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />'),
  more: svgIcon('<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="2.6" />'),
};
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// Um .md aberto do computador só para ler: fica só nesta aba, até salvar na biblioteca ou fechar.
let openedFile = null;

function prefs() {
  const defaults = { width: 'medium', toc: true, notes: false, layout: 'auto', pdf: 'pages' };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
  } catch {
    return defaults;
  }
}
const savePrefs = (patch) => localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs(), ...patch }));
const recent = (item) => item.openedAt || item.updatedAt || 0;

// ---------- texto ----------

const paragraphs = (text) =>
  escapeHtml(String(text || ''))
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${part.replace(/\n/g, '<br>')}</p>`)
    .join('');

function transcriptHtml(segments) {
  const blocks = [];
  for (const segment of segments) {
    const last = blocks[blocks.length - 1];
    if (last && segment.s - last.s < 45 && last.t.length < 600) last.t += ` ${segment.t}`;
    else blocks.push({ s: segment.s, t: segment.t });
  }
  return blocks.map((block) => `<p><span class="st-ts">${formatClock(block.s)}</span> ${escapeHtml(block.t)}</p>`).join('');
}

/**
 * O que ler: o artigo (ou o .md importado), o PDF (as páginas de verdade, com as figuras, ou só o texto delas) ou a
 * transcrição do vídeo. PDF em páginas: { view: 'pages', pdfPages } (openPdfPages), que o leitor monta ou fecha.
 */
async function loadDocument(id) {
  if (id === FILE_ID) {
    const { article } = openedFile;
    return { kind: 'article', title: article.title, html: article.html, words: article.wordCount };
  }
  const item = store.getItem(id);
  const content = await store.getContent(id);
  const article = content?.article;
  if (article?.html || article?.text) {
    return { kind: 'article', title: article.title || item.title, html: article.html ? sanitizeHtml(article.html, item.url) : paragraphs(article.text), words: article.wordCount || wordCount(article.text) };
  }
  const pages = content?.pdfText?.pages;
  const blob = isPdfItem(item) ? await fileBlob(item.file.id).catch(() => null) : null;
  const words = content?.pdfText?.words || (pages?.length ? wordCount(pages.join(' ')) : 0);
  const pdf = { kind: 'pdf', title: item.title, hasFile: !!blob, hasText: !!pages?.length };
  // Em páginas, a não ser que a pessoa tenha escolhido só o texto (e ele já exista); sem o arquivo, só o texto.
  if (blob && (prefs().pdf !== 'text' || !pdf.hasText)) {
    try {
      const { openPdfPages } = await import('../pdf-pages.js');
      const pdfPages = await openPdfPages(blob);
      return { ...pdf, view: 'pages', html: pdfPages.html, pages: pdfPages.count, words: words || pdfPages.count * WORDS_PER_PDF_PAGE, pdfPages };
    } catch (error) {
      console.warn('Sinapse: PDF em páginas', error);
      if (!pdf.hasText) throw new Error(`não deu para abrir o PDF (${error.message})`);
      pdf.hasFile = false;
    }
  }
  if (pdf.hasText) {
    const body = pages.map((text, index) => `<section class="st-page" data-page="${index + 1}"><div class="st-page-label">página ${index + 1}</div>${paragraphs(text)}</section>`).join('');
    return { ...pdf, view: 'text', html: body, pages: pages.length, words };
  }
  const segments = content?.transcript?.segments;
  if (segments?.length) return { kind: 'transcript', title: item.title, html: transcriptHtml(segments), words: wordCount(segments.map((s) => s.t).join(' ')) };
  return null;
}

// ---------- início ----------

function row(item) {
  const percent = Math.round(item.progress.percent);
  const meta = [store.category(item.category).name, item.estimatedMinutes ? formatMinutes(item.estimatedMinutes) : '', percent ? `${percent}% lido` : ''].filter(Boolean).join(' · ');
  return html`<a class="st-row" href="#/estudar/${item.id}">
    <span class="st-row-icon">${typeById(item.type).icon}</span>
    <span class="st-row-text"><span class="st-row-title">${item.title}</span><span class="st-row-meta">${meta}</span></span>
    <span class="st-row-go">Ler</span>
  </a>`;
}

function homeBody(query) {
  const readable = store.allItems().filter((item) => item.status !== 'discarded' && isReadable(item));
  const byRecent = (a, b) => recent(b) - recent(a);
  const q = normalizeText(query.trim());
  if (q) {
    const lessons = lessonResults(query);
    const found = readable.filter((item) => normalizeText(`${item.title} ${item.subcategories.join(' ')} ${store.category(item.category).name}`).includes(q)).sort(byRecent);
    if (!lessons.length && !found.length) return html`<p class="muted">Nenhuma aula nem estudo com texto para ler combina com a busca.</p>`;
    return html`<div class="st-list">${lessons}${found.slice(0, 60).map(row)}</div>`;
  }
  if (!readable.length) {
    return emptyState({ icon: '📖', title: 'Nada para ler ainda', text: 'Importe documentos .md (＋ Adicionar → Arquivos), salve artigos ou PDFs, ou abra um .md do computador aqui em cima.' });
  }
  const doing = readable.filter((item) => item.status === 'doing').sort(byRecent);
  const markdown = readable.filter((item) => item.source.siteName === MARKDOWN_SITE).sort(byRecent);
  const next = readable.filter((item) => item.status === 'todo').sort((a, b) => b.important - a.important || byRecent(a, b));
  const first = doing[0] || next[0] || markdown[0];
  const groups = [
    ['Em andamento', doing],
    ['Documentos .md', markdown],
    ['Para ler', next],
  ]
    .map(([title, list]) => [title, list.filter((item) => item !== first).slice(0, 8)])
    .filter(([, list]) => list.length);
  const percent = Math.round(first.progress.percent);
  return html`
    <a class="st-continue" href="#/estudar/${first.id}">
      <span class="st-continue-kicker">${first.status === 'doing' ? `Continuar de onde parou${percent ? ` · ${percent}% lido` : ''}` : 'Começar a ler'}</span>
      <span class="st-continue-title">${first.title}</span>
      <span class="st-continue-meta">${[store.category(first.category).name, first.estimatedMinutes ? formatMinutes(first.estimatedMinutes) : ''].filter(Boolean).join(' · ')}</span>
    </a>
    <div class="st-groups">${groups.map(([title, list]) => html`<section><h2>${title}</h2><div class="st-list">${list.map(row)}</div></section>`)}</div>`;
}

function renderHome(view, route) {
  setImmersive(false);
  const tab = route?.params?.get('ver') === 'textos' ? 'textos' : 'aulas';
  view.innerHTML = String(html`
    <div class="page st-home">
      <header class="page-head">
        <div class="grow">
          <h1>📖 Estudar</h1>
          <p class="muted">Aulas interativas em trilhas por área, criadas a partir dos seus estudos, e leitura sem distrações dos seus textos e documentos .md.</p>
        </div>
        <div class="row">
          <label class="btn" title="Abre um .md do computador só para ler (escolha junto as imagens dele para as figuras aparecerem); dá para salvar na biblioteca depois">📄 Abrir arquivo .md…<input type="file" id="st-file" accept=".md,.markdown,.mdown,.mkd,text/markdown,image/*" multiple hidden /></label>
        </div>
      </header>
      <div class="st-tabs-row">
        <nav class="st-tabs" role="tablist" aria-label="O que estudar">
          <a role="tab" href="#/estudar" class="${tab === 'aulas' ? 'is-on' : ''}" aria-selected="${tab === 'aulas'}">🧭 Aulas</a>
          <a role="tab" href="#/estudar?ver=textos" class="${tab === 'textos' ? 'is-on' : ''}" aria-selected="${tab === 'textos'}">📄 Seus textos</a>
        </nav>
        <input type="search" class="st-search" id="st-q" placeholder="Buscar uma aula ou um texto…" aria-label="Buscar uma aula ou um texto" data-slash-search />
      </div>
      <div id="st-tab"></div>
      <div id="st-home-body"></div>
    </div>`);
  const input = view.querySelector('#st-q');
  const body = view.querySelector('#st-home-body');
  const tabEl = view.querySelector('#st-tab');
  // Aulas: as trilhas (views/course.js). Textos: o que dá para ler, como antes.
  const unmountCourse = tab === 'aulas' ? mountCourseHome(tabEl) : () => {};
  const draw = () => {
    const query = input.value.trim();
    tabEl.hidden = !!query;
    body.innerHTML = query || tab === 'textos' ? String(homeBody(input.value)) : '';
  };
  const search = debounce(draw, 120);
  draw();
  input.addEventListener('input', search);
  view.querySelector('#st-file').addEventListener('change', async (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = '';
    const file = chosen.find(isMarkdownFile);
    if (!file) {
      if (chosen.length) toast('Escolha um arquivo .md (as imagens vão junto com ele).', { type: 'error' });
      return;
    }
    const source = await file.text();
    const images = chosen.filter(isImageFile);
    openedFile = { file, images, article: markdownArticle(file.name, source, { images: (await markdownImages(file, source, images)).images }) };
    location.hash = `#/estudar/${FILE_ID}`;
  });
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length) draw();
  });
  return () => {
    search.cancel();
    unsubscribe();
    unmountCourse();
  };
}

// ---------- leitura ----------

function renderReader(view, id) {
  const fromFile = id === FILE_ID;
  if (fromFile ? !openedFile : !store.getItem(id)) {
    view.innerHTML = String(emptyState({ icon: '🔎', title: fromFile ? 'O arquivo não está mais aberto' : 'Estudo não encontrado', actions: html`<a class="btn" href="#/estudar">Ver o que ler</a>` }));
    return () => {};
  }
  const item = () => (fromFile ? null : store.getItem(id));
  const saved = prefs();
  const state = {
    doc: null,
    width: WIDTHS.includes(saved.width) ? saved.width : 'medium',
    toc: saved.toc !== false,
    notes: !fromFile && !!saved.notes,
    layout: LAYOUTS.includes(saved.layout) ? saved.layout : 'auto',
    // Foco no parágrafo: o resto do texto fica apagado; units são os blocos (parágrafos, itens, código) e current o lido.
    spotlight: !!saved.spotlight,
    units: [],
    current: -1,
    spotHold: 0,
    columns: false,
    // O ponto da leitura (0 a 1): muda quando a pessoa rola ou vira a página, não quando o leiaute se refaz.
    ratio: 0,
    restoring: false,
    // Medidas do texto paginado quando as páginas foram montadas; se mudam sem ninguém mexer, o texto se refez.
    geometry: '',
    headings: [],
    active: -1,
    target: -1,
    lastTop: 0,
    // Livro: a página mostrada (ou a de destino, durante uma virada), páginas lado a lado (2, ou 1 em área estreita).
    page: 0,
    pageCols: 2,
    animating: false,
    wheel: 0,
    lastWheel: 0,
    wheelSpent: false,
    // PDF em páginas: o controle das páginas desenhadas, as molduras (em ordem) e as páginas na vista ([primeira, última]).
    pdfView: null,
    pdfCells: [],
    pdfRange: null,
    alive: true,
  };
  setImmersive(true);
  if (!fromFile) store.updateItem(id, { openedAt: Date.now() }, 'open', { touch: false });

  view.innerHTML = String(html`
    <div class="st" id="st">
      <div class="st-read" id="st-read">
        <div class="st-progress"><span id="st-progress"></span></div>
        <header class="st-bar" id="st-bar"></header>
        <div class="st-scroll" id="st-scroll" tabindex="-1">
          <div class="st-grid">
            <nav class="st-toc" id="st-toc" aria-label="Sumário"></nav>
            <article class="st-doc" id="st-doc"><div class="state"><span class="spinner"></span> Carregando o texto…</div></article>
            <aside class="st-notes" id="st-notes" aria-label="Notas"></aside>
          </div>
        </div>
        <button class="st-turn is-prev" type="button" data-st="pageprev" title="Página anterior (←)" aria-label="Página anterior">‹</button>
        <button class="st-turn is-next" type="button" data-st="pagenext" title="Próxima página (→ ou espaço)" aria-label="Próxima página">›</button>
        <div class="st-pageno" id="st-pageno"></div>
      </div>
    </div>`);
  const root = view.querySelector('#st');
  const readEl = view.querySelector('#st-read');
  const bar = view.querySelector('#st-bar');
  const scroller = view.querySelector('#st-scroll');
  const tocEl = view.querySelector('#st-toc');
  const docEl = view.querySelector('#st-doc');
  const notesEl = view.querySelector('#st-notes');
  const body = () => docEl.querySelector('#st-body');
  // O navegador é a doca da tela principal (à direita, fora do leitor): abrir ou fechar muda a largura da leitura.
  const web = dock();
  const offContext = setDockContext(() => ({ title: state.doc?.title || item()?.title || openedFile?.article.title || '', itemId: fromFile ? '' : id }));
  const offDock = onDockToggle(() => {
    if (!state.alive) return;
    relayoutSoon();
    drawBar();
  });

  // ---------- livro: páginas lado a lado ----------
  // Como livro, o artigo (st-doc) tem duas colunas (as páginas) do tamanho da tela e rola para o lado: cada virada anda
  // a largura visível dele mais o espaço entre colunas, com uma animação própria (a "smooth" do navegador é curta e seca).

  const gapPx = () => parseFloat(getComputedStyle(docEl).columnGap) || 48;
  const columnPx = () => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--st-col)';
    docEl.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width || 600;
  };
  const pitch = () => docEl.clientWidth + gapPx();
  const pageCount = () => Math.max(1, Math.round((docEl.scrollWidth + gapPx()) / pitch()));
  const pageIndex = () => Math.min(pageCount() - 1, Math.round(docEl.scrollLeft / pitch()));
  const scrollable = () => (state.columns ? docEl.scrollWidth - docEl.clientWidth > 1 : scroller.scrollHeight - scroller.clientHeight > 1);
  const geometry = () => (state.columns ? `${docEl.clientWidth}x${docEl.clientHeight}x${docEl.scrollWidth}` : '');

  /** Quanto já foi lido (0 a 1), na rolagem ou nas páginas. */
  const readRatio = () => {
    const max = state.columns ? docEl.scrollWidth - docEl.clientWidth : scroller.scrollHeight - scroller.clientHeight;
    const position = state.columns ? docEl.scrollLeft : scroller.scrollTop;
    return max > 1 ? Math.min(1, Math.max(0, position / max)) : 0;
  };

  // A virada sai devagar, acelera e pousa devagar; quem pede menos movimento no Windows vira sem animação. Saltos longos
  // (sumário, Home e End) vão direto: deslizar por dezenas de páginas só borra a tela.
  let tween = 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const glideTo = (left) => {
    cancelAnimationFrame(tween);
    const from = docEl.scrollLeft;
    const distance = left - from;
    if (Math.abs(distance) < 1 || Math.abs(distance) > 2 * pitch() + 1 || reducedMotion.matches || !perfProfile().motion) {
      state.animating = false;
      docEl.scrollLeft = left;
      return;
    }
    state.animating = true;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / TURN_MS);
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      docEl.scrollLeft = from + distance * eased;
      if (t < 1) tween = requestAnimationFrame(step);
      else {
        state.animating = false;
        onScrollEnd();
      }
    };
    tween = requestAnimationFrame(step);
  };

  const goPage = (index, smooth = true) => {
    state.page = Math.min(pageCount() - 1, Math.max(0, index));
    const max = docEl.scrollWidth - docEl.clientWidth;
    const left = Math.min(max, state.page * pitch());
    // O ponto da leitura passa a ser a página de destino: um leiaute refeito no meio da virada volta para ela.
    if (!state.restoring && max > 1) state.ratio = left / max;
    if (smooth) glideTo(left);
    else {
      cancelAnimationFrame(tween);
      state.animating = false;
      docEl.scrollLeft = left;
    }
    syncPdf();
  };
  // Virar a página à mão: o título escolhido no sumário deixa de valer. No meio de uma virada, conta a de destino.
  const turn = (delta) => {
    state.target = -1;
    goPage((state.animating ? state.page : pageIndex()) + delta);
  };

  const restoreRatio = (ratio) => {
    // A rolagem que isto causa não é leitura: o ponto do texto (state.ratio) só muda com a pessoa rolando.
    state.restoring = true;
    if (state.columns) {
      scroller.scrollTop = 0;
      goPage(Math.round(ratio * (pageCount() - 1)), false);
    } else scroller.scrollTop = ratio * (scroller.scrollHeight - scroller.clientHeight);
    requestAnimationFrame(() => requestAnimationFrame(() => (state.restoring = false)));
  };

  // A última página ganha colunas vazias até completar: a rolagem para numa página inteira, sem repetir colunas.
  const fillLastPage = () => {
    for (const filler of docEl.querySelectorAll('.st-fill')) filler.remove();
    if (!state.columns || !state.doc) return;
    const count = state.pageCols;
    const step = (docEl.clientWidth + gapPx()) / count;
    const used = Math.max(1, Math.round((docEl.scrollWidth + gapPx()) / step));
    const missing = (count - (used % count)) % count;
    docEl.insertAdjacentHTML('beforeend', '<div class="st-fill" aria-hidden="true"></div>'.repeat(missing));
  };

  // ---------- PDF em páginas ----------
  // Cada página do arquivo é uma coluna do livro, do tamanho que cabe na altura da área; na rolagem, da largura do texto
  // (Largura, no menu Aa). O CSS tira o tamanho de cada folha de --pdf-w e --pdf-h.

  const pdfPages = () => state.doc?.view === 'pages';
  const columnHeight = () => docEl.clientHeight - (parseFloat(getComputedStyle(docEl).paddingBottom) || 0);

  const sizePdfPages = () => {
    const el = body();
    if (!pdfPages() || !el) return;
    if (state.columns) {
      el.style.setProperty('--pdf-w', String((docEl.clientWidth - (state.pageCols - 1) * gapPx()) / state.pageCols));
      el.style.setProperty('--pdf-h', String(Math.floor(columnHeight()) - 1));
    } else {
      el.style.setProperty('--pdf-w', String(el.clientWidth));
      el.style.removeProperty('--pdf-h');
    }
  };

  // A área visível no eixo da leitura, em coordenadas da tela; no livro, durante uma virada, a página de destino.
  const readingArea = () => {
    if (state.columns) {
      const box = docEl.getBoundingClientRect();
      const left = state.animating ? Math.min(docEl.scrollWidth - docEl.clientWidth, state.page * pitch()) : docEl.scrollLeft;
      const from = box.left + left - docEl.scrollLeft;
      return [from + 1, from + docEl.clientWidth - 1];
    }
    const box = scroller.getBoundingClientRect();
    return [box.top + 1, box.bottom - 1];
  };

  /** Das páginas (elementos em ordem no texto), a primeira e a última que aparecem entre from e to. */
  const between = (cells, from, to) => {
    if (!cells.length) return null;
    const head = (box) => (state.columns ? box.left : box.top);
    const tail = (box) => (state.columns ? box.right : box.bottom);
    let lo = 0;
    let hi = cells.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tail(cells[mid].getBoundingClientRect()) <= from) lo = mid + 1;
      else hi = mid;
    }
    let last = lo;
    while (last + 1 < cells.length && head(cells[last + 1].getBoundingClientRect()) < to) last++;
    return [cells[lo], cells[last]];
  };
  const pageOf = (el) => Number(el?.closest('[data-page]')?.dataset.page) || 1;

  // As páginas do PDF que aparecem entre from e to; nenhuma no fim do livro, quando só o rodapé está aberto.
  const visibleCells = (from, to) => {
    const found = between(state.pdfCells, from, to);
    const box = found?.[0].getBoundingClientRect();
    return box && (state.columns ? box.right > from && box.left < to : box.bottom > from && box.top < to) ? found : null;
  };

  // Desenha as páginas que estão (ou vão estar, numa virada) na vista; as distantes liberam a memória. No rodapé do fim,
  // as últimas ficam prontas para a volta.
  const syncPdf = () => {
    if (!state.pdfView) return;
    const [from, to] = readingArea();
    state.pdfRange = visibleCells(from, to)?.map(pageOf) || null;
    const [first, last] = state.pdfRange || [state.doc.pages, state.doc.pages];
    state.pdfView.show(first, last);
  };

  /**
   * A página do PDF onde a leitura está. Nas páginas: a primeira do livro aberto ou, na rolagem, a do meio da tela. Só o
   * texto: a página que começa na vista (no livro) ou a que está no meio da tela (na rolagem).
   */
  const currentPdfPage = () => {
    const [from, to] = readingArea();
    const middle = (from + to) / 2;
    if (pdfPages()) {
      const cell = state.columns ? visibleCells(from, to)?.[0] : between(state.pdfCells, middle, middle)?.[0];
      return cell ? pageOf(cell) : state.doc.pages;
    }
    const labels = [...docEl.querySelectorAll('.st-page-label')];
    const next = between(labels, state.columns ? from : middle, to)?.[0];
    if (!next) return pageOf(labels.at(-1));
    const box = next.getBoundingClientRect();
    const starts = state.columns ? box.left < to : box.top <= middle;
    return starts ? pageOf(next) : Math.max(1, pageOf(next) - 1);
  };

  // Num PDF, o rodapé mostra os números das páginas do arquivo (nas páginas e no texto, no livro e na rolagem).
  const pdfPageLabel = () => {
    const [first, last] = pdfPages() && state.columns ? state.pdfRange || [] : Array(2).fill(currentPdfPage());
    if (!first) return 'Fim';
    return first === last ? `Página ${first} de ${state.doc.pages}` : `Páginas ${first}–${last} de ${state.doc.pages}`;
  };

  const goToPdfPage = (page) => {
    const el = docEl.querySelector(pdfPages() ? `#st-p${page}` : `.st-page[data-page="${page}"]`);
    if (!el) return;
    if (state.columns) goPage(headingPage({ el }), false);
    else el.scrollIntoView({ block: 'start' });
    state.ratio = readRatio();
  };

  const refreshHighlights = debounce(() => {
    if (state.alive && body()) applyHighlights([body()], highlightTexts());
  }, 150);

  const mountPdf = () => {
    const view = state.doc.pdfPages.mount(body(), { onText: refreshHighlights });
    state.pdfView = view;
    state.pdfCells = view.cells;
    // O sumário vem dos marcadores do PDF, que chegam depois das primeiras páginas.
    view.outline().then((entries) => {
      if (!state.alive || state.pdfView !== view || entries.length < 2) return;
      buildToc(entries);
      applyLayout();
      drawBar();
    });
  };

  const closePdf = () => {
    refreshHighlights.cancel();
    if (state.pdfView) state.pdfView.destroy();
    else state.doc?.pdfPages?.close();
    state.pdfView = null;
    state.pdfCells = [];
    state.pdfRange = null;
  };

  // Livro quando pedido, ou (no automático) quando duas páginas cabem lado a lado com uma largura boa de ler (podem
  // estreitar um pouco). Mede a área com o leiaute de livro aplicado e sem o limite de largura do texto.
  const decideColumns = () => {
    docEl.style.columnGap = '';
    root.classList.add('is-columns');
    // PDF em páginas: a medida da coluna é a largura da página que cabe na altura da área.
    if (pdfPages()) {
      const { width, height } = state.doc.pdfPages.size;
      root.style.setProperty('--st-col', `${Math.max(200, Math.floor((columnHeight() * width) / height))}px`);
    }
    docEl.style.maxWidth = 'none';
    const room = docEl.clientWidth;
    docEl.style.maxWidth = '';
    const two = room + 1 >= 2 * columnPx() * 0.8 + gapPx();
    state.pageCols = two ? 2 : 1;
    root.style.setProperty('--st-cols', String(state.pageCols));
    state.columns = state.layout === 'columns' || (state.layout === 'auto' && two);
    root.classList.toggle('is-columns', state.columns);
    if (!state.columns) return;
    // Largura e espaço entre colunas em pixels inteiros: com uma fração, cada virada erra um pouco e, num livro de
    // centenas de páginas, o erro soma até cortar a coluna da direita.
    docEl.style.columnGap = `${Math.round(gapPx())}px`;
    docEl.style.maxWidth = `${Math.floor(docEl.getBoundingClientRect().width)}px`;
  };

  /** Refaz o leiaute (largura, fonte, painéis, janela) mantendo o ponto da leitura. */
  const relayout = () => {
    if (!state.alive) return;
    decideColumns();
    if (!state.doc) return;
    sizePdfPages();
    fillLastPage();
    restoreRatio(state.ratio);
    syncPdf();
    state.geometry = geometry();
    const docBox = docEl.getBoundingClientRect();
    const readBox = readEl.getBoundingClientRect();
    root.style.setProperty('--doc-left', `${Math.round(docBox.left - readBox.left)}px`);
    root.style.setProperty('--doc-right', `${Math.round(readBox.right - docBox.right)}px`);
    updateProgress();
    spy();
  };
  const relayoutSoon = debounce(relayout, 120);
  // Uma fonte que chegou depois, um <details> aberto, uma imagem: o texto ocupa outro número de colunas sem a área mudar
  // de tamanho. As páginas se montam de novo, no mesmo ponto da leitura.
  const watchLayout = () => {
    if (state.alive && state.doc && state.columns && geometry() !== state.geometry) relayoutSoon();
  };

  const applyLayout = () => {
    root.dataset.width = state.width;
    root.classList.toggle('has-toc', state.toc && state.headings.length >= 2);
    root.classList.toggle('has-notes', state.notes);
    root.style.setProperty('--reader-size', `${store.settings().readerFontSize}px`);
    root.style.setProperty('--st-col', COLUMN_MEASURE[state.width]);
    relayout();
  };

  const updateFocusTime = () => {
    const session = currentFocus();
    const el = bar.querySelector('#st-focus-time');
    if (el && session) el.textContent = formatClock((session.paused ? session.remainingMs : Math.max(0, session.endsAt - Date.now())) / 1000);
  };

  // Menu Aa: tamanho da letra, largura das páginas e livro ou rolagem; num PDF, as páginas de verdade ou só o texto. As
  // opções mudam aqui mesmo, sem redesenhar a barra (o menu fica aberto enquanto a pessoa ajusta).
  const displayMenu = () => html`
    <details class="menu menu-right st-aa">
      <summary class="icon-btn st-aa-btn" title="Texto: tamanho da letra, largura e livro ou rolagem" aria-label="Texto e leitura">Aa</summary>
      <div class="menu-list st-display">
        ${state.doc?.kind === 'pdf' && state.doc.hasFile
          ? html`<div class="st-display-row">
              <span>PDF</span>
              <span class="segmented"><button type="button" data-st="pdf-pages" data-pdf-option="pages" title="As páginas como no arquivo, com as figuras (P)">Páginas</button><button type="button" data-st="pdf-text" data-pdf-option="text" title="Só o texto extraído, com a letra e a largura do leitor (P)">Texto</button></span>
            </div>`
          : ''}
        <div class="st-display-row" data-row="size">
          <span>Letra</span>
          <span class="segmented"><button type="button" data-st="smaller" title="Diminuir a letra (−)">A−</button><span class="st-size" id="st-size"></span><button type="button" data-st="bigger" title="Aumentar a letra (+)">A+</button></span>
        </div>
        <div class="st-display-row" data-row="width">
          <span>Largura</span>
          <span class="segmented">${WIDTHS.map((w) => html`<button type="button" data-st="width-${w}" data-width-option="${w}">${capitalize(WIDTH_LABELS[w])}</button>`)}</span>
        </div>
        <div class="st-display-row" data-row="spotlight">
          <span>Foco</span>
          <span class="segmented"><button type="button" data-st="spotlight-off" data-spot-option="off" title="O texto todo com a mesma cor">Texto todo</button><button type="button" data-st="spotlight-on" data-spot-option="on" title="Apaga o resto e deixa nítido só o parágrafo que você está lendo (R)">Parágrafo</button></span>
        </div>
        <div class="st-display-row">
          <span>Leitura</span>
          <span class="segmented"><button type="button" data-st="layout-book" data-layout-option="book" title="Duas páginas lado a lado, que viram para o lado">Livro</button><button type="button" data-st="layout-scroll" data-layout-option="scroll" title="O texto numa coluna só, de cima para baixo">Rolagem</button></span>
        </div>
        <p class="st-display-hint" id="st-display-hint"></p>
      </div>
    </details>`;

  // Nas páginas do PDF, a letra não muda nada e, no livro, a página já ocupa a altura toda: essas linhas somem.
  const syncDisplay = () => {
    const menu = bar.querySelector('.st-display');
    if (!menu) return;
    const pages = pdfPages();
    menu.querySelector('#st-size').textContent = String(store.settings().readerFontSize);
    menu.querySelector('[data-row="size"]').hidden = pages;
    menu.querySelector('[data-row="width"]').hidden = pages && state.columns;
    menu.querySelector('[data-row="spotlight"]').hidden = pages;
    for (const option of menu.querySelectorAll('[data-spot-option]')) option.classList.toggle('is-on', (option.dataset.spotOption === 'on') === state.spotlight);
    for (const option of menu.querySelectorAll('[data-pdf-option]')) option.classList.toggle('is-on', option.dataset.pdfOption === state.doc?.view);
    for (const option of menu.querySelectorAll('[data-width-option]')) option.classList.toggle('is-on', option.dataset.widthOption === state.width);
    for (const option of menu.querySelectorAll('[data-layout-option]')) option.classList.toggle('is-on', (option.dataset.layoutOption === 'book') === state.columns);
    const keys = [pages ? '' : '− e + (letra)', pages && state.columns ? '' : 'W (largura)', 'C (livro ou rolagem)', pages ? '' : 'R (foco no parágrafo; J e K passam de um para o outro)', menu.querySelector('[data-pdf-option]') ? 'P (páginas ou texto)' : ''];
    menu.querySelector('#st-display-hint').textContent = `Teclas: ${keys.filter(Boolean).join(', ')}.`;
  };

  const drawBar = () => {
    const it = item();
    const session = currentFocus();
    const mine = !!session && session.itemId === id;
    const focus = !it
      ? ''
      : session
        ? html`<span class="st-focus${mine ? '' : ' is-other'}${session.phase === 'break' ? ' is-break' : ''}" title="${session.phase === 'focus' ? 'Foco' : 'Pausa'} em ${session.title}"><span id="st-focus-time"></span>${mine ? '' : html`<span class="st-focus-other ellipsis">${session.title}</span>`}<button class="icon-btn" type="button" data-st="pause" title="${session.paused ? 'Retomar' : 'Pausar'}">${session.paused ? '▶' : '⏸'}</button><button class="icon-btn" type="button" data-st="stop" title="Encerrar o foco">■</button></span>`
        : html`<button class="icon-btn" type="button" data-st="focus" title="Foco de ${String(store.settings().focusMinutes)} min, com pausa no fim (F)" aria-label="Começar um foco">${ICONS.timer}</button>`;
    const tocOn = narrow() ? drawerOpen('toc') : state.toc;
    const notesOn = narrow() ? drawerOpen('notes') : state.notes;
    const webOn = web.isOpen();
    const menuOpen = !!bar.querySelector('.st-aa')?.open;
    bar.innerHTML = String(html`
      <button class="icon-btn" type="button" data-st="exit" title="Sair da leitura (Esc)" aria-label="Sair da leitura">${ICONS.back}</button>
      <span class="st-bar-title ellipsis">${state.doc?.title || it?.title || openedFile?.article.title || ''}</span>
      <span class="spacer"></span>
      ${focus}
      <button class="icon-btn${ambientState().playing ? ' is-on' : ''}" type="button" data-st="sound" data-ambient-open title="Som de fundo: fogueira, mar, natureza, chuva ou lofi" aria-label="Som de fundo">${ICONS.sound}</button>
      ${it && isListenable(it) ? html`<button class="icon-btn" type="button" data-st="listen" title="Ouvir com a voz neural: um player com pausar, continuar e ±10 s" aria-label="Ouvir">${ICONS.listen}</button>` : ''}
      ${state.headings.length >= 2 ? html`<button class="icon-btn${tocOn ? ' is-on' : ''}" type="button" data-st="toc" title="Sumário (T)" aria-label="Sumário" aria-pressed="${String(tocOn)}">${ICONS.toc}</button>` : ''}
      ${it ? html`<button class="icon-btn${notesOn ? ' is-on' : ''}" type="button" data-st="notes" title="Notas ao lado (N)" aria-label="Notas" aria-pressed="${String(notesOn)}">${ICONS.notes}</button>` : ''}
      <button class="icon-btn${webOn ? ' is-on' : ''}" type="button" data-st="web" title="Navegador ao lado: pesquisar e usar IAs sem sair do texto (B)" aria-label="Navegador" aria-pressed="${String(webOn)}">${ICONS.web}</button>
      ${displayMenu()}
      ${it
        ? html`<button class="icon-btn st-done${it.status === 'done' ? ' is-on' : ''}" type="button" data-st="done" title="${it.status === 'done' ? 'Estudado (clique para desfazer)' : 'Marcar como estudado'}" aria-label="Estudado" aria-pressed="${String(it.status === 'done')}">${ICONS.check}</button>
            <details class="menu menu-right">
              <summary class="icon-btn" title="Mais" aria-label="Mais">${ICONS.more}</summary>
              <div class="menu-list">
                <a class="menu-item" href="#/item/${id}">Página do estudo (TL;DR, materiais)</a>
                <button class="menu-item" type="button" data-st="summarize">Resumir com minhas palavras</button>
                <button class="menu-item" type="button" data-st="bar">Barra de estudo no topo da tela</button>
              </div>
            </details>`
        : html`<button class="btn btn-sm btn-primary" type="button" data-st="save">Salvar na biblioteca</button>`}
      ${windowControlsHtml()}`);
    if (menuOpen) bar.querySelector('.st-aa').open = true;
    syncDisplay();
    updateFocusTime();
    updateProgress();
  };

  function updateProgress() {
    const ratio = readRatio();
    view.querySelector('#st-progress').style.width = `${(ratio * 100).toFixed(2)}%`;
    const pageno = view.querySelector('#st-pageno');
    if (state.doc) {
      const left = Math.round((state.doc.words * (1 - ratio)) / WORDS_PER_MINUTE);
      const rest = `${Math.round(ratio * 100)}% lido · ${left > 0 ? `${formatMinutes(left)} restantes` : 'fim'}`;
      // Como no rodapé de um livro: só a página; o quanto falta fica no título da barra (passando o mouse). Num PDF, os
      // números das páginas do arquivo, também na rolagem.
      pageno.textContent = state.doc.kind === 'pdf' ? pdfPageLabel() : state.columns ? `Página ${pageIndex() + 1} de ${pageCount()}` : '';
      bar.querySelector('.st-bar-title')?.setAttribute('title', `${state.doc.title} · ${rest}`);
    }
    root.classList.toggle('at-start', state.columns && docEl.scrollLeft < 2);
    root.classList.toggle('at-end', state.columns && docEl.scrollLeft >= docEl.scrollWidth - docEl.clientWidth - 2);
    return ratio;
  }

  const saveProgress = () => {
    if (fromFile || !state.doc || !scrollable() || !store.getItem(id)) return;
    const ratio = state.ratio;
    store.updateItem(
      id,
      (cur) => {
        const patch = { progress: { ...cur.progress, scroll: ratio, percent: Math.max(cur.progress.percent, Math.round(ratio * 100)) } };
        if (cur.status === 'todo' && ratio > 0.15) patch.status = 'doing';
        return patch;
      },
      'scroll',
    );
  };
  const saveProgressSoon = debounce(saveProgress, 1200);

  const highlightTexts = () => {
    const it = item();
    if (!it || !state.doc) return [];
    const source = state.doc.kind === 'transcript' ? 'transcript' : 'article';
    return it.highlights.filter((h) => h.source === source).map((h) => h.text);
  };

  // O sumário: os títulos do texto ou, no PDF em páginas, os marcadores do arquivo ({ title, level, page }: cada um leva
  // à página dele).
  const buildToc = (outline = null) => {
    if (outline) state.headings = outline.map((entry) => ({ el: docEl.querySelector(`#st-p${entry.page}`), level: entry.level, text: entry.title })).filter((h) => h.el);
    else {
      const used = new Map();
      state.headings = [...body().querySelectorAll('h1, h2, h3, h4')].map((el, index) => {
        const base = slugify(el.textContent, 50) || `secao-${index + 1}`;
        const count = (used.get(base) || 0) + 1;
        used.set(base, count);
        el.id = `st-${base}${count > 1 ? `-${count}` : ''}`;
        return { el, level: Number(el.tagName[1]), text: el.textContent.trim() };
      });
    }
    const top = Math.min(...state.headings.map((h) => h.level));
    tocEl.innerHTML =
      state.headings.length >= 2
        ? String(html`<div class="st-toc-title">Sumário</div>${state.headings.map((h, index) => html`<a class="st-toc-link lvl-${String(Math.min(3, h.level - top))}" href="#${h.el.id}" data-toc="${String(index)}" title="${h.text}">${h.text}</a>`)}`)
        : '';
    state.active = -1;
    state.target = -1;
  };

  const nextToRead = () =>
    store
      .allItems()
      .filter((other) => other.id !== id && isReadable(other) && ['doing', 'todo'].includes(other.status))
      .sort((a, b) => (b.status === 'doing') - (a.status === 'doing') || recent(b) - recent(a))[0] || null;

  const drawNotes = () => {
    const it = item();
    notesEl.innerHTML = state.notes && it
      ? String(html`
          <header class="st-notes-head"><span>Notas</span><span class="small faint" id="st-notes-state">salvas sozinhas</span><button class="icon-btn" type="button" data-st="notes" title="Fechar as notas (N)" aria-label="Fechar as notas">×</button></header>
          <textarea id="st-notes-text" placeholder="Com as suas palavras: o que entendeu, dúvidas, exemplos. Markdown vale; tudo fica no estudo.">${it.notes}</textarea>`)
      : '';
  };
  const saveNotes = debounce(async (value) => {
    await store.updateItem(id, { notes: value }, 'notes');
    const label = notesEl.querySelector('#st-notes-state');
    if (label) label.textContent = 'salvas';
  }, 600);

  const drawDocument = () => {
    const it = item();
    const doc = state.doc;
    const pages = doc.view === 'pages';
    const kicker = it ? [store.category(it.category).name, typeById(it.type).label, it.source.author || it.source.siteName].filter(Boolean).join(' · ') : `${openedFile.file.name} · do computador, ainda fora da biblioteca`;
    const next = it ? nextToRead() : null;
    // As páginas do PDF já trazem o título: começam direto, uma por coluna do livro.
    docEl.innerHTML = String(html`
      ${pages ? '' : html`<div class="st-kicker">${kicker}</div><h1 class="st-title">${doc.title}</h1>`}
      <div class="st-body ${pages ? 'st-pdf' : 'markdown'}" id="st-body">${raw(doc.html)}</div>
      <footer class="st-end">
        ${it
          ? html`<p class="muted">Fim do texto. E agora?</p>
              <div class="row row-wrap center">
                <button class="btn btn-primary" type="button" data-st="done">✓ Marcar como estudado</button>
                <button class="btn" type="button" data-st="summarize">✎ Resumir com minhas palavras</button>
                ${next ? html`<a class="btn" href="#/estudar/${next.id}" title="${next.title}">→ Próximo: ${next.title}</a>` : ''}
              </div>`
          : html`<p class="muted">Fim do arquivo.</p><div class="row center"><button class="btn btn-primary" type="button" data-st="save">Salvar na biblioteca</button></div>`}
      </footer>`);
    root.classList.toggle('is-pdf', doc.kind === 'pdf');
    root.classList.toggle('is-pdfpages', pages);
    if (pages) mountPdf();
    buildToc();
    applyLayout();
    applyHighlights([body()], highlightTexts());
    resetUnits();
    // Os diagramas Mermaid de um .md entram depois do texto: as páginas e os destaques se refazem com eles.
    renderDiagrams(body())
      .then((drawn) => {
        if (!drawn || !state.alive) return;
        applyHighlights([body()], highlightTexts());
        resetUnits();
        relayoutSoon();
      })
      .catch((error) => console.warn('Sinapse: diagramas', error));
  };

  // Troca o PDF entre as páginas de verdade e só o texto, na mesma página do arquivo.
  const switchPdfView = async (view) => {
    const doc = state.doc;
    if (doc?.kind !== 'pdf' || !doc.hasFile || doc.view === view) return;
    if (view === 'text' && !doc.hasText) {
      toast('Este PDF ainda não tem o texto extraído (ou é escaneado): fica nas páginas.', { timeout: 4000 });
      return;
    }
    const page = currentPdfPage();
    savePrefs({ pdf: view });
    const fresh = await loadDocument(id).catch((error) => {
      toast(`Não deu para trocar: ${error.message}`, { type: 'error' });
      return null;
    });
    if (!state.alive || !fresh) {
      fresh?.pdfPages?.close();
      return;
    }
    closePdf();
    state.doc = fresh;
    drawDocument();
    drawBar();
    goToPdfPage(page);
    updateProgress();
  };

  const narrow = () => readEl.clientWidth <= 1100;
  // Em área estreita, sumário e notas são gavetas por cima do texto: só abrem quando pedidas, sem mudar a preferência.
  const drawerOpen = (name) => root.classList.contains(`drawer-${name}`);
  const setDrawer = (name) => {
    root.classList.toggle('drawer-toc', name === 'toc');
    root.classList.toggle('drawer-notes', name === 'notes');
  };

  const openNotes = () => {
    if (!state.notes) {
      state.notes = true;
      drawNotes();
    }
    if (narrow()) setDrawer('notes');
    else savePrefs({ notes: true });
    applyLayout();
    drawBar();
    notesEl.querySelector('textarea')?.focus();
  };

  const closeNotes = () => {
    if (narrow()) setDrawer(null);
    else {
      state.notes = false;
      savePrefs({ notes: false });
      saveNotes.flush();
      drawNotes();
      applyLayout();
    }
    drawBar();
  };

  const appendToNotes = (text) => {
    if (!state.notes || (narrow() && !drawerOpen('notes'))) openNotes();
    const area = notesEl.querySelector('textarea');
    area.value = `${area.value}${area.value && !area.value.endsWith('\n') ? '\n\n' : ''}${text}\n`;
    area.scrollTop = area.scrollHeight;
    saveNotes(area.value);
  };

  const exit = () => {
    const back = sessionStorage.getItem('estudoteca:back') || '';
    location.hash = back && !back.startsWith('#/estudar/') ? back : fromFile ? '#/estudar' : `#/item/${id}`;
  };

  /** Em colunas: a página onde o título começa. */
  const headingPage = (heading) => Math.max(0, Math.floor((heading.el.getBoundingClientRect().left - docEl.getBoundingClientRect().left + docEl.scrollLeft + 2) / pitch()));

  const goToHeading = (index) => {
    const heading = state.headings[index];
    if (!heading) return;
    // O título escolhido fica marcado no sumário enquanto a página dele estiver aberta.
    state.target = index;
    if (state.columns) goPage(headingPage(heading));
    else heading.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Rola só o sumário (scrollIntoView também moveria a área do texto, parada no modo de colunas).
  const revealInToc = (link) => {
    if (!link) return;
    const top = link.getBoundingClientRect().top - tocEl.getBoundingClientRect().top + tocEl.scrollTop;
    if (top < tocEl.scrollTop) tocEl.scrollTop = top - 8;
    else if (top + link.offsetHeight > tocEl.scrollTop + tocEl.clientHeight) tocEl.scrollTop = top + link.offsetHeight - tocEl.clientHeight + 8;
  };

  const spy = () => {
    if (!state.headings.length) return;
    let active = -1;
    // Em colunas, a seção atual é a última que começa nesta página ou antes; na rolagem, a última que passou do topo.
    const limit = state.columns ? docEl.getBoundingClientRect().right - 2 : scroller.getBoundingClientRect().top + 120;
    for (let i = 0; i < state.headings.length; i++) {
      const box = state.headings[i].el.getBoundingClientRect();
      if ((state.columns ? box.left : box.top) <= limit) active = i;
      else break;
    }
    const target = state.headings[state.target];
    if (state.columns && target && headingPage(target) === pageIndex()) active = state.target;
    if (active === state.active) return;
    state.active = active;
    for (const link of tocEl.querySelectorAll('[data-toc]')) link.classList.toggle('is-on', Number(link.dataset.toc) === active);
    revealInToc(tocEl.querySelector('.is-on'));
  };

  // ---------- foco no parágrafo ----------

  // Os blocos que recebem o foco: parágrafos, itens de lista, código, citações, tabelas e figuras. Os títulos ficam
  // sempre nítidos, para a estrutura do texto continuar à vista.
  const UNITS = ':scope > :not(ul, ol, h1, h2, h3, h4, h5, h6, hr), :scope > ul > li, :scope > ol > li';
  const spotlightOn = () => state.spotlight && !!state.doc && state.doc.view !== 'pages';
  const units = () => {
    if (!state.units.length && body()) {
      state.units = [...body().querySelectorAll(UNITS)];
      for (const el of state.units) el.classList.add('st-unit');
    }
    return state.units;
  };
  const unitPage = (el) => headingPage({ el });

  /** O bloco sendo lido: na rolagem, o que está na linha de leitura (um terço da tela); no livro, o primeiro da página. */
  const unitInView = () => {
    const list = units();
    if (!list.length) return -1;
    const page = state.columns ? pageIndex() : 0;
    const line = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.33;
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const before = state.columns ? unitPage(list[mid]) < page : list[mid].getBoundingClientRect().bottom < line;
      if (before) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  const setCurrent = (index, { reveal = false } = {}) => {
    const list = units();
    if (!list.length) return;
    const next = Math.max(0, Math.min(list.length - 1, index));
    if (next !== state.current) {
      list[state.current]?.classList.remove('is-current');
      list[next].classList.add('is-current');
      state.current = next;
    }
    if (!reveal) return;
    // Ao passar com J/K, o texto anda até o bloco (e a rolagem que isso causa não muda a escolha).
    state.spotHold = performance.now() + 900;
    const el = list[next];
    if (state.columns) {
      const page = unitPage(el);
      if (page !== pageIndex()) goPage(page);
    } else {
      const area = scroller.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (box.top < area.top + 70 || box.bottom > area.bottom - 40) scroller.scrollBy({ top: box.top - (area.top + scroller.clientHeight * 0.28), behavior: 'smooth' });
    }
  };

  const followReading = () => {
    if (spotlightOn() && performance.now() > state.spotHold) setCurrent(unitInView());
  };

  const applySpotlight = () => {
    const on = spotlightOn();
    root.classList.toggle('is-spotlight', on);
    if (on) setCurrent(state.current >= 0 ? state.current : unitInView());
  };

  /** O texto foi desenhado de novo (outro documento, diagramas): os blocos são outros. */
  const resetUnits = () => {
    state.units = [];
    state.current = -1;
    applySpotlight();
  };

  let frame = 0;
  const onScroll = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      // Rolagem causada pelo texto se refazendo não é leitura: as páginas se montam de novo, no ponto de antes.
      if (state.columns && state.doc && geometry() !== state.geometry) relayoutSoon();
      else if (!state.restoring && !state.animating) state.ratio = readRatio();
      syncPdf();
      updateProgress();
      spy();
      if (!state.columns) {
        const top = scroller.scrollTop;
        if (top > state.lastTop + 6 && top > 140) root.classList.add('is-calm');
        else if (top < state.lastTop - 6) root.classList.remove('is-calm');
        state.lastTop = top;
      }
      saveProgressSoon();
      followReading();
    });
  };

  // No livro, a roda do mouse vira uma página por gesto: depois de uma virada, o resto do mesmo gesto (a inércia do
  // touchpad, os dentes seguidos da roda) não vira outra; uma pausa curta começa um gesto novo. Arrastos para o lado
  // (touchpad) rolam livres e, ao soltar, pousam na página mais perto.
  const onWheel = (event) => {
    if (!state.columns || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const now = performance.now();
    const fresh = now - state.lastWheel > WHEEL_GESTURE_MS;
    state.lastWheel = now;
    if (fresh) {
      state.wheel = 0;
      state.wheelSpent = false;
    }
    if (state.wheelSpent) return;
    state.wheel += event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
    if (Math.abs(state.wheel) < 40) return;
    turn(Math.sign(state.wheel));
    state.wheel = 0;
    state.wheelSpent = true;
  };
  const onScrollEnd = () => {
    if (!state.columns || state.animating) return;
    const nearest = pageIndex();
    const target = Math.min(docEl.scrollWidth - docEl.clientWidth, nearest * pitch());
    if (Math.abs(docEl.scrollLeft - target) > 2) goPage(nearest);
    else {
      state.page = nearest;
      if (state.target >= 0 && headingPage(state.headings[state.target]) !== nearest) {
        state.target = -1;
        spy();
      }
    }
  };

  const run = async (action, button) => {
    const it = item();
    if (action === 'exit') exit();
    else if (action === 'toc') {
      if (narrow()) setDrawer(drawerOpen('toc') ? null : 'toc');
      else {
        state.toc = !state.toc;
        savePrefs({ toc: state.toc });
        applyLayout();
      }
      drawBar();
    } else if (action === 'notes') {
      if (narrow() ? drawerOpen('notes') : state.notes) closeNotes();
      else if (it) openNotes();
    } else if (action === 'width' || action.startsWith('width-')) {
      const chosen = action.slice('width-'.length);
      state.width = WIDTHS.includes(chosen) ? chosen : WIDTHS[(WIDTHS.indexOf(state.width) + 1) % WIDTHS.length];
      savePrefs({ width: state.width });
      applyLayout();
      syncDisplay();
      if (!chosen) toast(`Largura ${WIDTH_LABELS[state.width]}.`, { timeout: 1500 });
    } else if (action === 'layout' || action === 'layout-book' || action === 'layout-scroll') {
      const book = action === 'layout' ? !state.columns : action === 'layout-book';
      state.layout = book ? 'columns' : 'scroll';
      savePrefs({ layout: state.layout });
      root.classList.remove('is-calm');
      relayout();
      syncDisplay();
      if (action === 'layout') toast(state.columns ? 'Livro: duas páginas lado a lado. Vire com →, espaço ou a roda do mouse.' : 'Rolagem de cima para baixo.', { timeout: 2600 });
    } else if (action === 'spotlight' || action === 'spotlight-on' || action === 'spotlight-off') {
      if (state.doc?.view === 'pages') return;
      state.spotlight = action === 'spotlight' ? !state.spotlight : action === 'spotlight-on';
      savePrefs({ spotlight: state.spotlight });
      state.current = -1;
      applySpotlight();
      syncDisplay();
      if (action === 'spotlight') toast(state.spotlight ? 'Foco no parágrafo: J e K passam de um para o outro; um clique escolhe.' : 'Texto todo.', { timeout: 2400 });
    } else if (action === 'web') {
      web.toggle();
    } else if (action === 'sound') {
      toggleAmbientMenu(button);
    } else if (action === 'listen' && it) {
      readAloud(id);
    } else if (action === 'pdf' || action === 'pdf-pages' || action === 'pdf-text') {
      await switchPdfView(action === 'pdf' ? (state.doc?.view === 'pages' ? 'text' : 'pages') : action.slice('pdf-'.length));
    } else if (action === 'pageprev' || action === 'pagenext') turn(action === 'pagenext' ? 1 : -1);
    else if (action === 'smaller' || action === 'bigger') {
      const size = Math.min(28, Math.max(13, store.settings().readerFontSize + (action === 'bigger' ? 1 : -1)));
      await store.updateSettings({ readerFontSize: size });
      applyLayout();
    } else if (action === 'focus' && it) {
      if (currentFocus()?.itemId === id) stopFocus();
      else startFocus(id);
    } else if (action === 'pause') {
      togglePause();
      drawBar();
    } else if (action === 'stop') stopFocus();
    else if (action === 'bar') openStudyBar();
    else if (action === 'done' && it) await changeStatusWithFeedback(id, 'done');
    else if (action === 'summarize' && it) appendToNotes('## Com as minhas palavras\n');
    else if (action === 'save' && openedFile) {
      button.disabled = true;
      const result = await addFiles([openedFile.file, ...openedFile.images]);
      const saved = result.created[0] || result.updated[0] || result.repeated[0];
      if (saved) {
        openedFile = null;
        location.hash = `#/estudar/${saved}`;
      } else button.disabled = false;
    } else if (action === 'prev' || action === 'next') {
      const current = Math.max(-1, state.active);
      if (state.columns) {
        // Para o lado: o próximo título numa página adiante, ou o começo da seção atual (ou da anterior).
        const page = pageIndex();
        const pages = state.headings.map(headingPage);
        const target = action === 'next' ? pages.findIndex((p) => p > page) : current >= 0 && pages[current] < page ? current : pages.findLastIndex((p) => p < page);
        if (target >= 0) goToHeading(target);
      } else goToHeading(action === 'next' ? current + 1 : current - (state.headings[current]?.el.getBoundingClientRect().top < scroller.getBoundingClientRect().top + 90 ? 1 : 0));
    } else if ((action === 'down' || action === 'up') && spotlightOn()) {
      setCurrent(state.current + (action === 'down' ? 1 : -1), { reveal: true });
    } else if (action === 'down' || action === 'up') {
      if (state.columns) turn(action === 'down' ? 1 : -1);
      else scroller.scrollBy({ top: (action === 'down' ? 1 : -1) * scroller.clientHeight * 0.45, behavior: 'smooth' });
    }
  };

  const onClick = (event) => {
    if (zoomFigureOnClick(event, body())) return;
    const tocLink = event.target.closest('[data-toc]');
    if (tocLink) {
      event.preventDefault();
      setDrawer(null);
      goToHeading(Number(tocLink.dataset.toc));
      return;
    }
    const button = event.target.closest('[data-st]');
    if (button) run(button.dataset.st, button);
    else if (spotlightOn() && getSelection()?.isCollapsed !== false && !event.target.closest('a, button, input, summary')) {
      const unit = event.target.closest('.st-unit');
      const index = unit ? units().indexOf(unit) : -1;
      if (index >= 0) {
        state.spotHold = performance.now() + 600;
        setCurrent(index);
      }
    }
  };

  const onKey = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('.palette') || document.getElementById('dialog')?.open) return;
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
    if (event.key === 'Escape') {
      event.preventDefault();
      if (typing) event.target.blur();
      else if (drawerOpen('toc') || drawerOpen('notes')) setDrawer(null);
      else exit();
      return;
    }
    const action = typing ? null : KEYS[event.key.toLowerCase()];
    // Em colunas, setas, PgUp/PgDn, espaço, Home e End viram as páginas.
    if (!typing && state.columns && !event.target.closest?.('.web-dock, .st-toc, .st-notes')) {
      const delta = event.key === ' ' ? (event.shiftKey ? -1 : 1) : TURN_KEYS[event.key];
      if (delta) {
        event.preventDefault();
        turn(delta);
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        state.target = -1;
        goPage(event.key === 'Home' ? 0 : pageCount() - 1);
        return;
      }
    }
    if (!action) return;
    event.preventDefault();
    run(action, null);
  };

  const onMouse = (event) => {
    if (event.clientY < 72) root.classList.remove('is-calm');
  };

  const onInput = (event) => {
    if (event.target.id !== 'st-notes-text') return;
    const label = notesEl.querySelector('#st-notes-state');
    if (label) label.textContent = 'salvando…';
    saveNotes(event.target.value);
  };

  setSelectionHandler({
    zoneFor: (node) => {
      const el = node?.nodeType === 1 ? node : node?.parentElement;
      if (fromFile || !el?.closest('#st-body')) return null;
      return state.doc?.kind === 'transcript' ? 'transcript' : 'article';
    },
    extra: [{ action: 'search', label: '🔎 Pesquisar', title: 'Pesquisar este trecho no navegador ao lado' }],
    onAction: async (action, text, zone) => {
      const anchor = getSelection()?.anchorNode;
      const page = Number((anchor?.nodeType === 1 ? anchor : anchor?.parentElement)?.closest('[data-page]')?.dataset.page) || 0;
      if (action === 'highlight') {
        await store.updateItem(id, (cur) => ({ highlights: [...cur.highlights, { id: uid('hl'), text, source: zone, ...(page ? { page } : {}), createdAt: Date.now() }] }), 'highlight');
        applyHighlights([body()], highlightTexts());
        toast('🖍 Destaque salvo.', { type: 'ok' });
      } else if (action === 'note') appendToNotes(`> ${text.replace(/\s*\n+\s*/g, ' ')}${page ? ` (p. ${page})` : ''}`);
      // Explicar e Pesquisar abrem no navegador ao lado, sem sair do texto.
      else if (action === 'ai') web.ask(buildSelectionPrompt({ item: item(), selection: text }));
      else if (action === 'search') web.search(text);
      else if (action === 'copy') {
        await copyText(text);
        toast('Copiado.');
      }
    },
  });

  const onImage = (event) => {
    if (event.target.tagName === 'IMG' && state.columns) relayoutSoon();
  };
  const resizer = new ResizeObserver(() => relayoutSoon());

  view.addEventListener('click', onClick);
  view.addEventListener('input', onInput);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  docEl.addEventListener('scroll', onScroll, { passive: true });
  docEl.addEventListener('scrollend', onScrollEnd);
  docEl.addEventListener('wheel', onWheel, { passive: false });
  docEl.addEventListener('load', onImage, true);
  resizer.observe(readEl);
  document.fonts.addEventListener('loadingdone', watchLayout);
  const layoutWatch = setInterval(watchLayout, 1000);
  document.addEventListener('keydown', onKey);
  document.addEventListener('mousemove', onMouse);
  const ticker = setInterval(updateFocusTime, 1000);
  const offFocus = onFocusChange(() => state.alive && drawBar());
  const offAmbient = onAmbientChange(() => {
    if (!state.alive) return;
    bar.querySelector('[data-st="sound"]')?.classList.toggle('is-on', ambientState().playing);
  });
  const unsubscribe = store.subscribe((change) => {
    if (!state.alive || !state.doc) return;
    if (change.meta) applyLayout();
    if (fromFile || !change.items.includes(id)) {
      if (change.meta) drawBar();
      return;
    }
    if (!store.getItem(id)) {
      location.hash = '#/estudar';
      return;
    }
    if (!['scroll', 'open', 'notes'].includes(change.origin)) drawBar();
    const area = notesEl.querySelector('textarea');
    if (area && change.origin !== 'notes' && document.activeElement !== area && area.value !== item().notes) area.value = item().notes;
  });

  drawBar();
  drawNotes();
  applyLayout();
  loadDocument(id)
    .then((doc) => {
      if (!state.alive) {
        doc?.pdfPages?.close();
        return;
      }
      if (!doc) {
        docEl.innerHTML = String(emptyState({ icon: '📄', title: 'Este estudo ainda não tem texto para ler', text: 'Abra a página dele para buscar o texto, colar ou ver o original.', actions: html`<a class="btn" href="#/item/${id}">Abrir a página do estudo</a>` }));
        return;
      }
      state.doc = doc;
      document.title = `${doc.title} · Estudar · Sinapse`;
      drawDocument();
      drawBar();
      scroller.focus({ preventScroll: true });
      const it = item();
      // A posição salva só depois da fonte: com outra largura de letra, a mesma proporção cairia em outro lugar.
      document.fonts.ready.then(() =>
        requestAnimationFrame(() => {
          if (!state.alive) return;
          relayout();
          if (it && it.progress.scroll > 0.02 && it.progress.scroll < 0.98 && scrollable()) {
            state.ratio = it.progress.scroll;
            restoreRatio(state.ratio);
            const start = () => {
              state.ratio = 0;
              restoreRatio(0);
            };
            const where = doc.kind === 'pdf' ? `da página ${currentPdfPage()}` : `de onde parou (${Math.round(it.progress.scroll * 100)}%)`;
            toast(`Continuando ${where}.`, { timeout: 2500, action: { label: 'Voltar ao início', onClick: start } });
          }
          drawBar();
          spy();
        }),
      );
    })
    .catch((error) => {
      if (state.alive) docEl.innerHTML = String(html`<div class="callout">Não deu para abrir o texto: ${error.message}</div>`);
    });

  return () => {
    state.alive = false;
    saveProgressSoon.cancel();
    saveProgress();
    saveNotes.flush();
    relayoutSoon.cancel();
    closePdf();
    closeFigureZoom();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(tween);
    clearInterval(ticker);
    clearInterval(layoutWatch);
    document.fonts.removeEventListener('loadingdone', watchLayout);
    resizer.disconnect();
    offDock();
    offContext();
    setImmersive(false);
    clearHighlights();
    setSelectionHandler(null);
    view.removeEventListener('click', onClick);
    view.removeEventListener('input', onInput);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('mousemove', onMouse);
    offFocus();
    offAmbient();
    unsubscribe();
  };
}

export function render(view, route) {
  return route.id ? renderReader(view, route.id) : renderHome(view, route);
}
