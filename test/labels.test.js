import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLabels, sampleLink, samplePath } from '../extension/app/course/labels.js';

const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
const left = { x: 0, y: 73, w: 100, h: 54 };
const right = { x: 140, y: 73, w: 100, h: 54 };
const across = sampleLink({ x: 105, y: 100 }, null, { x: 135, y: 100 });

// Os mesmos casos do LabelPlacerTest.kt.
test('rótulo que cabe entre os nós fica no meio, logo acima da seta', () => {
  const [r] = placeLabels([{ w: 20, h: 12, path: across }], { boxes: [left, right] });
  assert.deepEqual([r.x, r.y], [110, 85]);
});

test('rótulo mais largo que a seta sobe até não cobrir nenhuma caixa', () => {
  const [r] = placeLabels([{ w: 90, h: 12, path: across }], { boxes: [left, right] });
  assert.ok(!over(r, left) && !over(r, right));
  assert.ok(r.y + r.h <= 73 && r.y > 40);
});

test('dois rótulos na mesma altura não se cobrem, e o de uma seta em pé vai ao lado dela', () => {
  const [a, b] = placeLabels([{ w: 80, h: 12, path: sampleLink({ x: 0, y: 50 }, null, { x: 100, y: 50 }) }, { w: 80, h: 12, path: sampleLink({ x: 20, y: 52 }, null, { x: 120, y: 52 }) }]);
  assert.ok(!over(a, b));
  const [c] = placeLabels([{ w: 40, h: 12, path: sampleLink({ x: 50, y: 0 }, null, { x: 50, y: 100 }) }]);
  assert.ok(c.x > 50 || c.x + c.w < 50);
});

test('end fica perto da ponta sem sair do desenho', () => {
  const [r] = placeLabels([{ w: 60, h: 12, path: sampleLink({ x: 0, y: 50 }, null, { x: 300, y: 50 }), end: 'end' }], { view: { x: 0, y: 0, w: 300, h: 100 } });
  assert.ok(r.x > 200 && r.x + r.w <= 300);
});

test('a curva vira pontos igualmente espaçados', () => {
  const points = samplePath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 30 }], 4);
  assert.deepEqual(points.map((p) => [Math.round(p.x), Math.round(p.y)]), [[0, 0], [10, 0], [10, 10], [10, 20], [10, 30]]);
});
