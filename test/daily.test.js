import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allQuestions, buildToday, buildTrail, byDependency, doneToday, dueReminders, lessonOfDay, mergeAnswers, nextQuestion, normalizeReminders, pickQuestions, POOL_SIZE, questionSlots, recordAnswer, recordSkip, scenarioQuestions, trailState } from '../extension/lib/daily.js';

const check = (q) => ({ q, options: ['a', 'b', 'c'], answer: 1, why: 'porque' });
const lesson = (id, area, level, order, checks = 1) => ({
  id,
  title: `Aula ${id}`,
  area,
  level,
  order,
  minutes: 10,
  steps: [{ title: 'início' }, ...Array.from({ length: checks }, (_, i) => ({ title: `p${i}`, check: check(`${id}?${i}`) }))],
});
const LESSONS = [
  lesson('arq-av', 'arquitetura', 'avancado', 10),
  lesson('fun-ini', 'fundamentos', 'iniciante', 20),
  lesson('dados-ini', 'dados', 'iniciante', 10),
  lesson('ia-ini', 'ia', 'iniciante', 10),
  lesson('arq-ini', 'arquitetura', 'iniciante', 10, 3),
];

test('a trilha: iniciante antes de avançado, fundamentos antes de dados, sem IA; a ordem antiga fica e o novo entra no fim', () => {
  const trail = buildTrail(LESSONS, null, 'Ser dev backend', '2026-12-09');
  assert.deepEqual(trail.lessons, ['fun-ini', 'dados-ini', 'arq-ini', 'arq-av']);
  assert.equal(trail.goal, 'Ser dev backend');
  const later = buildTrail([...LESSONS.filter((l) => l.id !== 'dados-ini'), lesson('nova', 'dados', 'iniciante', 5)], { ...trail, lessons: ['arq-av', ...trail.lessons.slice(0, -1)] }, '', '2026-12-10');
  assert.deepEqual(later.lessons, ['arq-av', 'fun-ini', 'arq-ini', 'nova']);
  assert.equal(later.goal, 'Ser dev backend');
  assert.equal(later.createdAt, '2026-12-09');
  // Editada à mão ("manual": true): não ganha aulas sozinha.
  assert.deepEqual(buildTrail([...LESSONS, lesson('outra', 'dados', 'iniciante', 1)], { lessons: ['arq-av'], manual: true }).lessons, ['arq-av']);
});

test('a trilha em etapas: a aula nova entra depois das que pede; sem pedir nada, na etapa do assunto dela', () => {
  const previous = { goal: 'g', stages: [{ title: 'Base', lessons: ['fun-ini', 'dados-ini'] }, { title: 'Sistemas', lessons: ['arq-ini', 'apagada', 'arq-av'] }], lessons: [] };
  const fresh = [
    { ...lesson('n2', 'web', 'iniciante', 2), requires: ['n1'] },
    { ...lesson('n1', 'web', 'iniciante', 9), requires: ['fun-ini', 'nao-existe'] },
    { ...lesson('n3', 'web', 'avancado', 1), requires: ['fun-ini'] },
    lesson('n4', 'dados', 'avancado', 1),
  ];
  const trail = buildTrail([...LESSONS, ...fresh], previous, 'g', '2026-12-10');
  assert.deepEqual(trail.stages, [
    { title: 'Base', lessons: ['fun-ini', 'n1', 'n2', 'n3', 'dados-ini', 'n4'] },
    { title: 'Sistemas', lessons: ['arq-ini', 'arq-av'] },
  ]);
  assert.deepEqual(trail.lessons, trail.stages.flatMap((stage) => stage.lessons));
  // Montar de novo não muda nada.
  assert.deepEqual(buildTrail([...LESSONS, ...fresh], trail, 'g', '2026-12-10'), trail);
  assert.deepEqual(trailState(trail, [...LESSONS, ...fresh]).items.at(-1).stage, { number: 2, title: 'Sistemas' });
});

test('dependências: cada aula depois das que pede; ciclo não trava; a próxima não espera por outra', () => {
  const a = { ...lesson('a', 'dados', 'iniciante', 1), requires: ['c'] };
  const b = lesson('b', 'dados', 'iniciante', 2);
  const c = lesson('c', 'dados', 'iniciante', 3);
  assert.deepEqual(byDependency([a, b, c]).map((x) => x.id), ['b', 'c', 'a']);
  assert.equal(byDependency([a, { ...c, requires: ['a'] }]).length, 2);
  const trail = { lessons: ['a', 'b', 'c'] };
  assert.equal(trailState(trail, [a, b, c]).next.id, 'b');
  assert.equal(trailState(trail, [a, b, c], { b: { done: 1 }, c: { done: 1 } }).next.id, 'a');
  // Já começada, não espera mais.
  assert.equal(trailState(trail, [a, b, c], { a: { step: 1, seen: 1, updatedAt: 1 } }).next.id, 'a');
});

test('a próxima aula da trilha é a em andamento mais recente; senão, a primeira não concluída', () => {
  const trail = buildTrail(LESSONS, null, '');
  assert.equal(trailState(trail, LESSONS, {}).next.id, 'fun-ini');
  const progress = { 'fun-ini': { done: 5, seen: 1, step: 1 }, 'arq-ini': { step: 1, seen: 1, updatedAt: 9 }, 'arq-av': { step: 1, seen: 1, updatedAt: 3 } };
  const state = trailState(trail, LESSONS, progress);
  assert.equal(state.next.id, 'arq-ini');
  assert.equal(state.done, 1);
  assert.equal(state.total, 4);
  // A do plano vale enquanto não for concluída.
  assert.equal(lessonOfDay({ lesson: { id: 'dados-ini' } }, trail, LESSONS, progress).id, 'dados-ini');
  assert.equal(lessonOfDay({ lesson: { id: 'fun-ini' } }, trail, LESSONS, progress).id, 'arq-ini');
});

test('as perguntas: erradas primeiro, depois as das aulas vistas; nada repetido da semana; no máximo duas por aula', () => {
  const trail = buildTrail(LESSONS, null, '');
  const answers = mergeAnswers({ answers: { 'arq-av#1': { right: 0, wrong: 1, last: new Date('2026-12-01T10:00:00').getTime(), lastRight: false } } });
  const picked = pickQuestions({ lessons: LESSONS, trail, progress: { 'arq-ini': { seen: 1, step: 1 } }, answers, history: { 'fun-ini#1': '2026-12-08' }, date: '2026-12-09', size: 4 });
  assert.equal(picked[0].key, 'arq-av#1');
  assert.equal(picked.filter((q) => q.lessonId === 'arq-ini').length, 2);
  assert.ok(!picked.some((q) => q.key === 'fun-ini#1'));
  assert.equal(new Set(picked.map((q) => q.key)).size, picked.length);
  assert.equal(allQuestions(LESSONS).length, 7);
  const today = buildToday({ lessons: LESSONS, trail, date: '2026-12-09', now: 1 });
  assert.equal(today.lesson.id, 'fun-ini');
  assert.ok(today.questions.length > 0);
});

test('cenários de arquitetura: intercalados com as aulas, errados antes, sem repetir na semana', () => {
  const trail = buildTrail(LESSONS, null, '');
  const raw = ['a', 'b', 'c', 'd'].map((id) => ({ id, lessonId: 'arq-av', ...check(id) }));
  const scenarios = scenarioQuestions({ questions: [...raw, { id: 'sem-aula', lessonId: 'nao-existe', ...check('x') }, { id: 'sem-resposta', lessonId: 'arq-av', ...check('x'), answer: 9 }] }, LESSONS);
  assert.deepEqual(scenarios.map((q) => q.key), ['cenario:a', 'cenario:b', 'cenario:c', 'cenario:d']);
  const answers = { 'cenario:d': { right: 0, wrong: 1, last: new Date('2026-12-05T10:00:00').getTime(), lastRight: false } };
  const picked = pickQuestions({ lessons: LESSONS, trail, scenarios, answers, history: { 'cenario:a': '2026-12-08' }, date: '2026-12-09', size: 8 });
  const isScenario = picked.map((q) => q.key.startsWith('cenario:'));
  assert.deepEqual(isScenario, [true, false, true, false, true, false, false, false]);
  assert.equal(picked[0].key, 'cenario:d');
  assert.ok(!picked.some((q) => q.key === 'cenario:a'));
  assert.equal(new Set(picked.map((q) => q.key)).size, 8);
});

test('o exemplo do cenário (código antes, como fica depois) chega ao lote do dia; sem exemplo, os campos não existem', () => {
  const scenarios = scenarioQuestions({ questions: [{ id: 'a', lessonId: 'arq-av', ...check('a'), code: 'UPDATE t', fix: 'INSERT t' }, { id: 'b', lessonId: 'arq-av', ...check('b') }] }, LESSONS);
  assert.deepEqual([scenarios[0].code, scenarios[0].fix], ['UPDATE t', 'INSERT t']);
  assert.ok(!('code' in scenarios[1]) && !('fix' in scenarios[1]));
  const picked = pickQuestions({ lessons: LESSONS, trail: buildTrail(LESSONS, null, ''), scenarios, date: '2026-12-09', size: 8 });
  assert.equal(picked.find((q) => q.key === 'cenario:a').code, 'UPDATE t');
});

test('dificuldade: a da pergunta ou, sem ela (ou inválida), a do nível da aula; chega ao lote do dia', () => {
  const raw = (id, difficulty) => ({ id, lessonId: 'arq-av', ...check(id), difficulty });
  const scenarios = scenarioQuestions({ questions: [raw('a', 1), raw('b'), raw('c', 9)] }, LESSONS);
  assert.deepEqual(scenarios.map((q) => q.difficulty), [1, 4, 4]);
  const own = { ...lesson('x', 'dados', 'iniciante', 1, 2) };
  own.steps[1].check.difficulty = 5;
  assert.deepEqual(allQuestions([own]).map((q) => q.difficulty), [5, 2]);
  const picked = pickQuestions({ lessons: LESSONS, trail: buildTrail(LESSONS, null, ''), scenarios, date: '2026-12-09', size: 8 });
  assert.equal(picked.find((q) => q.key === 'cenario:a').difficulty, 1);
});

test('pular: a próxima do lote, dando a volta, sem as respondidas nem as puladas hoje em qualquer aparelho', () => {
  const list = ['a', 'b', 'c', 'd'].map((key) => ({ key }));
  const next = (from, ...done) => nextQuestion(list, from, new Set(done))?.key;
  assert.equal(next('a'), 'b');
  assert.equal(next('d'), 'a');
  assert.equal(next('a', 'a', 'b'), 'c');
  assert.equal(next('fora-do-lote'), 'a');
  assert.equal(next('a', 'b', 'c', 'd'), undefined);

  const now = new Date('2026-12-09T12:00:00').getTime();
  const yesterday = now - 24 * 60 * 60 * 1000;
  const phone = recordSkip(recordAnswer(null, 'a', true, now), 'b', now);
  let desktop = recordSkip(recordAnswer(null, 'c', false, yesterday), 'd', yesterday);
  assert.deepEqual([...doneToday([phone, desktop, null], now)].sort(), ['a', 'b']);
  // Responder guarda as puladas, pular guarda as respostas, e as puladas velhas saem.
  desktop = recordAnswer(desktop, 'd', true, now);
  assert.deepEqual([desktop.answers.c.wrong, desktop.skips.d], [1, yesterday]);
  assert.deepEqual(recordSkip(desktop, 'a', now + 8 * 24 * 60 * 60 * 1000).skips, { a: now + 8 * 24 * 60 * 60 * 1000 });
});

test('o lote cheio tem POOL_SIZE perguntas, sem repetir, com no máximo 40% de cenários', () => {
  const lessons = Array.from({ length: 20 }, (_, i) => lesson(`l${i}`, 'dados', 'iniciante', i, 2));
  const scenarios = scenarioQuestions({ questions: Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, lessonId: 'l0', ...check(`s${i}`) })) }, lessons);
  const picked = pickQuestions({ lessons, trail: buildTrail(lessons, null, ''), scenarios, date: '2026-12-09' });
  assert.equal(picked.length, POOL_SIZE);
  assert.equal(new Set(picked.map((q) => q.key)).size, POOL_SIZE);
  assert.equal(picked.filter((q) => q.key.startsWith('cenario:')).length, POOL_SIZE * 0.4);
});

test('respostas: cada aparelho no seu arquivo; a soma junta as contagens e fica com a última', () => {
  let phone = recordAnswer(null, 'a#1', false, 10);
  phone = recordAnswer(phone, 'a#1', true, 20);
  const desktop = recordAnswer(null, 'a#1', false, 30);
  assert.deepEqual(phone.answers['a#1'], { right: 1, wrong: 1, last: 20, lastRight: true });
  assert.deepEqual(mergeAnswers(phone, desktop)['a#1'], { right: 1, wrong: 2, last: 30, lastRight: false });
});

test('horários: a aula na hora escolhida, as perguntas espalhadas e uma por vez', () => {
  const config = normalizeReminders({ lesson: true, lessonHour: 8, questions: 3, startHour: 9, endHour: 21 });
  assert.deepEqual(questionSlots(config), [11 * 60, 15 * 60, 19 * 60]);
  const at = (h, m = 0) => new Date(2026, 11, 9, h, m).getTime();
  assert.deepEqual(dueReminders(config, null, at(7)).lesson, false);
  assert.equal(dueReminders(config, null, at(8, 5)).lesson, true);
  assert.equal(dueReminders(config, { date: '2026-12-09', lesson: true, asked: 0 }, at(8, 5)).lesson, false);
  // Às 18h, com nada perguntado ainda, sai só a primeira; as outras nos próximos avisos.
  assert.equal(dueReminders(config, { date: '2026-12-09', lesson: true, asked: 0 }, at(18)).question, 0);
  assert.equal(dueReminders(config, { date: '2026-12-09', lesson: true, asked: 3 }, at(18)).question, -1);
  // Outro dia começa do zero.
  assert.equal(dueReminders(config, { date: '2026-12-08', lesson: true, asked: 3 }, at(12)).question, 0);
  assert.equal(normalizeReminders({ questions: 50, startHour: 20, endHour: 10 }).questions, POOL_SIZE);
  assert.equal(normalizeReminders({ startHour: 20, endHour: 10 }).endHour, 21);
});
