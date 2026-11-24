import { DAY_MS, todayKey } from './util.js';

export const QUICK_MINUTES = 15;
export const FORGOTTEN_DAYS = 30;
export const STALLED_DAYS = 7;
// Nota da IA ao adicionar: só os conteúdos salvos neste intervalo (os antigos ficam para o "Priorizar com IA").
export const AUTO_SCORE_HOURS = 24;
// Depois de uma falha, a nota automática pausa; o motivo fica em chrome.storage.session, nesta chave.
export const AUTO_SCORE_PAUSE_MS = 10 * 60 * 1000;
export const AUTO_SCORE_FAILED_KEY = 'ai-autoscore-failed';

export const isActive = (item) => item.status !== 'discarded';
export const isReviewDue = (item, now = Date.now()) => item.status === 'done' && !!item.review?.nextAt && item.review.nextAt <= now;
export const isQuick = (item) => item.status !== 'done' && isActive(item) && !!item.estimatedMinutes && item.estimatedMinutes <= QUICK_MINUTES;
export const isForgotten = (item, now = Date.now()) => item.status === 'todo' && !item.openedAt && now - item.createdAt > FORGOTTEN_DAYS * DAY_MS;
/** Para dias cansados: o que você associou (⚡) ou o que é curto e ainda não foi estudado. */
export const isTiredItem = (item) => (item.tired ? isActive(item) : isQuick(item));

/** Materiais marcados com ⚡ (inclui o "Resumo IA" do item quando marcado). Flashcards ficam de fora: veja dueCards. */
export function tiredMaterials(items) {
  const out = [];
  for (const item of items) {
    if (!isActive(item)) continue;
    for (const material of item.materials) if (material.tired && material.kind !== 'flashcards') out.push({ item, material });
    if (item.summaryTired && item.summary.trim()) {
      out.push({ item, material: { id: `own-summary:${item.id}`, kind: 'summary', title: 'Resumo IA', text: item.summary, origin: 'ai', tired: true, own: true } });
    }
  }
  return out;
}

export function stalledDays(item, now = Date.now()) {
  if (item.status !== 'doing') return 0;
  const last = Math.max(item.openedAt || 0, item.studiedAt || 0, item.createdAt || 0);
  return Math.floor((now - last) / DAY_MS);
}

const sameGoal = (a, b) => String(a || '').trim().replace(/\s+/g, ' ') === String(b || '').trim().replace(/\s+/g, ' ');

/** Nota da IA (0 a 10) válida para o objetivo atual; null se não houver ou se foi dada para outro objetivo. */
export function aiScore(item, settings) {
  const ai = item.aiPriority;
  if (!ai) return null;
  // A nota do roadmap é a importância do conhecimento: vale para qualquer objetivo até a IA dar a dela.
  if (ai.source === 'roadmap') return ai.score;
  return !settings?.mainGoal?.trim() || sameGoal(ai.goal, settings.mainGoal) ? ai.score : null;
}

/** Qual nota fica ao juntar duas versões do item: a da IA vence a inicial do roadmap; entre iguais, a mais recente. */
export function newerPriority(local, incoming) {
  const rank = (ai) => (!ai ? 0 : ai.source === 'roadmap' ? 1 : 2);
  if (rank(incoming) !== rank(local)) return rank(incoming) > rank(local) ? incoming : local;
  return (incoming?.at || 0) > (local?.at || 0) ? incoming : local;
}

/** Pede a nota da IA ao adicionar: ainda sem nota, fora dos descartáveis e salvo há menos de AUTO_SCORE_HOURS. */
export const needsAutoScore = (item, now = Date.now()) => !item.aiPriority && item.status !== 'discarded' && now - item.createdAt < AUTO_SCORE_HOURS * 3_600_000;

/** Pontua o que estudar a seguir e explica o porquê (motivos exibidos nos cartões). */
export function priority(item, settings, now = Date.now()) {
  if (!isActive(item)) return { score: -100, reasons: [] };
  let score = 0;
  const reasons = [];
  if (isReviewDue(item, now)) {
    score += 60;
    reasons.push('Revisão pendente');
  } else if (item.status === 'done') {
    return { score: -50, reasons: [] };
  }
  if (item.important) {
    score += 50;
    reasons.push('Importante');
  }
  if (item.status === 'doing') {
    score += 30;
    reasons.push('Em andamento');
  }
  if (settings?.focusCategories?.includes(item.category)) {
    score += 25;
    reasons.push('Foco do momento');
  }
  // 5 é neutro: de -30 (nota 0) a +30 (nota 10), no peso de "Em andamento".
  const ai = aiScore(item, settings);
  if (ai != null) {
    score += (ai - 5) * 6;
    if (ai >= 7) reasons.push(`🎯 IA ${ai}/10`);
  }
  if (item.progress?.percent > 0 && item.progress.percent < 100) score += item.progress.percent / 10;
  if (isQuick(item)) {
    score += 8;
    reasons.push('Rápido');
  }
  score += Math.min(10, (now - item.createdAt) / (7 * DAY_MS));
  return { score, reasons };
}

export function sortByPriority(items, settings, now = Date.now()) {
  return items
    .map((item) => ({ item, ...priority(item, settings, now) }))
    .sort((a, b) => b.score - a.score);
}

export function nextReview(item, settings, now = Date.now()) {
  const intervals = settings?.reviewIntervals?.length ? settings.reviewIntervals : [3, 7, 21, 60];
  const stage = item.review ? item.review.stage + 1 : 0;
  return stage < intervals.length ? { stage, nextAt: now + intervals[stage] * DAY_MS } : null;
}

/** Aplica a troca de status com seus efeitos: data de estudo, progresso e agenda de revisão. */
export function withStatus(item, status, settings, now = Date.now()) {
  const next = { ...item, status };
  if (status === 'done' && item.status !== 'done') {
    next.studiedAt = now;
    next.progress = { ...item.progress, percent: 100 };
    next.review = settings?.reviewEnabled ? nextReview({ ...item, review: null }, settings, now) : null;
  }
  if (status !== 'done') next.review = null;
  return next;
}

export const hasProgress = (item) =>
  item.status === 'doing' || item.status === 'done' || item.lessons.some((l) => l.done) || Object.values(item.progress).some((v) => v > 0);

/** Zera o progresso para estudar do começo; notas, destaques, materiais e flashcards ficam. Descartáveis continuam descartáveis. */
export function withProgressReset(item, settings) {
  const next = { ...item, progress: { percent: 0, position: 0, scroll: 0, page: 0 }, lessons: item.lessons.map((l) => ({ ...l, done: false })) };
  return item.status === 'discarded' ? next : withStatus(next, 'todo', settings);
}

export function studySecondsLastDays(studyLog, days = 7, now = new Date()) {
  let total = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    total += Number(studyLog?.[todayKey(d)]) || 0;
  }
  return total;
}
