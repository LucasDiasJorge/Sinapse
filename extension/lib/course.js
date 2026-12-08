// Curso interativo da aba Estudar: aulas em passos, cada passo com um capítulo (problema, técnica, solução…), o texto,
// o que mudou, os números e um diagrama que se transforma de um passo para o outro. Aqui fica a parte sem tela: os
// capítulos, o progresso de cada aula (que vai para o workspace e os backups, em meta.course) e a conferência das
// aulas, que os testes usam para pegar um passo com nó ou ligação que não existe.

/** Os capítulos de um passo: o rótulo e a cor (tone) da etiqueta. */
export const CHAPTERS = {
  contexto: { label: 'Contexto', tone: 'sand' },
  problema: { label: 'Problema', tone: 'red' },
  tecnica: { label: 'Técnica', tone: 'blue' },
  solucao: { label: 'Solução', tone: 'green' },
  tradeoff: { label: 'Trade-off', tone: 'amber' },
  insight: { label: 'Insight', tone: 'violet' },
  recap: { label: 'Resumo', tone: 'ink' },
};

/** Os quadros de destaque do texto. */
export const CALLOUTS = {
  insight: { label: 'Para guardar', icon: '💡' },
  dica: { label: 'Dica', icon: '👉' },
  alerta: { label: 'Cuidado', icon: '⚠️' },
  proxima: { label: 'Próxima aula', icon: '➜' },
};

export const LEVELS = { iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' };

/** O palco em que as cenas são escritas: x e y são o centro do nó. */
export const STAGE = { w: 760, h: 400 };
export const NODE_SIZE = { w: 132, h: 54 };

export const NODE_KINDS = ['user', 'phone', 'server', 'db', 'cache', 'queue', 'lb', 'worker', 'service', 'cdn', 'table', 'index', 'box', 'mail', 'disk'];

const MAX_LESSONS = 500;

/** O progresso de uma aula: o passo em que parou, o mais longe que chegou e quando terminou (0: não terminou). */
export function normalizeLessonProgress(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const int = (value) => Math.max(0, Math.floor(Number(value) || 0));
  const step = int(raw.step);
  return { step, seen: Math.max(step, int(raw.seen)), done: int(raw.done), updatedAt: int(raw.updatedAt) };
}

/** id da aula → progresso, sem entradas quebradas. */
export function normalizeCourseProgress(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw).slice(0, MAX_LESSONS)) {
    if (!/^[a-z0-9-]{1,60}$/.test(id)) continue;
    const progress = normalizeLessonProgress(value);
    if (progress) out[id] = progress;
  }
  return out;
}

/**
 * Junta o progresso de duas máquinas: o passo vem da edição mais recente; o mais longe que chegou e a conclusão
 * ficam com o maior (uma aula concluída numa máquina não volta a ficar pela metade por causa da outra).
 */
export function mergeCourseProgress(local, incoming) {
  const mine = normalizeCourseProgress(local);
  const theirs = normalizeCourseProgress(incoming);
  const out = { ...mine };
  for (const [id, other] of Object.entries(theirs)) {
    const current = out[id];
    if (!current) {
      out[id] = other;
      continue;
    }
    const newer = other.updatedAt > current.updatedAt ? other : current;
    const done = current.done && other.done ? Math.min(current.done, other.done) : current.done || other.done;
    out[id] = { step: newer.step, seen: Math.max(current.seen, other.seen), done, updatedAt: Math.max(current.updatedAt, other.updatedAt) };
  }
  return out;
}

/** O progresso depois de ir ao passo `step` de uma aula com `total` passos; chegar ao último conclui a aula. */
export function advanceProgress(current, step, total, now = Date.now()) {
  const before = normalizeLessonProgress(current) || { step: 0, seen: 0, done: 0, updatedAt: 0 };
  const last = Math.max(0, total - 1);
  const at = Math.min(Math.max(0, Math.floor(step) || 0), last);
  return { step: at, seen: Math.max(before.seen, at), done: before.done || (at >= last && total > 0 ? now : 0), updatedAt: now };
}

/** 'done', 'doing' ou 'new'. */
export function lessonState(progress) {
  if (progress?.done) return 'done';
  if (progress && (progress.seen > 0 || progress.step > 0)) return 'doing';
  return 'new';
}

/** A aula seguinte a `id` numa lista em ordem (as aulas de uma trilha), ou null. */
export function nextLesson(lessons, id) {
  const index = lessons.findIndex((lesson) => lesson.id === id);
  return index >= 0 ? lessons[index + 1] || null : null;
}

/**
 * Quantas aulas há e quantas foram concluídas, e por onde seguir: a aula em andamento mais recente, senão a primeira
 * ainda não feita. lessons em ordem. → { total, done, resume: { lesson, progress } | null }
 */
export function courseSummary(lessons, progress = {}) {
  const done = lessons.filter((lesson) => lessonState(progress[lesson.id]) === 'done').length;
  const doing = lessons.filter((lesson) => lessonState(progress[lesson.id]) === 'doing').sort((a, b) => progress[b.id].updatedAt - progress[a.id].updatedAt)[0];
  const fresh = lessons.find((lesson) => lessonState(progress[lesson.id]) === 'new');
  const pick = doing || fresh || null;
  return { total: lessons.length, done, resume: pick ? { lesson: pick, progress: progress[pick.id] || null } : null };
}

/**
 * Confere uma aula: devolve a lista de problemas (vazia se está tudo certo). Pega capítulo ou quadro desconhecido,
 * ligação para nó que não existe no passo, fluxo por ligação que não existe, objetivo apontando para fora da aula,
 * métrica sem declaração e pergunta sem a resposta certa entre as opções.
 */
export function validateLesson(lesson) {
  const problems = [];
  const where = (index) => `${lesson.id} · passo ${index + 1}`;
  if (!/^[a-z0-9-]+$/.test(lesson.id || '')) problems.push(`id inválido: ${lesson.id}`);
  if (!lesson.title) problems.push(`${lesson.id}: sem título`);
  if (!LEVELS[lesson.level]) problems.push(`${lesson.id}: nível desconhecido ${lesson.level}`);
  const steps = lesson.steps || [];
  if (steps.length < 2) problems.push(`${lesson.id}: precisa de pelo menos dois passos`);
  const metricKeys = new Set((lesson.metrics || []).map((m) => m.key));
  for (const goal of lesson.goals || []) {
    if (!(goal.step >= 0 && goal.step < steps.length)) problems.push(`${lesson.id}: objetivo "${goal.text}" aponta para o passo ${goal.step}`);
  }
  steps.forEach((step, index) => {
    if (!CHAPTERS[step.chapter]) problems.push(`${where(index)}: capítulo desconhecido ${step.chapter}`);
    if (!step.title || !step.short) problems.push(`${where(index)}: sem título ou rótulo curto`);
    if (!Array.isArray(step.body) || !step.body.length) problems.push(`${where(index)}: sem texto`);
    if (step.callout && !CALLOUTS[step.callout.kind]) problems.push(`${where(index)}: quadro desconhecido ${step.callout.kind}`);
    for (const key of Object.keys(step.metrics || {})) if (!metricKeys.has(key)) problems.push(`${where(index)}: métrica não declarada ${key}`);
    const nodes = step.scene?.nodes || {};
    const links = step.scene?.links || {};
    if (!step.scene || !Object.keys(nodes).length) problems.push(`${where(index)}: sem diagrama`);
    for (const [id, node] of Object.entries(nodes)) {
      if (!NODE_KINDS.includes(node.kind)) problems.push(`${where(index)}: nó ${id} de tipo desconhecido ${node.kind}`);
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) problems.push(`${where(index)}: nó ${id} sem posição`);
      else {
        const w = (node.w || NODE_SIZE.w) / 2;
        const h = (node.h || NODE_SIZE.h) / 2;
        if (node.x - w < 0 || node.x + w > STAGE.w || node.y - h < 0 || node.y + h > STAGE.h) problems.push(`${where(index)}: nó ${id} sai do palco (${STAGE.w} × ${STAGE.h})`);
      }
    }
    for (const [id, link] of Object.entries(links)) {
      if (!nodes[link.from] || !nodes[link.to]) problems.push(`${where(index)}: ligação ${id} entre nós que não existem (${link.from} → ${link.to})`);
    }
    for (const flow of step.scene?.flows || []) {
      if (!links[flow.link]) problems.push(`${where(index)}: fluxo pela ligação que não existe ${flow.link}`);
    }
    if (step.check) {
      const { options = [], answer } = step.check;
      if (!step.check.q || options.length < 2 || !(answer >= 0 && answer < options.length)) problems.push(`${where(index)}: pergunta incompleta`);
    }
  });
  return problems;
}

/**
 * Lê o arquivo de uma aula do workspace (docs/estudoteca/aulas/<área>/<id>.json). → { lesson } ou { error }. A aula
 * vem marcada com origin 'workspace' e o caminho; uma aula com problemas não abre (mostra o erro na trilha).
 */
export function parseLessonFile(text, path = '') {
  let lesson;
  try {
    lesson = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch (error) {
    return { error: `${path}: JSON inválido (${error.message})` };
  }
  if (!lesson || typeof lesson !== 'object' || Array.isArray(lesson)) return { error: `${path}: não é uma aula` };
  const problems = validateLesson(lesson);
  if (!lesson.area) problems.push(`${lesson.id}: sem área`);
  if (problems.length) return { error: `${path}: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? ` (+${problems.length - 3})` : ''}` };
  return { lesson: { ...lesson, origin: 'workspace', path } };
}
