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

/** Como a aula abre: em passos (diagrama animado ao lado do texto) ou como artigo (tudo numa página que rola). */
export const LAYOUTS = ['passos', 'artigo'];

export const LEVELS = { iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' };

/** O palco em que as cenas são escritas: x e y são o centro do nó. */
export const STAGE = { w: 760, h: 400 };
export const NODE_SIZE = { w: 132, h: 54 };

export const NODE_KINDS = ['user', 'phone', 'server', 'db', 'cache', 'queue', 'lb', 'worker', 'service', 'cdn', 'table', 'index', 'box', 'mail', 'disk'];

const MAX_LESSONS = 500;

/**
 * O progresso de uma aula: o passo em que parou, o mais longe que chegou e quando terminou (0: não terminou).
 * resetAt (só quando houve): quando a pessoa recomeçou a aula; o que foi feito antes dele não volta na mesclagem.
 */
export function normalizeLessonProgress(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const int = (value) => Math.max(0, Math.floor(Number(value) || 0));
  const step = int(raw.step);
  const out = { step, seen: Math.max(step, int(raw.seen)), done: int(raw.done), updatedAt: int(raw.updatedAt) };
  if (int(raw.resetAt)) out.resetAt = int(raw.resetAt);
  return out;
}

/** Recomeçar a aula: passo 0, nada visto, não concluída; a marca resetAt vence o progresso antigo da outra máquina. */
export const resetProgress = (now = Date.now()) => ({ step: 0, seen: 0, done: 0, updatedAt: now, resetAt: now });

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
    // Um recomeço apaga o que veio antes dele: o lado editado antes do resetAt mais novo não entra na conta.
    const resetAt = Math.max(current.resetAt || 0, other.resetAt || 0);
    const sides = [current, other].filter((side) => side.updatedAt >= resetAt);
    if (sides.length === 1) {
      out[id] = resetAt ? { ...sides[0], resetAt } : sides[0];
      continue;
    }
    const newer = other.updatedAt > current.updatedAt ? other : current;
    const done = current.done && other.done ? Math.min(current.done, other.done) : current.done || other.done;
    out[id] = { step: newer.step, seen: Math.max(current.seen, other.seen), done, updatedAt: Math.max(current.updatedAt, other.updatedAt), ...(resetAt ? { resetAt } : {}) };
  }
  return out;
}

/** O progresso depois de ir ao passo `step` de uma aula com `total` passos; chegar ao último conclui a aula. */
export function advanceProgress(current, step, total, now = Date.now()) {
  const before = normalizeLessonProgress(current) || { step: 0, seen: 0, done: 0, updatedAt: 0 };
  const last = Math.max(0, total - 1);
  const at = Math.min(Math.max(0, Math.floor(step) || 0), last);
  const out = { step: at, seen: Math.max(before.seen, at), done: before.done || (at >= last && total > 0 ? now : 0), updatedAt: now };
  if (before.resetAt) out.resetAt = before.resetAt;
  return out;
}

/** 'done', 'doing' ou 'new'. */
export function lessonState(progress) {
  if (progress?.done) return 'done';
  if (progress && (progress.seen > 0 || progress.step > 0)) return 'doing';
  return 'new';
}

/** As aulas que vêm antes desta (lesson.requires) e ainda não foram concluídas. Um id que não existe não conta. */
export function missingBefore(lesson, lessons, progress = {}) {
  return (lesson?.requires || []).map((id) => lessons.find((other) => other.id === id)).filter((other) => other && lessonState(progress[other.id]) !== 'done');
}

/**
 * O aquecimento: uma pergunta para lembrar (recall) de cada aula que esta pede, até três. Qual pergunta sai depende do id
 * desta aula: duas aulas que pedem a mesma costumam trazer perguntas diferentes. → [{ lesson, q, a }]
 */
export function warmUp(lesson, lessons) {
  const seed = [...(lesson?.id || '')].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return (lesson?.requires || [])
    .map((id) => lessons.find((other) => other.id === id))
    .filter((other) => other?.recall?.length)
    .slice(0, 3)
    .map((other) => ({ lesson: other, ...other.recall[seed % other.recall.length] }));
}

/** A aula ainda espera por outra. Uma já começada não espera mais. É um aviso: dá para abrir do mesmo jeito. */
export const isWaiting = (lesson, lessons, progress = {}) => lessonState(progress[lesson.id]) === 'new' && missingBefore(lesson, lessons, progress).length > 0;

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

const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** Uma lista opcional da aula (erros comuns, vocabulário, perguntas para lembrar), em que cada item tem os dois textos. */
function pairProblems(lesson, key, fields) {
  const list = lesson[key];
  if (list == null) return [];
  if (!Array.isArray(list)) return [`${lesson.id}: ${key} precisa ser uma lista`];
  return list.flatMap((item, i) => (fields.every((field) => isText(item?.[field])) ? [] : [`${lesson.id}: ${key}[${i}] precisa de ${fields.join(' e ')}`]));
}

/** Só http e https: é o que vira link na tela. */
export const isWebUrl = (url) => typeof url === 'string' && /^https?:\/\/[^\s"<>]+$/.test(url);

const isTextList = (list) => Array.isArray(list) && list.length > 0 && list.every(isText);

/** O exercício: { title, intro?: [textos], hint?, items: [{ q: [textos], a: [textos] }] }. */
function exerciseProblems(lesson) {
  const { exercise } = lesson;
  if (exercise == null) return [];
  const out = [];
  if (!isText(exercise.title)) out.push(`${lesson.id}: exercise sem title`);
  if (exercise.intro != null && !isTextList(exercise.intro)) out.push(`${lesson.id}: exercise.intro precisa ser uma lista de textos`);
  if (exercise.hint != null && !isText(exercise.hint)) out.push(`${lesson.id}: exercise.hint precisa ser texto`);
  if (!Array.isArray(exercise.items) || !exercise.items.length) out.push(`${lesson.id}: exercise precisa de items`);
  else exercise.items.forEach((item, i) => isTextList(item?.q) && isTextList(item?.a) ? null : out.push(`${lesson.id}: exercise.items[${i}] precisa de q e a (listas de textos)`));
  return out;
}

/** O palpite antes de ler: { q, options, answer, step (o passo que responde, a partir de 0), why }. */
function guessProblems(lesson) {
  const { guess } = lesson;
  if (guess == null) return [];
  const { options, answer, step } = guess;
  const out = [];
  if (!isText(guess.q) || !isText(guess.why) || !isTextList(options) || options.length < 2 || !Number.isInteger(answer) || !options[answer]) out.push(`${lesson.id}: guess precisa de q, why, options (duas ou mais) e answer (a posição da certa)`);
  if (!Number.isInteger(step) || !lesson.steps?.[step]) out.push(`${lesson.id}: guess aponta para o passo ${step}, que não existe`);
  return out;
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
  if (lesson.layout != null && !LAYOUTS.includes(lesson.layout)) problems.push(`${lesson.id}: layout desconhecido ${lesson.layout}; use ${LAYOUTS.join(' ou ')}`);
  problems.push(...pairProblems(lesson, 'mistakes', ['wrong', 'right']), ...pairProblems(lesson, 'glossary', ['term', 'def']), ...pairProblems(lesson, 'recall', ['q', 'a']));
  if (lesson.further != null && !(Array.isArray(lesson.further) && lesson.further.every(isText))) problems.push(`${lesson.id}: further precisa ser uma lista de textos`);
  problems.push(...pairProblems(lesson, 'sources', ['title', 'url']), ...exerciseProblems(lesson), ...guessProblems(lesson));
  for (const source of Array.isArray(lesson.sources) ? lesson.sources : []) if (isText(source?.url) && !isWebUrl(source.url)) problems.push(`${lesson.id}: a fonte "${source.title}" precisa de um endereço http(s)`);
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
    if (step.figure != null && !(typeof step.figure === 'object' && typeof step.figure.caption === 'string' && step.figure.caption.trim())) problems.push(`${where(index)}: figure precisa de caption (texto)`);
    if (step.aside != null && typeof step.aside !== 'string') problems.push(`${where(index)}: aside precisa ser texto`);
    if (step.more != null && !(Array.isArray(step.more) && step.more.length && step.more.every((part) => isText(part?.title) && Array.isArray(part.body) && part.body.length && part.body.every(isText)))) problems.push(`${where(index)}: more precisa ser uma lista de { title, body: [textos] }`);
    if (step.callout && !CALLOUTS[step.callout.kind]) problems.push(`${where(index)}: quadro desconhecido ${step.callout.kind}`);
    for (const key of Object.keys(step.metrics || {})) if (!metricKeys.has(key)) problems.push(`${where(index)}: métrica não declarada ${key}`);
    const nodes = step.scene?.nodes || {};
    const links = step.scene?.links || {};
    const figures = ['timeline', 'chart', 'cells'].filter((key) => step.scene?.[key] && Object.keys(step.scene[key]).length);
    if (!step.scene || (!Object.keys(nodes).length && !figures.length)) problems.push(`${where(index)}: sem diagrama`);
    if (step.scene) problems.push(...validateFigures(step.scene).map((problem) => `${where(index)}: ${problem}`));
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
      const { options = [], answer, wrong } = step.check;
      if (!step.check.q || options.length < 2 || !(answer >= 0 && answer < options.length)) problems.push(`${where(index)}: pergunta incompleta`);
      if (wrong != null && !(Array.isArray(wrong) && wrong.length === options.length && wrong.every((reason, i) => typeof reason === 'string' && !!reason.trim() === (i !== answer)))) problems.push(`${where(index)}: check.wrong precisa de um texto por opção errada, na ordem das opções, e "" na certa`);
    }
  });
  return problems;
}

export const FIGURE_TONES = ['accent', 'ok', 'warn', 'danger', 'violet', 'ink'];
const TIMELINE_ITEMS = ['bar', 'dot', 'msg', 'mark'];
const CHART_TYPES = ['bars', 'line'];
const num = Number.isFinite;

/** Uma caixa (centro x, y e tamanho w, h, no palco) que cabe no palco. */
function boxProblem(box, what) {
  if (!box) return null;
  if (![box.x, box.y, box.w, box.h].every(num)) return `${what} sem x, y, w e h`;
  if (box.x - box.w / 2 < 0 || box.x + box.w / 2 > STAGE.w || box.y - box.h / 2 < 0 || box.y + box.h / 2 > STAGE.h) return `${what} sai do palco (${STAGE.w} × ${STAGE.h})`;
  return null;
}

/**
 * Confere as figuras de uma cena além dos nós: áreas (zones), fileiras de células (cells), linha do tempo (timeline)
 * e gráfico (chart). → lista de problemas.
 */
export function validateFigures(scene) {
  const problems = [];
  const tone = (value, what) => {
    if (value != null && !FIGURE_TONES.includes(value)) problems.push(`${what}: tom desconhecido ${value}`);
  };
  for (const [id, zone] of Object.entries(scene.zones || {})) {
    const problem = boxProblem(zone, `área ${id}`);
    if (problem) problems.push(problem);
    tone(zone.tone, `área ${id}`);
  }
  for (const [id, row] of Object.entries(scene.cells || {})) {
    if (!num(row.x) || !num(row.y)) problems.push(`células ${id} sem posição`);
    else if (!Array.isArray(row.items) || !row.items.length) problems.push(`células ${id} sem itens`);
    else {
      const sx = 900 / STAGE.w;
      const half = (row.items.length * (row.cw || 56) + (row.items.length - 1) * (row.gap ?? 6)) / 2;
      // As células são desenhadas num palco ~1,18× mais largo; a conta usa a largura do desenho.
      if (row.x * sx - half * sx < 4 || row.x * sx + half * sx > 896) problems.push(`células ${id} saem do palco (largura ${Math.round(half * 2)})`);
      row.items.forEach((item, i) => item && typeof item === 'object' && tone(item.tone, `células ${id}[${i}]`));
      for (const pointer of row.pointers || []) {
        if (!num(pointer.at)) problems.push(`células ${id}: ponteiro ${pointer.label || ''} sem at`);
        tone(pointer.tone, `células ${id}: ponteiro`);
      }
    }
  }
  const timeline = scene.timeline;
  if (timeline) {
    const lanes = new Set((timeline.lanes || []).map((lane) => lane.id));
    if (!lanes.size) problems.push('linha do tempo sem faixas (lanes)');
    if (lanes.size > 7) problems.push('linha do tempo com mais de 7 faixas');
    if (lanes.size !== (timeline.lanes || []).length) problems.push('linha do tempo com faixas de id repetido');
    const problem = boxProblem(timeline.box, 'linha do tempo');
    if (problem) problems.push(problem);
    if (timeline.span && !(Array.isArray(timeline.span) && timeline.span.length === 2 && timeline.span.every(num) && timeline.span[0] < timeline.span[1])) problems.push('linha do tempo com span inválido (use [início, fim])');
    (timeline.items || []).forEach((item, i) => {
      const what = `linha do tempo, item ${i + 1} (${item.type})`;
      if (!TIMELINE_ITEMS.includes(item.type)) return problems.push(`${what}: tipo desconhecido; use ${TIMELINE_ITEMS.join(', ')}`);
      tone(item.tone, what);
      if (item.type === 'bar' && (!lanes.has(item.lane) || !num(item.from) || !num(item.to) || item.to < item.from)) problems.push(`${what}: precisa de lane existente e from ≤ to`);
      if (item.type === 'dot' && (!lanes.has(item.lane) || !num(item.at))) problems.push(`${what}: precisa de lane existente e at`);
      if (item.type === 'msg' && (!lanes.has(item.from) || !lanes.has(item.to) || item.from === item.to || !num(item.at) || (item.end != null && !num(item.end)))) problems.push(`${what}: precisa de from e to (faixas diferentes) e at`);
      if (item.type === 'mark' && !num(item.at)) problems.push(`${what}: precisa de at`);
      if (timeline.span) {
        const times = [item.from, item.to, item.at, item.end].filter((t) => typeof t === 'number');
        if (times.some((t) => t < timeline.span[0] || t > timeline.span[1])) problems.push(`${what}: fora do span`);
      }
    });
  }
  const chart = scene.chart;
  if (chart) {
    if (!CHART_TYPES.includes(chart.type)) problems.push(`gráfico de tipo desconhecido ${chart.type}; use ${CHART_TYPES.join(' ou ')}`);
    const problem = boxProblem(chart.box, 'gráfico');
    if (problem) problems.push(problem);
    if (chart.type === 'bars') {
      if (!(chart.bars || []).length) problems.push('gráfico de barras sem barras');
      (chart.bars || []).forEach((bar, i) => {
        if (!num(bar.value)) problems.push(`gráfico: barra ${bar.label || i + 1} sem valor`);
        tone(bar.tone, `gráfico: barra ${bar.label || i + 1}`);
      });
    }
    if (chart.type === 'line') {
      if (!(chart.series || []).length) problems.push('gráfico de linha sem séries');
      for (const series of chart.series || []) {
        if (!series.id) problems.push('gráfico: série sem id');
        if (!(series.points || []).length || !series.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(num))) problems.push(`gráfico: série ${series.id} com pontos inválidos (use [[x, y], …])`);
        tone(series.tone, `gráfico: série ${series.id}`);
      }
    }
    for (const ref of [...(chart.refs || []), ...(chart.marks || [])]) {
      if (!num(ref.value ?? ref.at)) problems.push(`gráfico: referência ${ref.label || ''} sem valor`);
      tone(ref.tone, `gráfico: referência ${ref.label || ''}`);
    }
  }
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
