import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { advanceProgress, courseSummary, lessonState, mergeCourseProgress, nextLesson, normalizeCourseProgress, parseLessonFile, validateLesson, warmUp } from '../extension/lib/course.js';
import { BUILTIN_LESSONS } from '../extension/app/course/index.js';
import { scene, flow, link, server } from '../extension/app/course/kit.js';
import { findClaude, lessonPrompt, stageOf } from '../host/lessons.js';

test('as aulas que vêm com a Sinapse passam na conferência, têm área, tema e terminam num resumo', () => {
  assert.ok(BUILTIN_LESSONS.length >= 6);
  for (const lesson of BUILTIN_LESSONS) {
    assert.deepEqual(validateLesson(lesson), [], lesson.id);
    assert.ok(lesson.area && lesson.topic && lesson.order, lesson.id);
    assert.equal(lesson.steps.at(-1).chapter, 'recap', lesson.id);
  }
  const ids = BUILTIN_LESSONS.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a conferência acha ligação para nó inexistente, fluxo sem ligação, capítulo desconhecido e nó fora do palco', () => {
  const broken = {
    id: 'quebrada',
    title: 'Quebrada',
    level: 'iniciante',
    metrics: [],
    steps: [
      { short: 'a', chapter: 'problema', title: 'A', body: ['x'], scene: scene({ nodes: { a: server(100, 100, 'A') }, links: { l: link('a', 'b') }, flows: [flow('z')] }) },
      { short: 'b', chapter: 'inventado', title: 'B', body: ['y'], metrics: { p95: 1 }, scene: scene({ nodes: { a: server(740, 100, 'A') } }) },
    ],
  };
  const problems = validateLesson(broken);
  assert.ok(problems.some((p) => p.includes('ligação l')));
  assert.ok(problems.some((p) => p.includes('fluxo')));
  assert.ok(problems.some((p) => p.includes('capítulo desconhecido')));
  assert.ok(problems.some((p) => p.includes('métrica não declarada')));
  assert.ok(problems.some((p) => p.includes('sai do palco')));
});

test('figuras: um passo só com linha do tempo, gráfico ou células vale; faixa, tipo e tom errados são apontados', () => {
  const step = (sceneData) => ({ short: 'a', chapter: 'recap', title: 'A', body: ['x'], scene: sceneData });
  const lesson = (...steps) => ({ id: 'figuras', title: 'Figuras', level: 'iniciante', metrics: [], steps: [...steps, step({ chart: { type: 'bars', bars: [{ label: 'a', value: 1 }] } })] });
  const good = lesson(
    step({ timeline: { span: [0, 10], lanes: [{ id: 't1', label: 'T1' }, { id: 'db', label: 'Banco' }], items: [{ type: 'bar', lane: 't1', from: 1, to: 4 }, { type: 'msg', from: 't1', to: 'db', at: 2 }, { type: 'mark', at: 5, label: 'commit' }] } }),
    step({ cells: { log: { x: 380, y: 200, items: ['a', { t: 'b', tone: 'ok' }], pointers: [{ at: 1, label: 'leitor' }] } }, zones: { z: { x: 380, y: 200, w: 300, h: 100, label: 'Área' } } }),
    step({ chart: { type: 'line', series: [{ id: 's', points: [[1, 2], [3, 4]] }], refs: [{ value: 3, label: 'meta' }] } }),
  );
  assert.deepEqual(validateLesson(good), []);
  const bad = lesson(
    step({ timeline: { span: [0, 10], lanes: [{ id: 't1' }], items: [{ type: 'bar', lane: 'x', from: 1, to: 2 }, { type: 'onda', at: 1 }, { type: 'dot', lane: 't1', at: 12, tone: 'rosa' }] } }),
    step({ chart: { type: 'pizza' }, zones: { z: { x: 700, y: 200, w: 300, h: 100 } } }),
    step({}),
  );
  const problems = validateLesson(bad);
  for (const piece of ['lane existente', 'tipo desconhecido', 'fora do span', 'tom desconhecido rosa', 'gráfico de tipo desconhecido', 'área z sai do palco', 'sem diagrama']) {
    assert.ok(problems.some((p) => p.includes(piece)), piece);
  }
});

test('o arquivo de uma aula do workspace vira aula marcada com a origem, ou um erro legível', () => {
  const { origin, ...lesson } = BUILTIN_LESSONS[0];
  const ok = parseLessonFile(`﻿${JSON.stringify(lesson)}`, 'aulas/arquitetura/escalar.json');
  assert.equal(ok.lesson.origin, 'workspace');
  assert.equal(ok.lesson.path, 'aulas/arquitetura/escalar.json');
  assert.match(parseLessonFile('{ quebrado', 'aulas/x/y.json').error, /JSON inválido/);
  assert.match(parseLessonFile(JSON.stringify({ ...lesson, area: '' }), 'aulas/x/y.json').error, /sem área/);
  assert.match(parseLessonFile('[]', 'a.json').error, /não é uma aula/);
});

test('avançar guarda o passo e o mais longe; o último passo conclui a aula e voltar não desfaz', () => {
  let p = advanceProgress(null, 3, 10, 100);
  assert.deepEqual(p, { step: 3, seen: 3, done: 0, updatedAt: 100 });
  p = advanceProgress(p, 1, 10, 200);
  assert.equal(p.step, 1);
  assert.equal(p.seen, 3);
  assert.equal(lessonState(p), 'doing');
  p = advanceProgress(p, 99, 10, 300);
  assert.equal(p.step, 9);
  assert.equal(p.done, 300);
  p = advanceProgress(p, 0, 10, 400);
  assert.equal(p.done, 300);
  assert.equal(lessonState(p), 'done');
  assert.equal(lessonState(advanceProgress(null, 0, 10, 1)), 'new');
});

test('mesclar o progresso de duas máquinas: passo do mais recente, o mais longe e a conclusão ficam', () => {
  const local = { cache: { step: 2, seen: 5, done: 0, updatedAt: 10 }, filas: { step: 8, seen: 8, done: 50, updatedAt: 50 } };
  const incoming = { cache: { step: 4, seen: 4, done: 0, updatedAt: 20 }, filas: { step: 0, seen: 3, done: 0, updatedAt: 90 }, indices: { step: 1, seen: 1, done: 0, updatedAt: 5 }, 'Inválido!': {} };
  const merged = mergeCourseProgress(local, incoming);
  assert.deepEqual(merged.cache, { step: 4, seen: 5, done: 0, updatedAt: 20 });
  assert.equal(merged.filas.done, 50, 'concluída numa máquina continua concluída');
  assert.equal(merged.filas.step, 0);
  assert.ok(merged.indices);
  assert.equal(merged['Inválido!'], undefined);
  assert.deepEqual(normalizeCourseProgress(['x']), {});
  assert.deepEqual(normalizeCourseProgress({ a: { step: -3, seen: 'x' } }), { a: { step: 0, seen: 0, done: 0, updatedAt: 0 } });
});

test('o resumo de uma trilha sugere a aula em andamento mais recente, senão a primeira não feita', () => {
  const lessons = BUILTIN_LESSONS.filter((l) => l.area === 'arquitetura');
  const [first, second] = lessons;
  assert.equal(courseSummary(lessons, {}).resume.lesson.id, first.id);
  const done = { [first.id]: { step: 9, seen: 9, done: 1, updatedAt: 1 } };
  assert.equal(courseSummary(lessons, done).resume.lesson.id, second.id);
  const doing = { ...done, filas: { step: 2, seen: 2, done: 0, updatedAt: 5 }, [second.id]: { step: 1, seen: 1, done: 0, updatedAt: 3 } };
  const summary = courseSummary(lessons, doing);
  assert.equal(summary.resume.lesson.id, 'filas');
  assert.equal(summary.done, 1);
  assert.equal(summary.total, lessons.length);
  assert.equal(nextLesson(lessons, first.id).id, second.id);
  assert.equal(nextLesson(lessons, lessons.at(-1).id), null);
  assert.equal(courseSummary([], {}).resume, null);
});

test('host: o pedido à skill leva o id, o foco e o --refazer; as etapas saem dos usos de ferramenta', () => {
  assert.equal(lessonPrompt({ itemId: 'itm_a' }), '/criar-aula itm_a');
  assert.equal(lessonPrompt({ itemId: 'itm_a', focus: '  capítulo\n5 ', redo: true }), '/criar-aula itm_a foco: capítulo 5 --refazer');
  assert.equal(stageOf({ name: 'Bash', input: { command: 'node tools/estudoteca/scripts/aula-conteudo.mjs itm_a' } }), 'Preparando o texto do estudo');
  assert.equal(stageOf({ name: 'Bash', input: { command: 'node tools/estudoteca/scripts/check-aulas.mjs x' } }), 'Conferindo a aula');
  assert.equal(stageOf({ name: 'Write', input: { file_path: 'docs/estudoteca/aulas/a/b.json' } }), 'Escrevendo a aula');
  assert.equal(stageOf({ name: 'Glob', input: {} }), '');
});

test('host: acha o Claude Code no config, no PATH ou na extensão do VS Code mais nova', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sinapse-claude-'));
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const env = { PATH: '', USERPROFILE: home, HOME: home };
  assert.equal(findClaude({}, env), null);
  for (const version of ['2.1.9', '2.1.10']) {
    const dir = path.join(home, '.vscode', 'extensions', `anthropic.claude-code-${version}-win32-x64`, 'resources', 'native-binary');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, exe), '');
  }
  assert.match(findClaude({}, env), /2\.1\.10/, 'a versão mais nova, comparando os números');
  const onPath = path.join(home, 'bin');
  fs.mkdirSync(onPath);
  fs.writeFileSync(path.join(onPath, exe), '');
  assert.equal(findClaude({}, { ...env, PATH: onPath }), path.join(onPath, exe));
  const fixed = path.join(home, 'meu-claude.exe');
  fs.writeFileSync(fixed, '');
  assert.equal(findClaude({ claudeExe: fixed }, env), fixed);
  fs.rmSync(home, { recursive: true, force: true });
});

test('layout e campos do artigo: aceita os válidos e acusa os quebrados', () => {
  const base = {
    id: 'artigo-ok',
    title: 'Artigo',
    level: 'iniciante',
    metrics: [],
    layout: 'artigo',
    steps: [
      { short: 'a', chapter: 'contexto', title: 'A', body: ['x'], aside: 'nota', figure: { caption: 'Legenda' }, scene: scene({ nodes: { a: server(100, 100, 'A') } }) },
      { short: 'b', chapter: 'recap', title: 'B', body: ['y'], scene: scene({ nodes: { a: server(100, 100, 'A') } }) },
    ],
  };
  assert.deepEqual(validateLesson(base), []);
  const broken = { ...base, layout: 'revista', steps: [{ ...base.steps[0], figure: { caption: '' }, aside: 3 }, base.steps[1]] };
  const problems = validateLesson(broken);
  assert.ok(problems.some((p) => p.includes('layout desconhecido')));
  assert.ok(problems.some((p) => p.includes('figure precisa de caption')));
  assert.ok(problems.some((p) => p.includes('aside precisa ser texto')));
});

test('conteúdo extra da aula: aceita os campos válidos e acusa os quebrados', () => {
  const base = { id: 'extra', title: 'Extra', level: 'iniciante', steps: [0, 1].map((i) => ({ short: `P${i}`, chapter: 'contexto', title: `Passo ${i}`, body: ['texto'], scene: { nodes: { a: { kind: 'box', x: 380, y: 200, label: 'A' } } } })) };
  const good = structuredClone(base);
  Object.assign(good, { mistakes: [{ wrong: 'a', right: 'b' }], glossary: [{ term: 'a', def: 'b' }], recall: [{ q: 'a', a: 'b' }], further: ['livro'], sources: [{ title: 'RFC', url: 'https://www.rfc-editor.org/rfc/rfc9110', note: 'n' }], exercise: { title: 'Conte', intro: ['Situação'], hint: 'Pense', items: [{ q: ['1 + 1?'], a: ['2', '<ul><li>dois</li></ul>'] }] } });
  good.steps[1].check = { q: '?', options: ['a', 'b', 'c'], answer: 1, why: 'x', wrong: ['não a', '', 'não c'] };
  good.steps[0].more = [{ title: 'Por dentro', body: ['um', '<pre><code>x</code></pre>'] }];
  assert.deepEqual(validateLesson(good), []);
  const bad = structuredClone(base);
  Object.assign(bad, { mistakes: [{ wrong: 'a' }], glossary: 'x', recall: [{ q: '', a: 'b' }], further: [1] });
  bad.steps[1].more = [{ title: 'sem corpo', body: [] }];
  assert.equal(validateLesson(bad).length, 5);
});

test('aquecimento: uma pergunta de cada aula pedida, até três, sempre a mesma para a mesma aula', () => {
  const other = (id, recall) => ({ id, title: id, recall });
  const two = (id) => other(id, [{ q: `${id}1`, a: 'x' }, { q: `${id}2`, a: 'x' }]);
  const lessons = [two('a'), other('sem', undefined), two('b'), two('c'), two('d')];
  const pick = (id, requires) => warmUp({ id, requires }, lessons).map((w) => w.q);
  assert.deepEqual(pick('b', ['a', 'sem', 'sumiu', 'b', 'c', 'd']), ['a1', 'b1', 'c1']); // 'b' = 98, par: a primeira
  assert.deepEqual(pick('a', ['b']), ['b2']); // 'a' = 97, ímpar: a segunda
  assert.deepEqual(warmUp({ id: 'x' }, lessons), []);
});

test('exercício, fontes, palpite e opções erradas: acusa cada campo quebrado', () => {
  const base = { id: 'extra', title: 'Extra', level: 'iniciante', steps: [0, 1].map((i) => ({ short: `P${i}`, chapter: 'contexto', title: `Passo ${i}`, body: ['texto'], scene: { nodes: { a: { kind: 'box', x: 380, y: 200, label: 'A' } } } })) };
  const problems = (extra, check) => {
    const lesson = { ...structuredClone(base), ...extra };
    if (check) lesson.steps[0].check = { q: '?', options: ['a', 'b'], answer: 0, why: 'x', ...check };
    return validateLesson(lesson).length;
  };
  assert.equal(problems({ sources: [{ title: 'x', url: 'javascript:alert(1)' }] }), 1);
  assert.equal(problems({ sources: [{ title: 'x' }] }), 1);
  assert.equal(problems({ exercise: { title: 'x', items: [] } }), 1);
  assert.equal(problems({ exercise: { title: 'x', items: [{ q: ['a'], a: [] }] } }), 1);
  const guess = { q: '?', options: ['a', 'b'], answer: 1, step: 1, why: 'x' };
  assert.equal(problems({ guess }), 0);
  assert.equal(problems({ guess: { ...guess, answer: 2 } }), 1);
  assert.equal(problems({ guess: { ...guess, step: 2 } }), 1);
  assert.equal(problems({ guess: { ...guess, options: ['a'], answer: 0, why: '' } }), 1);
  assert.equal(problems({}, { wrong: ['', 'porque'] }), 0);
  assert.equal(problems({}, { wrong: ['porque', ''] }), 1);
  assert.equal(problems({}, { wrong: ['', 'porque', 'sobra'] }), 1);
});
