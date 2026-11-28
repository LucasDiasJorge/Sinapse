import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROFILES, detectProfile, resolveMode } from '../extension/lib/performance.js';

test('desempenho: o perfil automático vem do hardware (memória em GB do Chrome, até 8, e núcleos lógicos)', () => {
  assert.equal(detectProfile({ memory: 8, cores: 16 }), 'forte');
  assert.equal(detectProfile({ memory: 8, cores: 8 }), 'forte');
  assert.equal(detectProfile({ memory: 8, cores: 6 }), 'medio');
  assert.equal(detectProfile({ memory: 4, cores: 16 }), 'leve');
  assert.equal(detectProfile({ memory: 2, cores: 2 }), 'leve');
  // Sem a memória (outros navegadores), vale só a CPU; sem nada, o perfil de sempre.
  assert.equal(detectProfile({ cores: 4 }), 'leve');
  assert.equal(detectProfile({ cores: 6 }), 'medio');
  assert.equal(detectProfile({}), 'forte');
  assert.equal(resolveMode('leve', { memory: 8, cores: 16 }), 'leve', 'a escolha manual vale mais que o hardware');
  assert.equal(resolveMode('auto', { memory: 2, cores: 2 }), 'leve');
  assert.equal(resolveMode('turbo', { memory: 8, cores: 16 }), 'forte', 'valor desconhecido: automático');
});

test('desempenho: do forte ao fraco, cada limite só diminui; o forte é o projeto como estava', () => {
  const { forte, medio, leve } = PROFILES;
  assert.deepEqual([forte.graph, forte.pdf.ahead, forte.pdf.keep, forte.pdf.maxPixels, forte.readAheadSeconds, forte.parallelReads, forte.parallelUpdates], [{ dpr: 2, ticksPerFrame: 10, frameBudgetMs: 10, labels: 250, alphaDecay: 0.0228 }, 2, 6, 12e6, 45, 2, 4]);
  assert.ok(forte.wallpaper && forte.motion && forte.autoScore && forte.blur === 'all' && !forte.lazyLists);
  const numbers = (p) => [p.graph.dpr, p.graph.ticksPerFrame, p.graph.frameBudgetMs, p.graph.labels, p.pdf.ahead, p.pdf.keep, p.pdf.maxPixels, p.pdf.dpr, p.readAheadSeconds, p.parallelReads, p.parallelUpdates];
  for (const [bigger, smaller] of [[forte, medio], [medio, leve]]) {
    numbers(smaller).forEach((value, i) => assert.ok(value <= numbers(bigger)[i], `${smaller.id}[${i}]`));
    // Quanto mais fraco, mais rápido o grafo assenta.
    assert.ok(smaller.graph.alphaDecay > bigger.graph.alphaDecay);
  }
  assert.ok(!leve.wallpaper && !leve.motion && !leve.autoScore && leve.blur === 'none' && leve.parallelReads === 1);
});
