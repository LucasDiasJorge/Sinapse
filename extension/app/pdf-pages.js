// PDF em páginas na aba Estudar: cada página como no original (figuras, tabelas, fórmulas), desenhada pelo pdf.js num
// canvas, com a camada de texto do pdf.js por cima para selecionar, destacar e citar. Só as páginas perto da vista são
// desenhadas; as que ficam longe liberam a memória. O tamanho de cada página vem do CSS (--total-scale-factor, a partir
// de --pdf-w e --pdf-h, que o leitor ajusta): virar o livro, mudar a largura ou abrir o navegador ao lado só pedem um
// redesenho mais nítido, sem refazer o texto.
import { openPdf, pdfOutline, TextLayer } from '../lib/pdf.js';
import { perfProfile } from '../lib/performance.js';

// ---------- seleção ----------
// No Chrome, passar o mouse pelo espaço vazio entre as linhas faz a seleção pular até o fim da página. Como no leitor do
// pdf.js: durante a seleção, um bloco vazio (endOfContent) vai para logo depois do trecho que está sendo selecionado.
const layers = new Map();
let selectionWatch = null;

function resetLayer(end, layer) {
  layer.append(end);
  end.style.width = '';
  end.style.height = '';
  layer.classList.remove('selecting');
}

/** O último elemento com texto antes de node (a seleção terminou bem no começo de node). */
function textBefore(node) {
  let anchor = node;
  do {
    while (anchor && !anchor.previousSibling) anchor = anchor.parentNode;
    anchor = anchor?.previousSibling;
  } while (anchor && !anchor.childNodes.length);
  return anchor;
}

function watchSelection() {
  if (selectionWatch) return;
  selectionWatch = new AbortController();
  const { signal } = selectionWatch;
  let pointerDown = false;
  let previous = null;
  const resetAll = () => layers.forEach(resetLayer);
  document.addEventListener('pointerdown', () => (pointerDown = true), { signal });
  document.addEventListener(
    'pointerup',
    () => {
      pointerDown = false;
      resetAll();
    },
    { signal },
  );
  window.addEventListener(
    'blur',
    () => {
      pointerDown = false;
      resetAll();
    },
    { signal },
  );
  document.addEventListener('keyup', () => !pointerDown && resetAll(), { signal });
  document.addEventListener(
    'selectionchange',
    () => {
      const selection = document.getSelection();
      if (!selection?.rangeCount) {
        resetAll();
        previous = null;
        return;
      }
      const range = selection.getRangeAt(0);
      let active = false;
      for (const [layer, end] of layers) {
        if (range.intersectsNode(layer)) {
          layer.classList.add('selecting');
          active = true;
        } else resetLayer(end, layer);
      }
      if (!active) {
        previous = null;
        return;
      }
      const modifyStart = !!previous && (range.compareBoundaryPoints(Range.END_TO_END, previous) === 0 || range.compareBoundaryPoints(Range.START_TO_END, previous) === 0);
      let anchor = modifyStart ? range.startContainer : range.endContainer;
      if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode;
      if (!modifyStart && range.endOffset === 0) anchor = textBefore(anchor);
      const layer = anchor?.parentElement?.closest('.textLayer');
      const end = layers.get(layer);
      if (end) {
        end.style.width = layer.style.width;
        end.style.height = layer.style.height;
        anchor.parentElement.insertBefore(end, modifyStart ? anchor : anchor.nextSibling);
      }
      previous = range.cloneRange();
    },
    { signal },
  );
}

function addLayer(layer) {
  const end = document.createElement('div');
  end.className = 'endOfContent';
  layer.append(end);
  layer.addEventListener('mousedown', () => layer.classList.add('selecting'));
  layers.set(layer, end);
  watchSelection();
}

function removeLayer(layer) {
  layers.delete(layer);
  if (layers.size) return;
  selectionWatch?.abort();
  selectionWatch = null;
}

// ---------- páginas ----------

/**
 * Abre o PDF e prepara as molduras das páginas (ainda vazias, do tamanho da primeira página):
 * { count, size, html, mount(body, { onText }), close() }. mount() começa a desenhar dentro de body (que recebeu html) e
 * devolve o controle das páginas; sem mount, quem abriu chama close().
 */
export async function openPdfPages(blob) {
  const pdf = await openPdf(blob);
  try {
    const { width, height } = (await pdf.doc.getPage(1)).getViewport({ scale: 1 });
    const count = pdf.doc.numPages;
    const size = { width, height };
    return {
      count,
      size,
      html: Array.from({ length: count }, (_, i) => `<section class="st-pdfpage" id="st-p${i + 1}" data-page="${i + 1}"><div class="st-paper"></div></section>`).join(''),
      mount: (body, options = {}) => createPdfPages({ body, pdf, size, ...options }),
      close: pdf.close,
    };
  } catch (error) {
    pdf.close();
    throw error;
  }
}

/**
 * Desenha as páginas que estão na vista (show) e as vizinhas. onText(): uma camada de texto entrou ou saiu (para refazer
 * os destaques). Devolve { cells, show(first, last), refresh(), outline(), destroy() }.
 */
function createPdfPages({ body, pdf, size, onText = () => {} }) {
  const { doc } = pdf;
  // Do perfil de desempenho: as páginas desenhadas antes de aparecer (de cada lado da vista), até onde as já desenhadas
  // ficam guardadas, o teto de pixels de um canvas (numa tela larga, uma página enorme pesaria na memória) e a
  // resolução máxima (num monitor 4K, o "PC fraco" desenha em 1x).
  const { ahead: AHEAD, keep: KEEP, maxPixels: MAX_PIXELS, dpr: maxDpr } = perfProfile().pdf;
  const dpr = () => Math.min(maxDpr, devicePixelRatio || 1);
  body.style.setProperty('--pw', String(size.width));
  body.style.setProperty('--ph', String(size.height));
  const cells = [...body.querySelectorAll('.st-pdfpage')];
  const entries = cells.map((cell, index) => ({ n: index + 1, cell, paper: cell.firstElementChild, page: null, canvas: null, text: null, task: null, target: 0, failed: false }));
  let range = [1, Math.min(2, entries.length)];
  let running = false;
  let alive = true;
  let outline = null;

  const near = (n, margin) => n >= range[0] - margin && n <= range[1] + margin;
  const wantedWidth = (entry) => Math.round(entry.paper.clientWidth * dpr());
  const stale = (entry) => !entry.canvas || Math.abs(entry.target - wantedWidth(entry)) > 2;

  const dropCanvas = (canvas) => {
    if (!canvas) return;
    canvas.width = canvas.height = 0;
    canvas.remove();
  };

  /** Libera o canvas, o texto e a página do pdf.js; devolve se havia uma camada de texto. */
  const release = (entry) => {
    entry.task?.cancel();
    dropCanvas(entry.canvas);
    const hadText = !!entry.text;
    if (entry.text) {
      removeLayer(entry.text);
      entry.text.remove();
    }
    entry.page?.cleanup();
    Object.assign(entry, { page: null, canvas: null, text: null, task: null, target: 0 });
    return hadText;
  };

  async function addText(entry, page, viewport) {
    const layer = document.createElement('div');
    layer.className = 'textLayer';
    entry.paper.append(layer);
    entry.text = layer;
    try {
      await new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport }).render();
    } catch (error) {
      console.warn(`Sinapse: texto da página ${entry.n} do PDF`, error);
      return;
    }
    if (!alive || entry.text !== layer) return;
    addLayer(layer);
    onText();
  }

  async function draw(entry) {
    const page = entry.page || (entry.page = await doc.getPage(entry.n));
    if (!alive || !near(entry.n, KEEP)) return;
    const base = page.getViewport({ scale: 1 });
    // Página de outro tamanho (uma tabela deitada, um encarte): a moldura dela muda.
    if (Math.abs(base.width - size.width) > 0.5 || Math.abs(base.height - size.height) > 0.5) {
      entry.paper.style.setProperty('--pw', String(base.width));
      entry.paper.style.setProperty('--ph', String(base.height));
    }
    const target = wantedWidth(entry);
    if (!target) return;
    let scale = target / base.width;
    const pixels = base.width * base.height * scale * scale;
    if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport });
    entry.task = task;
    try {
      await task.promise;
    } catch (error) {
      dropCanvas(canvas);
      throw error;
    } finally {
      if (entry.task === task) entry.task = null;
    }
    if (!alive || !near(entry.n, KEEP) || entry.page !== page) {
      dropCanvas(canvas);
      return;
    }
    // O canvas novo entra no lugar do antigo só pronto: redesenhar não pisca.
    dropCanvas(entry.canvas);
    entry.paper.prepend(canvas);
    entry.canvas = canvas;
    entry.target = target;
    if (!entry.text) await addText(entry, page, page.getViewport({ scale: target / dpr() / base.width }));
  }

  // Primeiro as páginas da vista, depois as vizinhas, da mais perto para a mais longe.
  const next = () => {
    const [first, last] = range;
    const order = [];
    for (let n = first; n <= last; n++) order.push(n);
    for (let d = 1; d <= AHEAD; d++) order.push(last + d, first - d);
    for (const n of order) {
      const entry = entries[n - 1];
      if (entry && !entry.failed && !entry.task && wantedWidth(entry) && stale(entry)) return entry;
    }
    return null;
  };

  async function pump() {
    if (running) return;
    running = true;
    try {
      for (let entry = next(); alive && entry; entry = next()) {
        try {
          await draw(entry);
        } catch (error) {
          if (error?.name === 'RenderingCancelledException') continue;
          entry.failed = true;
          console.warn(`Sinapse: página ${entry.n} do PDF`, error);
        }
      }
    } finally {
      running = false;
    }
  }

  /** As páginas first..last estão na vista: desenha estas e as vizinhas, cancela e libera as que ficaram longe. */
  function show(first, last) {
    if (!alive || !entries.length) return;
    const clamp = (n) => Math.min(entries.length, Math.max(1, n));
    range = [clamp(first), clamp(Math.max(first, last))];
    let textChanged = false;
    for (const entry of entries) {
      if (!entry.canvas && !entry.text && !entry.task && !entry.page) continue;
      if (!near(entry.n, KEEP)) textChanged = release(entry) || textChanged;
      else if (entry.task && !near(entry.n, AHEAD)) entry.task.cancel();
    }
    if (textChanged) onText();
    pump();
  }

  return {
    cells,
    show,
    /** O tamanho das páginas mudou: as da vista são redesenhadas na nitidez nova. */
    refresh: () => alive && pump(),
    /** O sumário que vem no PDF: [{ title, level, page }]. */
    outline: () => (outline ||= pdfOutline(doc).catch(() => [])),
    destroy() {
      alive = false;
      for (const entry of entries) release(entry);
      TextLayer.cleanup();
      pdf.close();
    },
  };
}
