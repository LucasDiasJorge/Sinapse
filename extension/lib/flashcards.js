import { uid, DAY_MS, normalizeText } from './util.js';
import { MAX_BOX } from './db.js';

/** Dias até a próxima revisão por caixa (Leitner): acertar sobe uma caixa; errar volta para a 0. */
export const BOX_DAYS = [0, 1, 3, 7, 14, 30, 60];
export const SESSION_SIZE = 20;
const AGAIN_DELAY_MS = 10 * 60 * 1000;
const HEADER = /^(front|frente|question|pergunta|termo|term|q|p|card)$/i;

function finalize(pairs) {
  const seen = new Set();
  const cards = [];
  for (const pair of pairs) {
    const q = String(pair.q ?? '').replace(/\*\*/g, '').trim();
    const a = String(pair.a ?? '').replace(/^\*\*|\*\*$/g, '').trim();
    const key = normalizeText(q);
    if (!q || !a || seen.has(key)) continue;
    seen.add(key);
    cards.push({ id: uid('fc'), q, a, box: 0, due: 0, reviewedAt: 0 });
  }
  return cards;
}

function parseJson(raw) {
  try {
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : data.cards || data.flashcards || [];
    return list.map((c) => ({ q: c.q ?? c.question ?? c.front ?? c.pergunta ?? c.term, a: c.a ?? c.answer ?? c.back ?? c.resposta ?? c.definition }));
  } catch {
    return [];
  }
}

const QUESTION = /^(?:\d+[.)]\s*)?(?:\*\*)?(?:P|Q|Pergunta|Question|Frente|Front)(?:\*\*)?\s*[:：—–-]\s*(?:\*\*)?\s*(.*)$/i;
const ANSWER = /^(?:\*\*)?(?:R|A|Resposta|Answer|Verso|Back)(?:\*\*)?\s*[:：—–-]\s*(?:\*\*)?\s*(.*)$/i;

function parseLabeled(raw) {
  const pairs = [];
  let current = null;
  let field = null;
  for (const line of raw.split('\n')) {
    const q = line.trim().match(QUESTION);
    const a = line.trim().match(ANSWER);
    if (q) {
      current = { q: q[1], a: '' };
      pairs.push(current);
      field = 'q';
    } else if (a && current) {
      current.a = a[1];
      field = 'a';
    } else if (current && field && line.trim()) {
      current[field] = `${current[field]}\n${line.trim()}`;
    }
  }
  return pairs.filter((p) => p.a);
}

function parseMarkdownTable(raw) {
  const rows = raw.split('\n').filter((l) => l.trim().startsWith('|'));
  if (rows.length < 3 || !/^\s*\|?\s*:?-{2,}/.test(rows[1])) return [];
  return rows.slice(2).map((row) => {
    const cells = row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    return { q: cells[0], a: cells[1] };
  });
}

/** CSV com aspas (RFC 4180), separado por vírgula, ponto e vírgula ou tabulação. */
export function parseCsv(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function parseDelimited(raw) {
  const lines = raw.split('\n').filter((l) => l.trim());
  if (lines.some((l) => l.includes(' :: '))) return lines.map((l) => l.split(' :: ')).map(([q, ...rest]) => ({ q, a: rest.join(' :: ') }));
  const first = lines[0] || '';
  const delimiter = first.includes('\t') ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = parseCsv(raw, delimiter).filter((r) => r.length >= 2);
  if (rows.length && HEADER.test(rows[0][0].trim())) rows.shift();
  return rows.map((r) => ({ q: r[0], a: r.slice(1).join(delimiter === '\t' ? ' ' : ', ').trim() }));
}

/** Lê flashcards: CSV baixado do Gemini Notebook, "P:/R:", "pergunta :: resposta", tabela Markdown, TSV do Anki ou JSON. */
export function parseFlashcards(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return [];
  for (const parse of [(t) => (/^[[{]/.test(t) ? parseJson(t) : []), parseLabeled, parseMarkdownTable, parseDelimited]) {
    const cards = finalize(parse(raw));
    if (cards.length) return cards;
  }
  return [];
}

export const isDue = (card, now = Date.now()) => !card.due || card.due <= now;

/** grade: 'again' (errei), 'hard' (difícil) ou 'good' (acertei). */
export function gradeCard(card, grade, now = Date.now()) {
  if (grade === 'again') return { ...card, box: 0, due: now + AGAIN_DELAY_MS, reviewedAt: now };
  if (grade === 'hard') return { ...card, box: Math.max(1, card.box), due: now + DAY_MS, reviewedAt: now };
  const box = Math.min(MAX_BOX, card.box + 1);
  return { ...card, box, due: now + BOX_DAYS[box] * DAY_MS, reviewedAt: now };
}

export const decksOf = (item) => item.materials.filter((m) => m.kind === 'flashcards');

/** Cartões de um baralho atualizado com o progresso dos antigos de mesma pergunta: id, caixa, vencimento e revisão. */
export function keepProgress(previous, next) {
  const key = (card) => String(card.q || '').trim().toLowerCase();
  const progress = new Map(previous.map((card) => [key(card), card]));
  return next.map((card) => {
    const old = progress.get(key(card));
    return old ? { ...card, id: old.id, box: old.box, due: old.due, reviewedAt: old.reviewedAt } : card;
  });
}

/**
 * Cartões vencidos de todos os itens ativos (ou de um item/baralho). Os já revisados vêm antes dos novos, para a
 * revisão não esperar atrás de centenas de cartões novos; em cada grupo, pela ordem de vencimento.
 */
export function dueCards(items, { now = Date.now(), itemId = '', deckId = '', all = false, tiredOnly = false } = {}) {
  const out = [];
  for (const item of items) {
    if (item.status === 'discarded' || (itemId && item.id !== itemId)) continue;
    for (const deck of decksOf(item)) {
      if ((deckId && deck.id !== deckId) || (tiredOnly && !deck.tired)) continue;
      for (const card of deck.cards) if (all || isDue(card, now)) out.push({ itemId: item.id, deckId: deck.id, card });
    }
  }
  return out.sort((a, b) => Number(!a.card.reviewedAt) - Number(!b.card.reviewedAt) || (a.card.due || 0) - (b.card.due || 0));
}

export const reviewMinutes = (count) => Math.max(1, Math.round(count * 0.4));
