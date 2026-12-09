// 🧠 Perguntar aos seus dados: "o que eu sei sobre X?" responde com os seus próprios trechos (notas e destaques dos
// estudos, anotações, aulas e, por último, o texto do material salvo), e o tempo de cada área comparado ao que o
// objetivo pede. A busca é por palavras (sem acento, com plural e prefixo), sem IA nem embeddings: roda local e na
// hora. Tudo aqui é puro; quem monta os documentos é o app (deep-search.js e views/knowledge.js).
import { normalizeText } from './util.js';
import { snippetAt } from './search.js';

const STOPWORDS = new Set(
  'a o as os um uma uns umas de da do das dos em na no nas nos num numa por pra para pelo pela pelos pelas com sem e ou que qual quais quando como onde porque por que se ser ter eu me meu minha meus minhas voce sei sabe sobre isso esse essa este esta isto aquilo ao aos ja mais menos muito pouco nao sim tem foi era sao estou the of and to in is what how'.split(' '),
);
const PREFIX = /^\s*(o\s+que\s+(eu\s+)?(ja\s+)?(sei|aprendi|estudei|anotei)\s+(sobre|de|do|da|dos|das)\s+|(o\s+que\s+e|como\s+funciona)\s+)/;

/** Os termos da pergunta: sem o "o que eu sei sobre", sem palavras vazias e sem plural. */
export function questionTerms(question) {
  const text = normalizeText(question).replace(/[?!.,;:()"'“”]/g, ' ').replace(PREFIX, '');
  const out = [];
  for (const word of text.split(/\s+/)) {
    if (word.length < 2 || STOPWORDS.has(word)) continue;
    const stem = stemOf(word);
    if (!out.includes(stem)) out.push(stem);
  }
  return out;
}

/** Raiz simples: tira o plural (caches → cache, transações → transaca, índices → indice). */
export function stemOf(word) {
  if (word.length <= 4) return word;
  if (word.endsWith('oes') || word.endsWith('aes')) return word.slice(0, -3);
  if (word.endsWith('ns')) return `${word.slice(0, -2)}m`;
  if (word.endsWith('is') && word.length > 5) return word.slice(0, -2);
  if (word.endsWith('es') && /[rsz]es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

// O termo vale no começo de uma palavra (cache acha caches e cacheamento, mas não "mecache").
const termRegex = (term) => new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');

function hits(text, regex, max = 30) {
  regex.lastIndex = 0;
  let n = 0;
  while (n < max && regex.exec(text)) n += 1;
  return n;
}

/** Peso de cada tipo: o que você escreveu ou marcou vale mais que o texto do material. */
export const KIND_WEIGHT = { note: 1.4, study: 1.3, lesson: 1.1, task: 0.8, content: 0.6 };

/**
 * Os melhores trechos de um documento: as frases com mais termos diferentes, sem repetir a mesma região.
 * → [{ text, terms }] (até max)
 */
export function passages(doc, regexes, { max = 2, radius = 110 } = {}) {
  const found = [];
  regexes.forEach((regex, index) => {
    regex.lastIndex = 0;
    let match;
    let n = 0;
    while ((match = regex.exec(doc.norm)) && n < 40) {
      found.push({ at: match.index + match[1].length, term: index });
      n += 1;
    }
  });
  if (!found.length) return [];
  found.sort((a, b) => a.at - b.at);
  // Janela em volta de cada ocorrência: quantos termos diferentes cabem nela.
  const windows = found.map(({ at }) => {
    const terms = new Set(found.filter((f) => Math.abs(f.at - at) <= radius).map((f) => f.term));
    return { at, terms: terms.size };
  });
  windows.sort((a, b) => b.terms - a.terms || a.at - b.at);
  const out = [];
  for (const w of windows) {
    if (out.some((o) => Math.abs(o.at - w.at) < radius * 2)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out.sort((a, b) => a.at - b.at).map((w) => ({ text: snippetAt(doc.raw, w.at, 0, radius), terms: w.terms }));
}

/**
 * "O que eu sei sobre X?": os documentos que falam dos termos, do mais ao menos relevante. Não exige todas as palavras:
 * basta a maior parte delas (com uma ou duas, todas). → { terms, results: [{ doc, score, coverage, passages }] }
 */
export function askMyData(docs, question, { limit = 30, perDoc = 2 } = {}) {
  const terms = questionTerms(question);
  if (!terms.length) return { terms, results: [] };
  const regexes = terms.map(termRegex);
  const need = terms.length <= 2 ? terms.length : Math.ceil(terms.length * 0.6);
  const results = [];
  for (const doc of docs) {
    const title = normalizeText(doc.title);
    let covered = 0;
    let freq = 0;
    let inTitle = 0;
    regexes.forEach((regex) => {
      const t = hits(title, regex, 3);
      const n = hits(doc.norm, regex);
      if (t || n) covered += 1;
      if (t) inTitle += 1;
      freq += Math.min(8, n);
    });
    if (covered < need) continue;
    const coverage = covered / terms.length;
    const score = (coverage * coverage * 20 + inTitle * 6 + Math.log2(1 + freq) * 3) * (KIND_WEIGHT[doc.kind] || 1);
    results.push({ doc, score, coverage, passages: passages(doc, regexes, { max: perDoc }) });
  }
  results.sort((a, b) => b.score - a.score);
  return { terms, results: results.slice(0, limit) };
}

/** Marca os termos num trecho já escapado para HTML (o começo das palavras). */
export function markTerms(escaped, terms) {
  if (!terms.length) return escaped;
  // Casa ignorando acento: troca cada letra por uma classe com as variantes acentuadas.
  const variants = { a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç', n: 'nñ' };
  const pattern = terms
    .map((term) => [...term].map((ch) => (variants[ch] ? `[${variants[ch]}${variants[ch].toUpperCase()}]` : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join(''))
    .join('|');
  return escaped.replace(new RegExp(`(^|[^\\p{L}\\p{N}&#;])(${pattern})`, 'giu'), '$1<mark>$2</mark>');
}

// ---------- tempo por área ----------

/**
 * Para onde vai o seu tempo, área por área, comparado ao objetivo.
 * - foco: o tempo dos focos em cada estudo (item.timeSpentSec), pela categoria do estudo;
 * - aulas: a duração das aulas concluídas e a fração lida das que estão em andamento (lesson.minutes);
 * - objetivo: quanto da trilha do objetivo (plano/trilha.json) é de cada área, em minutos de aula.
 * → [{ id, seconds, focusSeconds, lessonSeconds, share, goalShare, goalLessons, gap }], do maior tempo ao menor
 *   (share e goalShare de 0 a 1; gap = goalShare − share: positivo é área que o objetivo pede e está ficando para trás).
 */
export function areaTime({ items = [], lessons = [], progress = {}, trail = null }) {
  const rows = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, { id, focusSeconds: 0, lessonSeconds: 0, goalSeconds: 0, goalLessons: 0 });
    return rows.get(id);
  };
  for (const item of items) {
    if (item.status === 'discarded' || !(item.timeSpentSec > 0)) continue;
    row(item.category || 'outros').focusSeconds += item.timeSpentSec;
  }
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  for (const lesson of lessons) {
    const p = progress[lesson.id];
    if (!p) continue;
    const steps = lesson.steps?.length || 1;
    const fraction = p.done > 0 ? 1 : Math.min(1, (Math.max(p.seen || 0, p.step || 0) + 1) / steps) * (p.seen || p.step ? 1 : 0);
    if (fraction > 0) row(lesson.area || 'outros').lessonSeconds += Math.round(fraction * (Number(lesson.minutes) || 8) * 60);
  }
  for (const id of trail?.lessons || []) {
    const lesson = byId.get(id);
    if (!lesson) continue;
    const r = row(lesson.area || 'outros');
    r.goalSeconds += (Number(lesson.minutes) || 8) * 60;
    r.goalLessons += 1;
  }
  const list = [...rows.values()].map((r) => ({ ...r, seconds: r.focusSeconds + r.lessonSeconds }));
  const total = list.reduce((sum, r) => sum + r.seconds, 0);
  const goalTotal = list.reduce((sum, r) => sum + r.goalSeconds, 0);
  return list
    .map(({ goalSeconds, ...r }) => {
      const share = total ? r.seconds / total : 0;
      const goalShare = goalTotal ? goalSeconds / goalTotal : 0;
      return { ...r, share, goalShare, gap: goalShare - share };
    })
    .filter((r) => r.seconds > 0 || r.goalShare > 0)
    .sort((a, b) => b.seconds - a.seconds || b.goalShare - a.goalShare);
}
