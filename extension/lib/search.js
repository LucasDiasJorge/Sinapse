// Busca em tudo: o texto dos estudos (artigo, PDF, transcrição), as notas e destaques deles, as anotações, as aulas e as
// tarefas dos projetos, num índice em memória. Cada documento guarda o texto como foi escrito (para o trecho mostrado) e
// a versão sem acento e minúscula (para a busca). Tudo aqui é puro; quem monta os documentos é o app (palette.js).
import { normalizeText } from './util.js';

const ENTITIES = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

/** HTML → texto corrido (sem tags, com as entidades comuns). */
export function htmlToText(value) {
  return String(value || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (m) => ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();
}

/** Markdown → texto: [[id|rótulo]] e [texto](url) viram só o texto, sem URLs soltas, ênfases e títulos. */
export function markdownToText(value) {
  return String(value || '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** O texto de um conteúdo guardado: transcrição, páginas do PDF e artigo, o que houver. */
export function contentToText(content) {
  const c = content?.content || content || {};
  const parts = [];
  if (c.transcript?.segments?.length) parts.push(c.transcript.segments.map((s) => s.t).join(' '));
  if (c.pdfText?.pages?.length) parts.push(c.pdfText.pages.join(' '));
  if (c.article?.html) parts.push(htmlToText(c.article.html));
  else if (c.article?.text) parts.push(String(c.article.text));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Um documento do índice. kind: 'content' | 'study' | 'note' | 'lesson' | 'task'; ref: o que abrir.
 * A versão normalizada tem o mesmo tamanho do texto (NFC, um acento a menos por letra), então a posição achada nela
 * serve para cortar o trecho no texto original; se não tiver (raro), o trecho sai da normalizada.
 */
export function makeDoc({ kind, id, title, text, ref }) {
  const raw = String(text || '').normalize('NFC');
  const norm = normalizeText(raw);
  return { kind, id, title: String(title || ''), raw: norm.length === raw.length ? raw : norm, norm, ref };
}

/** As palavras da busca (sem acento, minúsculas), sem repetição. */
export const queryWords = (query) => [...new Set(normalizeText(query).split(/\s+/).filter(Boolean))];

function count(text, word, max = 50) {
  let n = 0;
  for (let at = text.indexOf(word); at >= 0 && n < max; at = text.indexOf(word, at + word.length)) n += 1;
  return n;
}

/** O trecho em volta da posição, com reticências quando corta. */
export function snippetAt(raw, at, length, radius = 70) {
  const start = Math.max(0, at - radius);
  const end = Math.min(raw.length, at + length + radius);
  let out = raw.slice(start, end);
  if (start > 0) out = `…${out.replace(/^\S*\s/, '')}`;
  if (end < raw.length) out = `${out.replace(/\s\S*$/, '')}…`;
  return out.trim();
}

/**
 * Procura a busca nos documentos: todas as palavras precisam aparecer (no título ou no texto). Pontua a frase inteira
 * mais que as palavras soltas e o título mais que o texto. → [{ doc, score, snippet }], do melhor ao pior.
 */
export function searchDocs(docs, query, { limit = 30, minLength = 2 } = {}) {
  const phrase = normalizeText(query).replace(/\s+/g, ' ').trim();
  const words = queryWords(query);
  if (phrase.length < minLength || !words.length) return [];
  const out = [];
  for (const doc of docs) {
    const title = normalizeText(doc.title);
    if (!words.every((word) => doc.norm.includes(word) || title.includes(word))) continue;
    const inText = doc.norm.indexOf(phrase);
    let score = (title.includes(phrase) ? 20 : 0) + words.filter((word) => title.includes(word)).length * 4;
    score += Math.min(10, count(doc.norm, phrase)) * 3 + words.reduce((total, word) => total + Math.min(5, count(doc.norm, word)), 0);
    const at = inText >= 0 ? inText : doc.norm.indexOf(words[0]);
    const snippet = at >= 0 ? snippetAt(doc.raw, at, inText >= 0 ? phrase.length : words[0].length) : '';
    out.push({ doc, score, snippet });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
