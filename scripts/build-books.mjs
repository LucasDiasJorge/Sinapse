// Atualiza o catálogo de livros (books.json, na pasta de dados) a partir dos PDFs de books/ (veja paths.mjs).
// Para cada PDF novo, cria a entrada com páginas, título, autor e capítulos (título → página do PDF), lidos do
// sumário do arquivo ou, se ele não tiver, das páginas que começam com "Capítulo N" / "Chapter N".
// Entradas que já existem não são alteradas: id, título e capítulos podem ser corrigidos à mão.
// Uso (em tools/estudoteca): npm run books  |  node scripts/build-books.mjs [--refazer <arquivo.pdf>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { booksRoot, dataRoot } from './paths.mjs';

// O pdf.js 6 usa APIs que o Node 22 ainda não tem.
Promise.try ??= (fn, ...args) => new Promise((resolve) => resolve(fn(...args)));
Uint8Array.prototype.toHex ??= function () {
  return Buffer.from(this).toString('hex');
};
for (const type of [Map, WeakMap]) {
  type.prototype.getOrInsertComputed ??= function (key, make) {
    if (!this.has(key)) this.set(key, make(key));
    return this.get(key);
  };
}

const booksDir = booksRoot;
const catalogFile = path.join(dataRoot, 'books.json');
const vendor = fileURLToPath(new URL('../extension/lib/vendor/pdfjs/', import.meta.url));
const pdfjs = await import(pathToFileURL(path.join(vendor, 'pdf.min.mjs')).href);
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(vendor, 'pdf.worker.min.mjs')).href;

// Alguns PDFs enchem os títulos do sumário com caracteres nulos.
const clean = (text) => String(text || '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
const CHAPTER = /^(?:chapter|cap[ií]tulo)\s+(\d+)\s*[.:|-]?\s*(.*)$/i;
const NUMBERED = /^(\d+)\s*[.|]?\s+(\S.*)$/;

/** Capítulos pelo sumário do PDF: "Chapter 3. Título", "3 Título", "3 | Título" ou "capítulo 3" seguido do título. */
async function chaptersFromOutline(doc) {
  const entries = [];
  const pageOf = async (dest) => {
    try {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      const ref = Array.isArray(target) ? target[0] : null;
      return ref == null ? 0 : (typeof ref === 'number' ? ref : await doc.getPageIndex(ref)) + 1;
    } catch {
      return 0;
    }
  };
  const walk = async (items, depth) => {
    for (const item of items || []) {
      entries.push({ title: clean(item.title), page: await pageOf(item.dest) });
      if (depth < 2) await walk(item.items, depth + 1);
    }
  };
  await walk(await doc.getOutline(), 1);
  const chapters = [];
  entries.forEach((entry, index) => {
    if (/^\d+\.\d/.test(entry.title)) return;
    const match = CHAPTER.exec(entry.title) || NUMBERED.exec(entry.title);
    if (!match || chapters.some((chapter) => chapter.n === match[1])) return;
    const next = entries[index + 1];
    const title = clean(match[2]) || (next && next.page === entry.page ? next.title : '');
    chapters.push({ n: match[1], title, page: entry.page });
  });
  return chapters;
}

const sentenceCase = (title) => clean(title).toLowerCase().replace(/^(\p{L}{2,4})(?=:)|^\p{L}/u, (start) => start.toUpperCase());

/**
 * Capítulos pelo texto das páginas, em ordem crescente: uma linha "Capítulo N" seguida do título (pode vir depois
 * de notas de rodapé) ou, no começo da página, uma linha só com o número seguida do título em maiúsculas.
 * known preenche os títulos que o sumário já deu.
 */
async function chaptersFromText(doc, known = []) {
  const chapters = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const { items } = await page.getTextContent();
    const head = items.map((item) => item.str + (item.hasEOL ? '\n' : '')).join('').trim().slice(0, 900);
    page.cleanup();
    // Página de sumário: lista vários capítulos de uma vez.
    if ((head.match(/(?:cap[ií]tulo|chapter)\s+\d+/gi) || []).length >= 3) continue;
    const last = Number(chapters[chapters.length - 1]?.n) || 0;
    // "Capítulo N" sozinho na linha (título na linha seguinte) ou "Chapter N. Título": texto corrido não entra.
    const named = /^(?:cap[ií]tulo|chapter)\s+(\d+)(?:[ \t]*$|\s*[.:][ \t]*([^\n]+)$)\n?([^\n]{0,90})/im.exec(head);
    const bare = /^(\d{1,2})\n(\p{Lu}[\p{Lu}\d :,?!/'’-]{3,}(?:\n\p{Lu}[\p{Lu}\d :,?!/'’-]{2,})?)\n/u.exec(head);
    let n = '';
    let title = '';
    if (named && Number(named[1]) > last && Number(named[1]) <= last + 4) [n, title] = [named[1], clean(named[2]) || clean(named[3])];
    else if (bare && Number(bare[1]) === last + 1) [n, title] = [bare[1], sentenceCase(bare[2])];
    else continue;
    chapters.push({ n, title: known.find((chapter) => chapter.n === n)?.title || title, page: number });
  }
  return chapters;
}

async function describe(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(booksDir, file))), useSystemFonts: true, verbosity: 0 }).promise;
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  let chapters = await chaptersFromOutline(doc);
  if (chapters.length < 3 || chapters.some((chapter) => !chapter.page)) {
    const fromText = await chaptersFromText(doc, chapters);
    if (fromText.length >= chapters.filter((chapter) => chapter.page).length) chapters = fromText;
  }
  const name = file.replace(/\.pdf$/i, '');
  return {
    id: name.slice(0, 40),
    file,
    title: clean(info?.Title) || name,
    author: clean(info?.Author),
    year: null,
    lang: 'en',
    pages: doc.numPages,
    chapters: chapters.filter((chapter) => chapter.page),
  };
}

const redo = process.argv[2] === '--refazer' ? process.argv[3] : '';
const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : { books: [] };
for (const file of fs.readdirSync(booksDir).filter((name) => /\.pdf$/i.test(name)).sort()) {
  const index = catalog.books.findIndex((book) => book.file === file);
  if (index >= 0 && file !== redo) continue;
  const book = await describe(file);
  if (index >= 0) catalog.books[index] = { ...catalog.books[index], pages: book.pages, chapters: book.chapters };
  else catalog.books.push(book);
  console.log(`${index >= 0 ? 'refeito' : 'novo'}: ${file} · ${book.pages} páginas · ${book.chapters.length} capítulos`);
}
const missing = catalog.books.filter((book) => !fs.existsSync(path.join(booksDir, book.file)));
for (const book of missing) console.warn(`aviso: ${book.file} está no catálogo, mas não em books/`);
fs.mkdirSync(path.dirname(catalogFile), { recursive: true });
fs.writeFileSync(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`${catalogFile}: ${catalog.books.length} livros`);
