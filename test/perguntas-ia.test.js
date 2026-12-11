import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { mergeRatings, pickQuestions, preference, recordAnswer, scenarioQuestions } from '../extension/lib/daily.js';
import { acceptQuestions, askClaude, buildPrompt, howMany, NEW_PER_DAY } from '../scripts/perguntas-ia.mjs';

const LESSONS = ['fila', 'cache'].map((id) => ({ id, title: `Aula ${id}`, area: 'arquitetura', steps: [{ title: 'início' }] }));
const raw = (id, lessonId, q) => ({ id, lessonId, topic: lessonId, q, options: ['a', 'b', 'c'], answer: 1, why: 'porque' });
const BANK = {
  questions: [
    raw('f1', 'fila', 'Uma fila recebe mil mensagens por segundo. Como escalar o consumo?'),
    raw('f2', 'fila', 'A fila acumula mensagens e o consumo não acompanha. O que fazer?'),
    raw('c1', 'cache', 'O produto expira e todos vão ao banco. Como evitar?'),
    raw('c2', 'cache', 'Qual chave guardar para o produto mais vendido?'),
  ],
};
const QUESTIONS = scenarioQuestions(BANK, LESSONS);

test('notas: vale a mais recente entre os aparelhos; responder de novo não apaga as notas', () => {
  const ratings = mergeRatings({ ratings: { x: { value: 3, at: 10 } } }, { ratings: { x: { value: 1, at: 20 }, y: { value: 9, at: 5 } } });
  assert.deepEqual(ratings, { x: { value: 1, at: 20 } });
  const file = recordAnswer({ ratings: { x: { value: 3, at: 1 } }, history: [1] }, 'k', true, 2);
  assert.deepEqual(file.ratings, { x: { value: 3, at: 1 } });
  assert.deepEqual(file.history, [1]);
});

test('o lote puxa as parecidas com as de nota 3 e deixa as parecidas com as de nota 1 para o fim', () => {
  const order = (ratings) => pickQuestions({ lessons: LESSONS, trail: { lessons: [] }, scenarios: QUESTIONS, ratings, date: '2026-12-10', size: 2, history: { 'cenario:f1': '2026-12-09', 'cenario:c1': '2026-12-09' } }).map((q) => q.key);
  assert.equal(order({ 'cenario:f1': { value: 3, at: 1 } })[0], 'cenario:f2');
  assert.equal(order({ 'cenario:c1': { value: 3, at: 1 } })[0], 'cenario:c2');
  assert.equal(order({ 'cenario:f1': { value: 1, at: 1 } })[0], 'cenario:c2');
  // Criada pelas notas e ainda não perguntada: sai antes.
  const withAi = scenarioQuestions({ questions: [...BANK.questions, { ...raw('ia1', 'cache', 'Nova?'), source: 'ia' }] }, LESSONS);
  assert.equal(pickQuestions({ lessons: LESSONS, trail: { lessons: [] }, scenarios: withAi, ratings: { 'cenario:f1': { value: 3, at: 1 } }, date: '2026-12-10' })[0].key, 'cenario:ia1');
  const own = preference({ 'cenario:f1': { value: 3, at: 1 } }, QUESTIONS);
  assert.equal(own(QUESTIONS[0]), 0);
  assert.ok(own(QUESTIONS[1]) > own(QUESTIONS[2]));
  const score = preference({ 'cenario:f1': { value: 2, at: 1 } }, QUESTIONS);
  assert.equal(score(QUESTIONS[1]), 0);
});

test('só cria com alguma nota 3, uma vez por dia e sem acumular', () => {
  const ratings = { 'cenario:f1': { value: 3, at: 1 } };
  const base = { bank: BANK, ratings, questions: QUESTIONS, date: '2026-12-10' };
  assert.equal(howMany(base), NEW_PER_DAY);
  assert.equal(howMany({ ...base, ratings: {} }), 0);
  const made = (n, createdAt) => Array.from({ length: n }, (_, i) => ({ ...raw(`ia${i}`, 'fila', `q${i}`), source: 'ia', createdAt }));
  assert.equal(howMany({ ...base, bank: { questions: made(1, '2026-12-10') } }), 0);
  assert.equal(howMany({ ...base, bank: { questions: made(6, '2026-12-01') } }), 0);
  assert.equal(howMany({ ...base, bank: { questions: made(6, '2026-12-01') }, asked: { 'cenario:ia0': '2026-12-02' } }), NEW_PER_DAY);
});

test('o pedido leva as de nota 3 como modelo e as de nota 1 como o que evitar', () => {
  const prompt = buildPrompt({ count: 3, ratings: { 'cenario:f1': { value: 3, at: 1 }, 'cenario:c2': { value: 1, at: 1 } }, questions: QUESTIONS, lessons: LESSONS });
  const [liked, rest] = prompt.split('Estas receberam nota 1');
  assert.ok(liked.includes('mil mensagens') && !liked.includes('mais vendido'));
  assert.ok(rest.includes('mais vendido') && rest.includes('fila: Aula fila'));
});

test('confere o que voltou: descarta as inválidas e as repetidas, e embaralha sem perder a certa', () => {
  const good = { topic: 'Filas', lessonId: 'fila', q: 'Um pedido entra duas vezes no processamento noturno. Qual defesa usar?', options: ['x', 'certa', 'z'], answer: 1, why: 'p' };
  const list = [
    good,
    { ...good, lessonId: 'nao-existe', q: 'outra coisa bem diferente' },
    { ...good, options: ['x', 'x', 'z'], q: 'mais uma totalmente nova' },
    { ...good, answer: 7, q: 'sem resposta certa aqui' },
    { ...good, q: BANK.questions[0].q },
    good,
  ];
  const out = acceptQuestions(list, { lessons: LESSONS, existing: QUESTIONS, date: '2026-12-10', count: 3, random: () => 0 });
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'ia-2026-12-10-1');
  assert.notEqual(out[0].answer, 1);
  assert.equal(out[0].options[out[0].answer], 'certa');
  assert.deepEqual(acceptQuestions('nada', { lessons: LESSONS, existing: [], date: 'x', count: 3 }), []);
});

test('o exemplo em código: sem cercas; grande demais, fica só a pergunta', () => {
  const good = { topic: 'Filas', lessonId: 'fila', q: 'Um pedido entra duas vezes no processamento noturno. Qual defesa usar?', options: ['x', 'certa', 'z'], answer: 1, why: 'p' };
  const accept = (extra) => acceptQuestions([{ ...good, ...extra }], { lessons: LESSONS, existing: [], date: '2026-12-10', count: 1 })[0];
  const out = accept({ code: '```sql\r\nSELECT 1;\r\n  SELECT 2;\r\n```', fix: 'linha\n'.repeat(40) });
  assert.equal(out.code, 'SELECT 1;\n  SELECT 2;');
  assert.ok(!('fix' in out));
  assert.ok(!('code' in accept({})));
});

test('o contexto vem antes do exemplo, com os fluxos à parte, e a regra depois do porquê', () => {
  const good = { ...raw('', 'fila', 'Um pedido entra duas vezes no processamento noturno. Qual defesa usar?'), context: 'Uma **fila** guarda mensagens.', keep: 'Repita sem medo.' };
  const accept = (extra) => acceptQuestions([{ ...good, ...extra }], { lessons: LESSONS, existing: [], date: '2026-12-10', count: 1 })[0];
  assert.equal(accept({ code: 'A ──► B\n\nx();\n\ny();' }).code, 'Uma **fila** guarda mensagens.\n\n```fluxo\nA ──► B\n```\n\n```\nx();\n\ny();\n```');
  assert.equal(accept({}).code, 'Uma **fila** guarda mensagens.\n\n```\n\n```');
  assert.equal(accept({}).why, 'porque\n\n**Para guardar:** Repita sem medo.');
  assert.equal(accept({ context: 'x'.repeat(900) }), undefined);
});

test('o Claude Code roda sem ferramentas; erro dele vira erro com o motivo', async () => {
  const fake = (reply, calls = []) => (exe, args) => {
    calls.push(args);
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {} });
    setImmediate(() => {
      child.stdout.end(JSON.stringify(reply));
      child.stdout.on('end', () => child.emit('close', 0));
    });
    return child;
  };
  const calls = [];
  assert.deepEqual(await askClaude('p', { exe: 'claude', run: fake({ structured_output: { questions: [{ q: 1 }] } }, calls) }), [{ q: 1 }]);
  assert.equal(calls[0][calls[0].indexOf('--tools') + 1], '');
  await assert.rejects(askClaude('p', { exe: 'claude', run: fake({ is_error: true, result: 'limite de uso' }) }), /limite de uso/);
});

test('a dificuldade de 1 a 5 é guardada; outra coisa, não', () => {
  const list = [{ ...raw('', 'fila', 'Um disco cheio derruba o banco?'), difficulty: 4 }, { ...raw('', 'cache', 'Quanto custa a memória extra?'), difficulty: 'alta' }];
  const [a, b] = acceptQuestions(list, { lessons: LESSONS, existing: [], date: '2026-12-11', count: 6 });
  assert.equal(a.difficulty, 4);
  assert.ok(!('difficulty' in b));
});
