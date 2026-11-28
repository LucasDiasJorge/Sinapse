// Anotações rápidas, ditadas ou digitadas na janela do atalho global (note/note.html). Cada uma guarda o texto
// transcrito, a área da biblioteca a que pertence (sugerida pelo mesmo classificador dos estudos) e as respostas que
// o Claude ou o ChatGPT deram a ela (✨ Perguntar à IA, na aba Anotações).
import { AI_PROVIDERS } from './ai.js';
import { classify } from './classifier.js';
import { FALLBACK_CATEGORY } from './taxonomy.js';
import { normalizeText, uid, uniqueStrings } from './util.js';

export const MAX_NOTE_CHARS = 20000;
export const MAX_REPLY_CHARS = 40000;
export const MAX_QUESTION_CHARS = 2000;
export const MAX_REPLIES = 30;
export const NOTE_SOURCES = { voice: { label: 'ditada', icon: '🎙' }, typed: { label: 'digitada', icon: '⌨' } };

/** Uma resposta da IA à anotação: quem respondeu, a pergunta feita junto (se houve) e o texto, em Markdown. */
function normalizeReply(raw, index, fallbackAt) {
  const text = String(raw?.text || '').trim().slice(0, MAX_REPLY_CHARS);
  if (!text) return null;
  const createdAt = Number(raw.createdAt) || fallbackAt;
  return {
    id: String(raw.id || `rep_${createdAt.toString(36)}_${index}`),
    provider: Object.hasOwn(AI_PROVIDERS, raw.provider) ? raw.provider : '',
    question: String(raw.question || '').trim().slice(0, MAX_QUESTION_CHARS),
    text,
    createdAt,
  };
}

export function normalizeNote(raw = {}) {
  const createdAt = Number(raw.createdAt) || Date.now();
  const updatedAt = Number(raw.updatedAt) || createdAt;
  return {
    id: String(raw.id || uid('nte')),
    text: String(raw.text || '').slice(0, MAX_NOTE_CHARS),
    category: String(raw.category || FALLBACK_CATEGORY),
    categorySource: raw.categorySource === 'user' ? 'user' : 'auto',
    subcategories: uniqueStrings(raw.subcategories).slice(0, 12),
    source: raw.source === 'typed' ? 'typed' : 'voice',
    lang: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(String(raw.lang)) ? String(raw.lang) : 'pt-BR',
    // Da mais antiga para a mais recente; passando do limite, saem as mais antigas.
    replies: (Array.isArray(raw.replies) ? raw.replies : [])
      .map((reply, index) => normalizeReply(reply, index, updatedAt))
      .filter(Boolean)
      .slice(-MAX_REPLIES),
    createdAt,
    updatedAt,
  };
}

/** Área e subcategorias pelo texto (a 1ª linha pesa como título). Categoria escolhida pela pessoa não muda. */
export function categorizeNote(note, meta) {
  if (note.categorySource === 'user') return note;
  const text = note.text.trim();
  const { category, subcategories } = classify({ title: text.split('\n')[0], content: text }, meta.categories, meta.hints);
  return { ...note, category, subcategories };
}

/**
 * Junta um trecho reconhecido ao texto: espaço entre os trechos e maiúscula no começo de frase
 * (início do texto, depois de . ! ? … : ou de quebra de linha).
 */
export function appendSpeech(text, chunk) {
  const piece = String(chunk || '').trim();
  const base = String(text || '');
  if (!piece) return base;
  const sentence = !base.trim() || /[.!?…:]\s*$/.test(base) || /\n\s*$/.test(base);
  const cased = sentence ? piece.charAt(0).toLocaleUpperCase('pt-BR') + piece.slice(1) : piece;
  return !base || /\s$/.test(base) ? base + cased : `${base} ${cased}`;
}

/** Anotações que têm todas as palavras da busca no texto, na área, nas subcategorias ou nas respostas da IA. */
export function searchNotes(notes, query, categoryName = () => '') {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return notes;
  return notes.filter((note) => {
    const replies = note.replies.map((reply) => `${reply.question} ${reply.text}`).join(' ');
    const hay = normalizeText(`${note.text} ${categoryName(note.category)} ${note.subcategories.join(' ')} ${replies}`);
    return words.every((word) => hay.includes(word));
  });
}

/** Grupos por área, na ordem das áreas da biblioteca; dentro de cada grupo, a mais recente primeiro. */
export function groupNotes(notes, categories) {
  const known = new Set(categories.map((c) => c.id));
  const byCategory = new Map();
  for (const note of notes) {
    const id = known.has(note.category) ? note.category : FALLBACK_CATEGORY;
    if (!byCategory.has(id)) byCategory.set(id, []);
    byCategory.get(id).push(note);
  }
  return categories
    .filter((c) => byCategory.has(c.id))
    .map((category) => ({ category, notes: byCategory.get(category.id).sort((a, b) => b.createdAt - a.createdAt) }));
}
