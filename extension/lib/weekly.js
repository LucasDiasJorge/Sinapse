// 📅 Revisão semanal: os números da semana (foco, dias com foco, estudos concluídos e salvos, anotações, cartões
// revisados, projetos que andaram e commits), a reflexão (o que foi bem, o que travou, o que muda) e as 3 prioridades da
// semana seguinte. As semanas vão de segunda a domingo, no fuso deste computador. Funções puras.
import { todayKey } from './util.js';

export const MAX_PRIORITIES = 3;
const MAX_TEXT = 2000;
const MAX_REVIEWS = 260;

/** A segunda-feira da semana de date, como 'AAAA-MM-DD'. */
export function weekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return todayKey(d);
}

const parse = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** A semana n semanas depois (ou antes, com n negativo) de start. */
export function shiftWeek(start, n) {
  const d = parse(start);
  d.setDate(d.getDate() + n * 7);
  return todayKey(d);
}

/** Os 7 dias da semana, de segunda a domingo: ['AAAA-MM-DD', …]. */
export function weekDays(start) {
  const d = parse(start);
  return Array.from({ length: 7 }, (_, i) => todayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i)));
}

/** O intervalo da semana em ms: [início da segunda, início da segunda seguinte). */
export function weekRange(start) {
  const from = parse(start).getTime();
  const next = parse(shiftWeek(start, 1)).getTime();
  return [from, next];
}

/**
 * Os números da semana. items, notes, projects: as listas da biblioteca; studyLog: dia → segundos de foco;
 * contributions: dia → contribuições no GitHub (ou null, sem o quadro). → { days: [{ key, seconds, commits }],
 * focusSeconds, activeDays, studied, added, notes, cards, projects, commits }.
 */
export function weekSummary(start, { items = [], notes = [], projects = [], studyLog = {}, contributions = null }) {
  const [from, to] = weekRange(start);
  const inWeek = (ms) => Number(ms) >= from && Number(ms) < to;
  const days = weekDays(start).map((key) => ({ key, seconds: Math.max(0, Number(studyLog[key]) || 0), commits: contributions ? Number(contributions[key]) || 0 : null }));
  const cards = items.reduce((n, it) => n + (it.materials || []).reduce((m, mat) => m + (mat.cards || []).filter((c) => inWeek(c.reviewedAt)).length, 0), 0);
  return {
    days,
    focusSeconds: days.reduce((n, d) => n + d.seconds, 0),
    activeDays: days.filter((d) => d.seconds >= 60).length,
    studied: items.filter((it) => it.status === 'done' && inWeek(it.studiedAt)).sort((a, b) => b.studiedAt - a.studiedAt),
    added: items.filter((it) => inWeek(it.createdAt)).length,
    notes: notes.filter((n) => inWeek(n.createdAt)).length,
    cards,
    projects: projects.filter((p) => inWeek(p.updatedAt)).sort((a, b) => b.updatedAt - a.updatedAt),
    commits: contributions ? days.reduce((n, d) => n + d.commits, 0) : null,
  };
}

const text = (value) => String(value || '').slice(0, MAX_TEXT);

/** Uma revisão guardada: { week, wentWell, blocked, change, priorities: [itemId], doneAt, updatedAt }. null sem semana. */
export function normalizeWeeklyReview(raw) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(String(raw.week))) return null;
  return {
    week: raw.week,
    wentWell: text(raw.wentWell),
    blocked: text(raw.blocked),
    change: text(raw.change),
    priorities: [...new Set((Array.isArray(raw.priorities) ? raw.priorities : []).map(String).filter(Boolean))].slice(0, MAX_PRIORITIES),
    doneAt: Number(raw.doneAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

/** As revisões das duas máquinas: uma por semana, a editada por último; da mais recente para a mais antiga. */
export function mergeWeeklyReviews(local = [], incoming = []) {
  const byWeek = new Map();
  for (const raw of [...(Array.isArray(local) ? local : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    const review = normalizeWeeklyReview(raw);
    if (!review) continue;
    const current = byWeek.get(review.week);
    if (!current || review.updatedAt > current.updatedAt) byWeek.set(review.week, review);
  }
  return [...byWeek.values()].sort((a, b) => b.week.localeCompare(a.week)).slice(0, MAX_REVIEWS);
}

/**
 * O lembrete do Painel: de sexta a domingo, a semana atual; na segunda, a anterior. → a semana a revisar, ou null se
 * ela já foi revisada (ou fora desses dias).
 */
export function reviewDue(reviews, now = new Date()) {
  const day = now.getDay();
  if (![5, 6, 0, 1].includes(day)) return null;
  const week = day === 1 ? shiftWeek(weekStart(now), -1) : weekStart(now);
  return reviews.some((r) => r.week === week && r.doneAt) ? null : week;
}

/** As prioridades em vigor: as da última revisão concluída da semana atual ou da anterior. → { week, priorities } ou null. */
export function currentPriorities(reviews, now = new Date()) {
  const thisWeek = weekStart(now);
  const lastWeek = shiftWeek(thisWeek, -1);
  const review = reviews.find((r) => r.doneAt && r.priorities.length && (r.week === thisWeek || r.week === lastWeek));
  return review ? { week: review.week, priorities: review.priorities } : null;
}

/** "24/11 a 30/11". */
export function weekLabel(start) {
  const [first, last] = [parse(start), parse(weekDays(start)[6])];
  const fmt = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${fmt(first)} a ${fmt(last)}`;
}

export const hoursText = (seconds) => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`;
};

