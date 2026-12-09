import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc } from '../extension/lib/search.js';
import { areaTime, askMyData, markTerms, questionTerms, stemOf } from '../extension/lib/knowledge.js';

test('a pergunta vira termos: sem o "o que eu sei sobre", sem palavras vazias e sem plural', () => {
  assert.deepEqual(questionTerms('O que eu sei sobre caches distribuídos?'), ['cache', 'distribuido']);
  assert.deepEqual(questionTerms('como funciona o isolamento de transações'), ['isolamento', 'transac']);
  assert.deepEqual(questionTerms('o que é?'), []);
  assert.equal(stemOf('índices'.normalize('NFD').replace(/[̀-ͯ]/g, '')), 'indice');
  assert.equal(stemOf('testes'), 'teste');
});

const docs = [
  makeDoc({ kind: 'content', id: 'c1', title: 'Livro de sistemas', text: 'Um cache guarda respostas. '.repeat(3) + 'O Redis é um cache distribuído usado por muita gente.' }),
  makeDoc({ kind: 'note', id: 'n1', title: 'cache no checkout', text: 'Anotei: cache no checkout precisa invalidar quando o preço muda.' }),
  makeDoc({ kind: 'study', id: 's1', title: 'Kafka', text: 'Destaque: partições ordenam mensagens.' }),
  makeDoc({ kind: 'lesson', id: 'l1', title: 'Caches: L1 e L2', text: 'Cacheamento em duas camadas, com Redis distribuído no meio.' }),
];

test('responde com os seus trechos, as anotações antes do material, e acha plural e prefixo', () => {
  const { terms, results } = askMyData(docs, 'o que eu sei sobre caches?');
  assert.deepEqual(terms, ['cache']);
  assert.deepEqual(results.map((r) => r.doc.id).sort(), ['c1', 'l1', 'n1']);
  assert.equal(results[0].doc.kind, 'note');
  assert.ok(results.find((r) => r.doc.id === 'l1'), 'acha "Caches" e "Cacheamento"');
  assert.match(results[0].passages[0].text, /invalidar/);
});

test('com vários termos, basta a maior parte; o documento com todos vem antes', () => {
  const { results } = askMyData(docs, 'cache redis distribuído');
  assert.deepEqual(results.map((r) => r.doc.id).slice(0, 2).sort(), ['c1', 'l1']);
  assert.ok(!results.some((r) => r.doc.id === 's1'));
  assert.equal(askMyData(docs, 'kubernetes').results.length, 0);
});

test('marca os termos no trecho, mesmo com acento', () => {
  assert.equal(markTerms('Transações e caches', ['transac', 'cache']), '<mark>Transaç</mark>ões e <mark>cache</mark>s');
  assert.equal(markTerms('cache e Cache', ['cache']), '<mark>cache</mark> e <mark>Cache</mark>');
  assert.equal(markTerms('Índice', ['indice']), '<mark>Índice</mark>');
});

test('tempo por área: focos + aulas lidas, comparado à trilha do objetivo', () => {
  const lessons = [
    { id: 'a1', area: 'dados', minutes: 10, steps: [{}, {}, {}, {}] },
    { id: 'a2', area: 'arquitetura', minutes: 10, steps: [{}, {}] },
    { id: 'a3', area: 'arquitetura', minutes: 10, steps: [{}, {}] },
  ];
  const items = [
    { category: 'dados', timeSpentSec: 1200, status: 'done' },
    { category: 'ia', timeSpentSec: 1800, status: 'doing' },
    { category: 'ia', timeSpentSec: 9999, status: 'discarded' },
  ];
  const progress = { a1: { done: 1, seen: 3, step: 3 }, a2: { done: 0, seen: 0, step: 0 } };
  const rows = areaTime({ items, lessons, progress, trail: { lessons: ['a2', 'a3', 'a1'] } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.dados.seconds, 1200 + 600);
  assert.equal(by.ia.seconds, 1800);
  assert.equal(by.arquitetura.seconds, 0);
  assert.equal(Math.round(by.arquitetura.goalShare * 100), 67);
  assert.equal(by.arquitetura.goalLessons, 2);
  assert.ok(by.arquitetura.gap > 0.6);
  assert.equal(by.ia.goalShare, 0);
  assert.equal(rows[0].id, 'dados');
});
