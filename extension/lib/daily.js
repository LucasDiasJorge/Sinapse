// O plano do dia: a trilha do objetivo, a aula do dia e as perguntas rápidas.
//
// O script diário (scripts/plano-diario.mjs) monta, no repositório de dados:
//  - plano/trilha.json: a sequência de aulas do objetivo (mainGoal), em etapas (stages: [{ title, lessons }]); lessons é
//    a mesma sequência, corrida. Só cresce: uma aula nova entra logo depois das que ela pede (requires, no arquivo da
//    aula), a ordem de quem já está não muda, e quem edita o arquivo à mão (com "manual": true) para de ganhar aulas;
//  - plano/hoje.json: a aula do dia e um lote de perguntas (os "check" das aulas), escolhidas pelo que você errou, pelo
//    que estudou há tempo e pelo que vem a seguir na trilha;
//  - plano/perguntas.json (escrito à mão): os cenários de arquitetura, que entram no lote junto com as das aulas;
//  - plano/historico.json: quando cada pergunta saiu num lote, para não repetir na mesma semana.
// Cada aparelho grava as próprias respostas em plano/respostas/<aparelho>.json (só ele escreve ali: nada a mesclar).
// O app do celular (Android) repete a parte pequena disto (aula do dia, horários) em Kotlin: data/Daily.kt.

import { isWaiting } from './course.js';

export const TRAIL_FILE = 'plano/trilha.json';
export const TODAY_FILE = 'plano/hoje.json';
export const QUESTIONS_FILE = 'plano/perguntas.json';
export const HISTORY_FILE = 'plano/historico.json';
export const answersFile = (device) => `plano/respostas/${device}.json`;
/** As respostas do celular, para o computador não repetir o que já foi feito lá. */
export const PHONE_ANSWERS_FILE = answersFile('android');
export const PLAN_FILES = [TRAIL_FILE, TODAY_FILE, PHONE_ANSWERS_FILE];

/** Perguntas por lote: o máximo que um aparelho pode pedir por dia. */
export const POOL_SIZE = 30;
/** A parte do lote que é de cenários de arquitetura; eles vêm alternados com as aulas: com 3 por dia, 2 são cenários. */
const SCENARIO_SHARE = 0.4;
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

/** A mesma lista, com cada aula depois das que ela pede (requires); no resto, a ordem fica. Um ciclo não trava. */
export function byDependency(lessons) {
  const left = [...lessons];
  const out = [];
  while (left.length) {
    const at = left.findIndex((lesson) => !left.some((other) => other !== lesson && lesson.requires?.includes(other.id)));
    out.push(...left.splice(Math.max(0, at), 1));
  }
  return out;
}

/** Põe uma aula nova nas etapas: logo depois da última que ela pede; sem nenhuma, no fim da etapa com mais aulas como ela. */
function placeLesson(stages, lesson, byId, placed) {
  const flat = stages.flatMap((stage) => stage.lessons.map((id) => ({ stage, id })));
  const after = flat.findLast((x) => lesson.requires?.includes(x.id));
  if (after) {
    let at = after.stage.lessons.indexOf(after.id) + 1;
    // Duas novas que pedem a mesma aula ficam na ordem em que chegaram.
    while (placed.has(after.stage.lessons[at])) at++;
    after.stage.lessons.splice(at, 0, lesson.id);
  } else {
    const alike = (stage) =>
      stage.lessons.reduce((sum, id) => {
        const other = byId.get(id);
        return sum + (other.area !== lesson.area ? 0 : other.topic && other.topic === lesson.topic ? 10 : 1);
      }, 0);
    const best = stages.reduce((a, b) => (alike(b) > alike(a) ? b : a), stages.at(-1));
    best.lessons.push(lesson.id);
  }
  placed.add(lesson.id);
}

/** A trilha do objetivo: a anterior (na mesma ordem, sem as aulas apagadas) com as aulas novas no lugar delas. */
export function buildTrail(lessons, previous, goal, today = localDate()) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const exists = (ids) => (ids || []).filter((id) => byId.has(id));
  const staged = !!previous?.stages?.length;
  const stages = staged ? previous.stages.map((stage) => ({ title: String(stage.title || ''), lessons: exists(stage.lessons) })) : [{ title: '', lessons: exists(previous?.lessons) }];
  const manual = !!previous?.manual;
  if (!manual) {
    const kept = new Set(stages.flatMap((stage) => stage.lessons));
    const fresh = lessons.filter((lesson) => !kept.has(lesson.id) && !OFF_TRAIL_AREAS.has(lesson.area)).sort(trailOrder);
    const placed = new Set();
    for (const lesson of byDependency(fresh)) placeLesson(stages, lesson, byId, placed);
  }
  const full = stages.filter((stage) => stage.lessons.length);
  return {
    goal: String(goal || previous?.goal || '').trim(),
    title: previous?.title || 'Trilha do objetivo',
    ...(manual ? { manual: true } : {}),
    createdAt: previous?.createdAt || today,
    updatedAt: today,
    ...(staged ? { stages: full } : {}),
    lessons: full.flatMap((stage) => stage.lessons),
  };
}

const stateOf = (progress) => (progress?.done > 0 ? 'done' : progress && (progress.seen > 0 || progress.step > 0) ? 'doing' : 'new');

/**
 * Onde você está na trilha: cada aula com o estado e a etapa, quantas estão concluídas e a próxima (a em andamento mais
 * recente ou, sem nenhuma, a primeira não concluída que não espera por outra).
 */
export function trailState(trail, lessons, progress = {}) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const stageOf = new Map((trail?.stages || []).flatMap((stage, index) => stage.lessons.map((id) => [id, { number: index + 1, title: stage.title }])));
  const items = (trail?.lessons || []).map((id) => byId.get(id)).filter(Boolean).map((lesson) => ({ lesson, state: stateOf(progress[lesson.id]), stage: stageOf.get(lesson.id) || null }));
  const doing = items.filter((x) => x.state === 'doing').sort((a, b) => (progress[b.lesson.id]?.updatedAt || 0) - (progress[a.lesson.id]?.updatedAt || 0))[0];
  const left = items.filter((x) => x.state !== 'done');
  const next = doing || left.find((x) => !isWaiting(x.lesson, lessons, progress)) || left[0] || null;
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
/** A dificuldade de uma pergunta, de 1 a 5 (DIFFICULTY_LABELS[n - 1]). */
export const DIFFICULTY_LABELS = ['Muito fácil', 'Fácil', 'Média', 'Difícil', 'Muito difícil'];
const DIFFICULTY_BY_LEVEL = { iniciante: 2, intermediario: 3, avancado: 4 };

/** A que a pergunta traz ou, sem ela, a do nível da aula. */
export function difficultyOf(raw, lesson) {
  const own = raw?.difficulty;
  return Number.isInteger(own) && own >= 1 && own <= 5 ? own : DIFFICULTY_BY_LEVEL[lesson?.level] || 3;
}

export function allQuestions(lessons) {
  const out = [];
  for (const lesson of lessons) {
    (lesson.steps || []).forEach((step, index) => {
      const check = step?.check;
      if (!check?.q || !Array.isArray(check.options) || check.options.length < 2) return;
      out.push({ key: questionKey(lesson.id, index), lessonId: lesson.id, lessonTitle: lesson.title, step: index, q: check.q, options: check.options, answer: check.answer, why: check.why || '', ...(Array.isArray(check.wrong) ? { wrong: check.wrong } : {}), difficulty: difficultyOf(check, lesson) });
    });
  }
  return out;
}

/**
 * Os cenários de plano/perguntas.json, no formato das perguntas das aulas. Cada um aponta a aula que o explica e pode
 * trazer um exemplo: code (a situação, antes de responder) e fix (como fica com a resposta certa).
 */
export function scenarioQuestions(file, lessons) {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  return (file?.questions || [])
    .filter((x) => x?.id && x.q && Array.isArray(x.options) && x.options.length >= 2 && x.options[x.answer] !== undefined && byId.has(x.lessonId))
    .map((x) => ({ key: `cenario:${x.id}`, lessonId: x.lessonId, lessonTitle: byId.get(x.lessonId).title, topic: x.topic || 'Arquitetura', step: 0, ...(x.source === 'ia' ? { ai: true } : {}), q: x.q, options: x.options, answer: x.answer, why: x.why || '', difficulty: difficultyOf(x, byId.get(x.lessonId)), ...(x.code ? { code: x.code } : {}), ...(x.fix ? { fix: x.fix } : {}) }));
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

/** As notas (1 a 3) que você deu às perguntas: { chave: { value, at } }; entre aparelhos, vale a mais recente. */
export function mergeRatings(...files) {
  const out = {};
  for (const file of files) {
    for (const [key, entry] of Object.entries(file?.ratings || {})) {
      if (![1, 2, 3].includes(entry?.value)) continue;
      if (!out[key] || (entry.at || 0) > out[key].at) out[key] = { value: entry.value, at: entry.at || 0 };
    }
  }
  return out;
}

const STOP = new Set('a o e de da do das dos em no na nos nas um uma uns umas que com por para se os as ao aos qual quais como mais sem cada sua seu isso fazer acontece'.split(' '));
const wordsOf = (text) =>
  new Set(
    String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !STOP.has(word)),
  );

/** De 0 a 1: quanto dois textos têm das mesmas palavras. */
export function textSimilarity(a, b) {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const common = [...x].filter((word) => y.has(word)).length;
  return common ? common / (x.size + y.size - common) : 0;
}

const isScenario = (q) => q.key.startsWith('cenario:');
/** De 0 a 1: a mesma aula e o mesmo assunto pesam mais que o formato e as palavras em comum. */
const similarity = (a, b) =>
  (a.lessonId === b.lessonId ? 0.35 : 0) +
  (a.topic && a.topic === b.topic ? 0.2 : 0) +
  (isScenario(a) === isScenario(b) ? 0.15 : 0) +
  0.3 * textSimilarity(`${a.q} ${a.why}`, `${b.q} ${b.why}`);

/**
 * Devolve a função que diz quanto uma pergunta combina com as suas notas: perto das 3 sobe, perto das 1 desce. A nota 3
 * não sobe a própria pergunta (você quer parecidas, não a mesma).
 */
export function preference(ratings, questions) {
  const rated = questions.filter((q) => ratings[q.key] && ratings[q.key].value !== 2);
  return (question) => rated.reduce((sum, other) => sum + (other.key === question.key && ratings[other.key].value === 3 ? 0 : 1) * (ratings[other.key].value - 2) * similarity(question, other), 0);
}

/** Guarda uma resposta no arquivo deste aparelho (devolve um novo). */
export function recordAnswer(file, key, right, now = Date.now()) {
  const answers = { ...(file?.answers || {}) };
  const entry = answers[key] || { right: 0, wrong: 0, last: 0, lastRight: false };
  answers[key] = { right: entry.right + (right ? 1 : 0), wrong: entry.wrong + (right ? 0 : 1), last: now, lastRight: !!right };
  return { ...file, updatedAt: now, answers };
}

/** Pula uma pergunta, no arquivo deste aparelho (devolve um novo): { skips: { chave: quando } }, só os da última semana. */
export function recordSkip(file, key, now = Date.now()) {
  const recent = Object.entries(file?.skips || {}).filter(([, at]) => at > now - 7 * 24 * 60 * 60 * 1000);
  return { ...file, updatedAt: now, skips: { ...Object.fromEntries(recent), [key]: now } };
}

/** As perguntas já respondidas ou puladas hoje, em qualquer aparelho. */
export function doneToday(files, now = Date.now()) {
  const today = localDate(now);
  const out = new Set();
  for (const file of files) {
    for (const [key, entry] of Object.entries(file?.answers || {})) if (entry?.last && localDate(entry.last) === today) out.add(key);
    for (const [key, at] of Object.entries(file?.skips || {})) if (at && localDate(at) === today) out.add(key);
  }
  return out;
}

/** A próxima pergunta da lista, a partir da atual e dando a volta, fora as de done (doneToday). */
export function nextQuestion(list, currentKey, done = new Set()) {
  const start = list.findIndex((q) => q.key === currentKey) + 1;
  return [...list.slice(start), ...list.slice(0, start)].find((q) => q.key !== currentKey && !done.has(q.key)) || null;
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
 * Em cada grupo, primeiro as mais parecidas com as que você deu nota 3 (ratings); as de nota 1 não voltam por erro.
 * Os cenários de arquitetura (scenarios) entram intercalados, até SCENARIO_SHARE do lote: os criados pelas suas notas e
 * ainda não perguntados, os errados e os menos respondidos.
 */
export function pickQuestions({ lessons, trail, progress = {}, answers = {}, history = {}, date = localDate(), size = POOL_SIZE, scenarios = [], ratings = {} }) {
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

  const liking = preference(ratings, [...questions, ...scenarios]);
  const score = new Map([...questions, ...scenarios].map((q) => [q.key, liking(q)]));
  const byTaste = (list) => list.sort((a, b) => score.get(b.key) - score.get(a.key));
  const missed = (q) => answers[q.key] && !answers[q.key].lastRight && ratings[q.key]?.value !== 1 && rested(q.key, 2);
  const lessAnswered = (a, b) => answeredCount(a.key) - answeredCount(b.key);

  const groups = [
    byTaste(shuffled(questions.filter(missed), date)),
    byTaste(shuffled(questions.filter((q) => seen.has(q.lessonId) && rested(q.key, 7)), date).sort(lessAnswered)),
    byTaste(shuffled(questions.filter((q) => upcoming.has(q.lessonId) && rested(q.key, 7)), date)),
    byTaste(shuffled(questions.filter((q) => rested(q.key, 7)), date)),
    byTaste(shuffled(questions, date)),
  ];
  const pickedScenarios = [
    ...byTaste(shuffled(scenarios.filter((q) => q.ai && !asked(q.key)), date)),
    ...byTaste(shuffled(scenarios.filter(missed), date)),
    ...byTaste(shuffled(scenarios.filter((q) => rested(q.key, 7)), date).sort(lessAnswered)),
  ].filter((q, index, all) => all.findIndex((x) => x.key === q.key) === index).slice(0, Math.ceil(size * SCENARIO_SHARE));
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
export function buildToday({ lessons, trail, progress = {}, answers = {}, history = {}, scenarios = [], ratings = {}, date = localDate(), now = Date.now() }) {
  const lesson = trailState(trail, lessons, progress).next;
  return {
    date,
    generatedAt: now,
    goal: trail?.goal || '',
    lesson: lesson ? { id: lesson.id, title: lesson.title, minutes: lesson.minutes || 0, area: lesson.area || '' } : null,
    questions: pickQuestions({ lessons, trail, progress, answers, history, scenarios, ratings, date }),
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
