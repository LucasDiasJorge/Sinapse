// Só na página do app: o pdf.js usa import dinâmico e Web Worker, que o service worker da extensão não tem.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs';
import { titleFromFilename } from './util.js';

pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/vendor/pdfjs/pdf.worker.min.mjs');

export const { TextLayer } = pdfjs;

const asset = (path) => chrome.runtime.getURL(`lib/vendor/pdfjs/${path}`);
// Decodificadores de imagem (JPEG 2000 e JBIG2, comuns em PDFs escaneados), o perfil de cor CMYK e as fontes padrão que o
// PDF não embute: sem eles, figuras não aparecem e o texto sai em outra fonte.
const DOCUMENT_OPTIONS = { isEvalSupported: false, verbosity: 0, wasmUrl: asset('wasm/'), iccUrl: asset('iccs/'), standardFontDataUrl: asset('standard_fonts/') };

const JUNK_TITLE = /^(untitled|sem t[ií]tulo|documento?|title|pdf|slide)\s*\d*$|\.(docx?|pptx?|tex|dvi|pdf|indd|qxd|odt)$|^microsoft (word|powerpoint) - /i;

export function cleanPdfTitle(value) {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  return title.length >= 3 && !JUNK_TITLE.test(title) ? title.slice(0, 300) : '';
}

const isUpright = (i) => Math.abs(i.transform[1]) < 0.01 && Math.abs(i.transform[2]) < 0.01;

/** Título pela maior fonte da 1ª página; texto rotacionado (como a margem do arXiv) fica de fora. */
function guessTitle(items) {
  const candidates = items.filter((i) => i.str?.trim().length > 1 && i.height > 0 && isUpright(i));
  if (!candidates.length) return '';
  const max = Math.max(...candidates.map((i) => i.height));
  const big = candidates.filter((i) => i.height >= max * 0.9);
  const y0 = big[0].transform[5];
  const title = big.filter((i) => Math.abs(i.transform[5] - y0) <= max * 3).map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
  return title.length >= 4 && title.length <= 200 ? title : '';
}

/** Nome sem palavras de verdade (1706.03762v7.pdf, download.pdf): aí vale tentar o título pela 1ª página. */
const opaqueName = (name) =>
  (String(name).match(/\p{L}{3,}/gu) || []).filter((w) => !/^(pdf|download|file|arquivo|documento?|scan|print)$/i.test(w)).length < 2;

// O pdf.js já emite os espaços entre trechos; hasEOL marca as quebras de linha.
const pageText = (content) =>
  content.items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();

async function withDocument(blob, fn) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), ...DOCUMENT_OPTIONS });
  try {
    return await fn(await task.promise);
  } finally {
    task.destroy();
  }
}

/** Abre o PDF para desenhar as páginas: { doc, close }. Quem abre chama close() quando não precisar mais. */
export async function openPdf(blob) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), ...DOCUMENT_OPTIONS });
  try {
    return { doc: await task.promise, close: () => task.destroy() };
  } catch (error) {
    task.destroy();
    throw error;
  }
}

/** A página (1, 2, …) de um destino do PDF: nomeado ("chapter-3") ou explícito ([referência da página, …]). */
async function destinationPage(doc, dest) {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    const ref = Array.isArray(explicit) ? explicit[0] : null;
    if (ref == null) return 0;
    return (Number.isInteger(ref) ? ref : await doc.getPageIndex(ref)) + 1;
  } catch {
    return 0;
  }
}

/** O sumário que vem no PDF (os marcadores), até o 3º nível: [{ title, level, page }]. Sem marcadores, []. */
export async function pdfOutline(doc, { maxLevel = 3, limit = 1500 } = {}) {
  const outline = await doc.getOutline().catch(() => null);
  const entries = [];
  const visit = async (items, level) => {
    for (const entry of items || []) {
      if (entries.length >= limit) return;
      const title = String(entry.title || '').replace(/\s+/g, ' ').trim();
      const page = entry.dest ? await destinationPage(doc, entry.dest) : 0;
      if (title && page) entries.push({ title, level, page });
      if (level < maxLevel) await visit(entry.items, level + 1);
    }
  };
  await visit(outline, 1);
  return entries;
}

/** Metadados e amostra das primeiras páginas, para criar e classificar o item rapidamente. */
export function inspectPdf(blob, name = '', { samplePages = 4 } = {}) {
  return withDocument(blob, async (doc) => {
    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    const sample = [];
    let guessed = '';
    for (let p = 1; p <= Math.min(doc.numPages, samplePages); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      if (p === 1) guessed = guessTitle(content.items);
      sample.push(pageText(content));
      page.cleanup();
    }
    const metaTitle = cleanPdfTitle(info?.Title);
    const pageTitle = opaqueName(name) ? guessed : '';
    return {
      pages: doc.numPages,
      title: metaTitle || pageTitle || titleFromFilename(name),
      // De onde veio o título: um nome de arquivo não substitui o título de um link.
      titleFrom: metaTitle ? 'metadata' : pageTitle ? 'page' : 'filename',
      author: String(info?.Author || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      sample: sample.join('\n\n'),
    };
  });
}

/** Texto de todas as páginas (uma string por página). onProgress(feitas, total). */
export function extractPdfText(blob, { onProgress } = {}) {
  return withDocument(blob, async (doc) => {
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      pages.push(pageText(await page.getTextContent()));
      page.cleanup();
      if (onProgress && (p % 10 === 0 || p === doc.numPages)) onProgress(p, doc.numPages);
    }
    return pages;
  });
}
