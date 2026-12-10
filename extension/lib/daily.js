// O plano do dia: a trilha do objetivo, a aula do dia e as perguntas rápidas.
//
// O script diário (scripts/plano-diario.mjs) monta, no repositório de dados:
//  - plano/trilha.json: a sequência de aulas do objetivo (mainGoal). Só cresce: aulas novas entram no fim, a ordem de
//    quem já está não muda, e quem edita o arquivo à mão (com "manual": true) para de ganhar aulas sozinho;
//  - plano/hoje.json: a aula do dia e um lote de perguntas (os "check" das aulas), escolhidas pelo que você errou, pelo
//    que estudou há tempo e pelo que vem a seguir na trilha;
//  - plano/perguntas.json (escrito à mão): os cenários de arquitetura, que entram no lote junto com as das aulas;
//  - plano/historico.json: quando cada pergunta saiu num lote, para não repetir na mesma semana.
// Cada aparelho grava as próprias respostas em plano/respostas/<aparelho>.json (só ele escreve ali: nada a mesclar).
// O app do celular (Android) repete a parte pequena disto (aula do dia, horários) em Kotlin: data/Daily.kt.

export const TRAIL_FILE = 'plano/trilha.json';
export const TODAY_FILE = 'plano/hoje.json';
export const QUESTIONS_FILE = 'plano/perguntas.json';
export const HISTORY_FILE = 'plano/historico.json';
export const answersFile = (device) => `plano/respostas/${device}.json`;
export const PLAN_FILES = [TRAIL_FILE, TODAY_FILE];

/** Perguntas por lote: o máximo que um aparelho pode pedir por dia. */
export const POOL_SIZE = 10;
/** Cenários de arquitetura por lote, nas posições pares (1ª, 3ª e 5ª): com 3 perguntas por dia, 2 são de arquitetura. */
export const SCENARIOS_PER_DAY = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
// Fora da trilha de "dev backend": aulas de IA e de ciência de dados.
const OFF_TRAIL_AREAS = new Set(['ia', 'ciencia-dados']);
const AREA_ORDER = ['fundamentos', 'linguagens', 'dados', 'engenharia', 'web', 'arquitetura', 'sistemas', 'devops', 'seguranca', 'ferramentas', 'carreira'];
const LEVEL_ORDER = { iniciante: 0, intermediario: 1, avancado: 2 };

const areaRank = (area) => {
  const at = AREA_ORDER.indexOf(area);
  return at < 0 ? AREA_ORDER.length : at;
};

/** A data local AAAA-MM-DD. */
export function localDate(now = Date.now()) {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Iniciante antes de avançado; no mesmo nível, a ordem das áreas (fundamentos primeiro) e a ordem na trilha da área. */
const trailOrder = (a, b) =>
  (LEVEL_ORDER[a.level] ?? 1) - (LEVEL_ORDER[b.level] ?? 1) || areaRank(a.area) - areaRank(b.area) || (a.order ?? 9999) - (b.order ?? 9999) || String(a.title).localeCompare(String(b.title));

/** A trilha do objetivo: a anterior (na mesma ordem, sem as aulas apagadas) e as aulas novas no fim. */
export function buildTrail(lessons, previous, goal, today = localDate()) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const kept = (previous?.lessons || []).filter((id) => byId.has(id));
  const manual = !!previous?.manual;
  const fresh = manual ? [] : lessons.filter((lesson) => !kept.includes(lesson.id) && !OFF_TRAIL_AREAS.has(lesson.area)).sort(trailOrder).map((lesson) => lesson.id);
  return {
    goal: String(goal || previous?.goal || '').trim(),
    title: previous?.title || 'Trilha do objetivo',
    ...(manual ? { manual: true } : {}),
    createdAt: previous?.createdAt || today,
    updatedAt: today,
    lessons: [...kept, ...fresh],
  };
}

const stateOf = (progress) => (progress?.done > 0 ? 'done' : progress && (progress.seen > 0 || progress.step > 0) ? 'doing' : 'new');

/**
 * Onde você está na trilha: cada aula com o estado, quantas estão concluídas e a próxima (a em andamento mais recente
 * ou, sem nenhuma, a primeira não concluída).
 */
export function trailState(trail, lessons, progress = {}) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const items = (trail?.lessons || []).map((id) => byId.get(id)).filter(Boolean).map((lesson) => ({ lesson, state: stateOf(progress[lesson.id]) }));
  const doing = items.filter((x) => x.state === 'doing').sort((a, b) => (progress[b.lesson.id]?.updatedAt || 0) - (progress[a.lesson.id]?.updatedAt || 0))[0];
  const next = doing || items.find((x) => x.state !== 'done') || null;
  return { items, done: items.filter((x) => x.state === 'done').length, total: items.length, next: next?.lesson || null };
}

/** A aula do dia: a do plano, se ainda não foi concluída; senão, a próxima da trilha. */
export function lessonOfDay(plan, trail, lessons, progress = {}) {
  const planned = plan?.lesson?.id && lessons.find((lesson) => lesson.id === plan.lesson.id);
  if (planned && stateOf(progress[planned.id]) !== 'done') return planned;
  return trailState(trail, lessons, progress).next;
}

// ---------- perguntas ----------

export const questionKey = (lessonId, step) => `${lessonId}#${step}`;

/** Todas as perguntas das aulas: o "check" de cada passo que tem um. */
export function allQuestions(lessons) {
  const out = [];
  for (const lesson of lessons) {
    (lesson.steps || []).forEach((step, index) => {
      const check = step?.check;
      if (!check?.q || !Array.isArray(check.options) || check.options.length < 2) return;
      out.push({ key: questionKey(lesson.id, index), lessonId: lesson.id, lessonTitle: lesson.title, step: index, q: check.q, options: check.options, answer: check.answer, why: check.why || '' });
    });
  }
  return out;
}

/** Os cenários de plano/perguntas.json, no formato das perguntas das aulas. Cada um aponta a aula que o explica. */
export function scenarioQuestions(file, lessons) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  return (file?.questions || [])
    .filter((x) => x?.id && x.q && Array.isArray(x.options) && x.options.length >= 2 && x.options[x.answer] !== undefined && byId.has(x.lessonId))
    .map((x) => ({ key: `cenario:${x.id}`, lessonId: x.lessonId, lessonTitle: byId.get(x.lessonId).title, topic: x.topic || 'Arquitetura', step: 0, q: x.q, options: x.options, answer: x.answer, why: x.why || '' }));
}

/** Soma as respostas de vários aparelhos: { chave: { right, wrong, last, lastRight } }. */
export function mergeAnswers(...files) {
  const out = {};
  for (const file of files) {
    for (const [key, entry] of Object.entries(file?.answers || {})) {
      const current = out[key];
      out[key] = current
        ? { right: current.right + (entry.right || 0), wrong: current.wrong + (entry.wrong || 0), last: Math.max(current.last, entry.last || 0), lastRight: (entry.last || 0) > current.last ? !!entry.lastRight : current.lastRight }
        : { right: entry.right || 0, wrong: entry.wrong || 0, last: entry.last || 0, lastRight: !!entry.lastRight };
    }
  }
  return out;
}

/** Guarda uma resposta no arquivo deste aparelho (devolve um novo). */
export function recordAnswer(file, key, right, now = Date.now()) {
  const answers = { ...(file?.answers || {}) };
  const entry = answers[key] || { right: 0, wrong: 0, last: 0, lastRight: false };
  answers[key] = { right: entry.right + (right ? 1 : 0), wrong: entry.wrong + (right ? 0 : 1), last: now, lastRight: !!right };
  return { updatedAt: now, answers };
}

// Embaralha igual para a mesma data: dois aparelhos com o mesmo plano veem a mesma ordem.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
const shuffled = (list, seed) => [...list].sort((a, b) => hash(seed + a.key) - hash(seed + b.key));

/**
 * O lote de perguntas do dia, nesta ordem de prioridade:
 * 1. as que você errou da última vez (depois de 2 dias);
 * 2. as das aulas que você já viu, as menos respondidas primeiro;
 * 3. as das próximas aulas da trilha (um gosto do que vem);
 * 4. qualquer outra.
 * Nenhuma das que saíram num lote nos últimos 7 dias volta.
 * Os cenários de arquitetura (scenarios) entram intercalados, até SCENARIOS_PER_DAY: errados antes, depois os menos respondidos.
 */
export function pickQuestions({ lessons, trail, progress = {}, answers = {}, history = {}, date = localDate(), size = POOL_SIZE, scenarios = [] }) {
  const now = new Date(`${date}T12:00:00`).getTime();
  const asked = (key) => {
    const at = history[key] ? new Date(`${history[key]}T12:00:00`).getTime() : 0;
    return Math.max(at, answers[key]?.last || 0);
  };
  const rested = (key, days) => now - asked(key) >= days * DAY_MS;
  const questions = allQuestions(lessons);
  const seen = new Set(Object.entries(progress).filter(([, p]) => stateOf(p) !== 'new').map(([id]) => id));
  const upcoming = new Set(trailState(trail, lessons, progress).items.filter((x) => x.state !== 'done').slice(0, 5).map((x) => x.lesson.id));
  const answeredCount = (key) => (answers[key]?.right || 0) + (answers[key]?.wrong || 0);

  const groups = [
    shuffled(questions.filter((q) => answers[q.key] && !answers[q.key].lastRight && rested(q.key, 2)), date),
    shuffled(questions.filter((q) => seen.has(q.lessonId) && rested(q.key, 7)), date).sort((a, b) => answeredCount(a.key) - answeredCount(b.key)),
    shuffled(questions.filter((q) => upcoming.has(q.lessonId) && rested(q.key, 7)), date),
    shuffled(questions.filter((q) => rested(q.key, 7)), date),
    shuffled(questions, date),
  ];
  const pickedScenarios = [
    ...shuffled(scenarios.filter((q) => answers[q.key] && !answers[q.key].lastRight && rested(q.key, 2)), date),
    ...shuffled(scenarios.filter((q) => rested(q.key, 7)), date).sort((a, b) => answeredCount(a.key) - answeredCount(b.key)),
  ].filter((q, index, all) => all.findIndex((x) => x.key === q.key) === index).slice(0, Math.min(SCENARIOS_PER_DAY, Math.ceil(size / 2)));
  const lessonSize = size - pickedScenarios.length;
  // Intercala: cenário, aula, cenário, aula… e o resto das aulas no fim.
  const weave = (list) => {
    const mixed = [];
    for (let i = 0; i < Math.max(list.length, pickedScenarios.length); i++) mixed.push(...[pickedScenarios[i], list[i]].filter(Boolean));
    return mixed;
  };

  const out = [];
  const taken = new Set();
  const perLesson = new Map();
  for (const group of groups) {
    for (const question of group) {
      if (out.length >= lessonSize) return weave(out);
      if (taken.has(question.key)) continue;
      // No máximo duas da mesma aula por dia.
      if ((perLesson.get(question.lessonId) || 0) >= 2 && group !== groups.at(-1)) continue;
      taken.add(question.key);
      perLesson.set(question.lessonId, (perLesson.get(question.lessonId) || 0) + 1);
      out.push(question);
    }
  }
  return weave(out);
}

/** O plano do dia, para gravar em plano/hoje.json. */
export function buildToday({ lessons, trail, progress = {}, answers = {}, history = {}, scenarios = [], date = localDate(), now = Date.now() }) {
  const lesson = trailState(trail, lessons, progress).next;
  return {
    date,
    generatedAt: now,
    goal: trail?.goal || '',
    lesson: lesson ? { id: lesson.id, title: lesson.title, minutes: lesson.minutes || 0, area: lesson.area || '' } : null,
    questions: pickQuestions({ lessons, trail, progress, answers, history, scenarios, date }),
  };
}

// ---------- horários dos lembretes ----------

export const DEFAULT_REMINDERS = { lesson: true, lessonHour: 8, questions: 3, startHour: 9, endHour: 21 };

export function normalizeReminders(raw = {}) {
  const hour = (value, fallback) => (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 23 ? Number(value) : fallback);
  const startHour = hour(raw.startHour, DEFAULT_REMINDERS.startHour);
  const endHour = Math.max(startHour + 1, hour(raw.endHour, DEFAULT_REMINDERS.endHour));
  return {
    lesson: raw.lesson ?? DEFAULT_REMINDERS.lesson,
    lessonHour: hour(raw.lessonHour, DEFAULT_REMINDERS.lessonHour),
    questions: Math.max(0, Math.min(POOL_SIZE, Math.round(Number(raw.questions ?? DEFAULT_REMINDERS.questions)) || 0)),
    startHour,
    endHour: Math.min(24, endHour),
  };
}

/** Os minutos do dia em que cada pergunta sai: espalhadas por igual entre startHour e endHour. */
export function questionSlots({ questions, startHour, endHour }) {
  const span = (endHour - startHour) * 60;
  return Array.from({ length: questions }, (_, i) => Math.round(startHour * 60 + ((i + 0.5) * span) / questions));
}

/**
 * O que mostrar agora, dado o que já saiu hoje (state: { date, lesson: bool, asked: n }).
 * → { lesson: bool, question: índice | -1 }: no máximo uma pergunta por vez (as atrasadas não saem todas juntas).
 */
export function dueReminders(config, state, now = Date.now()) {
  const date = new Date(now);
  const minutes = date.getHours() * 60 + date.getMinutes();
  const today = localDate(now);
  const fresh = state?.date === today ? state : { date: today, lesson: false, asked: 0 };
  const lesson = config.lesson && !fresh.lesson && minutes >= config.lessonHour * 60 && date.getHours() < 23;
  const slots = questionSlots(config);
  const reached = slots.filter((slot) => minutes >= slot).length;
  const question = fresh.asked < reached && minutes < config.endHour * 60 + 60 ? fresh.asked : -1;
  return { lesson, question, state: fresh };
}
