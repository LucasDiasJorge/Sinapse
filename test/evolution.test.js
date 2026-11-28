import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRating } from '../extension/lib/rating.js';
import { CODE_MEAN, OVERALL, codeMean, compareRatings, describe, dimensionKeys, extremes, filterRatings, linearTrend, questionTracks, ratingsCsv, seriesOf } from '../extension/lib/evolution.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 5, 1, 12);
const rating = (id, daysAgo, overall, { question = 'Como me saio como dev backend?', provider = 'claude', dims = {}, evaluated = [], projectScores = [] } = {}) =>
  normalizeRating({
    id,
    at: NOW - daysAgo * DAY,
    overall,
    question,
    provider,
    dimensoes: Object.entries(dims).map(([sigla, nota]) => ({ sigla, nome: sigla.toLowerCase(), nota })),
    evaluated,
    projectScores,
  });

test('filtros: a pergunta (sem diferença de pontuação), o período e a IA, da mais antiga à mais recente', () => {
  const list = [
    rating('c', 10, 66, { question: 'como me saio como Dev Backend??' }),
    rating('a', 200, 60),
    rating('b', 50, 62, { provider: 'chatgpt' }),
    rating('f', 5, 80, { question: 'E como frontend?' }),
  ];
  const track = 'como me saio como dev backend';
  assert.deepEqual(filterRatings(list, { track }, NOW).map((r) => r.id), ['a', 'b', 'c']);
  assert.deepEqual(filterRatings(list, { track, period: '90d' }, NOW).map((r) => r.id), ['b', 'c']);
  assert.deepEqual(filterRatings(list, { track, provider: 'claude' }, NOW).map((r) => r.id), ['a', 'c']);
  assert.deepEqual(filterRatings(list, { period: '30d' }, NOW).map((r) => r.id), ['c', 'f']);
  assert.deepEqual(
    questionTracks(list).map((t) => [t.question, t.count]),
    [['E como frontend?', 1], ['como me saio como Dev Backend??', 3]],
  );
});

test('tendência: pontos por mês pela reta dos mínimos quadrados, com R², e sem extrapolar poucos dias', () => {
  const month = 30.44;
  const points = [0, 1, 2, 3].map((i) => ({ at: NOW + i * month * DAY, score: 60 + 2 * i }));
  const trend = linearTrend(points);
  assert.ok(Math.abs(trend.perMonth - 2) < 1e-9);
  assert.ok(Math.abs(trend.r2 - 1) < 1e-9);
  assert.equal(trend.delta, 6);
  assert.equal(trend.reliable, true);
  // Com ruído, o R² cai; série constante não tem R²; dois pontos não têm R².
  const noisy = linearTrend([60, 66, 61, 67].map((score, i) => ({ at: NOW + i * month * DAY, score })));
  assert.ok(noisy.r2 > 0 && noisy.r2 < 1 && noisy.perMonth > 0);
  assert.equal(linearTrend([0, 1, 2].map((i) => ({ at: NOW + i * DAY * 20, score: 70 }))).r2, null);
  assert.equal(linearTrend([{ at: NOW, score: 60 }, { at: NOW + 40 * DAY, score: 70 }]).r2, null);
  // Três dias de diferença: a variação vale, a tendência por mês não é confiável.
  const short = linearTrend([{ at: NOW, score: 60 }, { at: NOW + 3 * DAY, score: 66 }]);
  assert.deepEqual([short.delta, short.reliable], [6, false]);
  assert.equal(linearTrend([{ at: NOW, score: 60 }]), null);
  assert.equal(linearTrend([{ at: NOW, score: 60 }, { at: NOW, score: 70 }]), null);
});

test('estatística descritiva, dimensões em ordem de frequência e a mais forte e a mais fraca', () => {
  assert.deepEqual(describe([60, 62, 64, 70]), { n: 4, mean: 64, sd: Math.sqrt(56 / 3), min: 60, max: 70, median: 63 });
  assert.equal(describe([]), null);
  assert.equal(describe([71]).sd, 0);
  const list = [rating('a', 30, 60, { dims: { ARQ: 55, TST: 40 } }), rating('b', 20, 62, { dims: { COD: 70, ARQ: 58 } }), rating('c', 10, 65, { dims: { ARQ: 61, COD: 72, SEG: 50 } })];
  assert.deepEqual(dimensionKeys(list).map((d) => [d.code, d.count]), [['ARQ', 3], ['COD', 2], ['TST', 1], ['SEG', 1]]);
  assert.deepEqual(seriesOf(list, 'COD').map((p) => p.score), [70, 72]);
  assert.deepEqual(seriesOf(list, OVERALL).map((p) => p.score), [60, 62, 65]);
  const ends = extremes(list[2]);
  assert.deepEqual([ends.strongest.code, ends.weakest.code], ['COD', 'SEG']);
  assert.equal(extremes(rating('x', 1, 50)), null);
});

test('comparação entre duas avaliações: dimensões (a união), projetos que entraram e saíram e a nota de cada projeto', () => {
  const base = rating('a', 30, 60, {
    dims: { ARQ: 55, TST: 40 },
    evaluated: [{ id: 'p1', name: 'Um', code: 60 }, { id: 'p2', name: 'Dois', code: 50 }],
    projectScores: [{ id: 'p1', name: 'Um', score: 58 }],
  });
  const now = rating('b', 1, 66, {
    dims: { ARQ: 61, COD: 70 },
    evaluated: [{ id: 'p1', name: 'Um', code: 70 }, { id: 'p3', name: 'Três', code: null }],
    projectScores: [{ id: 'p1', name: 'Um', score: 65 }, { id: 'p3', name: 'Três', score: 50 }],
  });
  const cmp = compareRatings(now, base);
  assert.equal(cmp.overall, 6);
  assert.deepEqual(cmp.dimensions.map((d) => [d.code, d.now, d.before, d.delta]), [['ARQ', 61, 55, 6], ['COD', 70, null, null], ['TST', null, 40, null]]);
  assert.deepEqual([cmp.projects.entered.map((p) => p.id), cmp.projects.left.map((p) => p.id), cmp.projects.kept.map((p) => p.id)], [['p3'], ['p2'], ['p1']]);
  assert.deepEqual(cmp.projectScores.map((p) => [p.id, p.score, p.before, p.delta]), [['p1', 65, 58, 7], ['p3', 50, null, null]]);
  assert.equal(codeMean(now), 70);
  assert.equal(codeMean(rating('old', 90, 62)), null);
  assert.deepEqual(seriesOf([base, now], CODE_MEAN).map((p) => p.score), [55, 70]);
  // Sem base (a primeira) ou avaliação antiga sem os projetos: sem diferenças de projetos.
  assert.equal(compareRatings(now, null).overall, null);
  assert.equal(compareRatings(now, rating('old', 90, 62)).projects, null);
});

test('CSV: com BOM, separado por ";", uma coluna por dimensão e o texto com ";" ou aspas entre aspas', () => {
  const list = [rating('a', 2, 60, { question: 'Backend; "pleno"?', dims: { ARQ: 55 } }), rating('b', 1, 64, { dims: { ARQ: 58, COD: 70 }, evaluated: [{ id: 'p', name: 'P', code: 66 }] })];
  const csv = ratingsCsv(list);
  assert.ok(csv.startsWith('\uFEFFdata;pergunta;ia;nota;nivel;projetos;codigo_medio;ARQ;COD\r\n'));
  const rows = csv.slice(1).trim().split('\r\n');
  assert.equal(rows.length, 3);
  assert.match(rows[1], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2};"Backend; ""pleno""\?";claude;60;;0;;55;$/);
  assert.match(rows[2], /;claude;64;;1;66;58;70$/);
});
