import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_SCORE_HOURS, aiScore, needsAutoScore, newerPriority } from '../extension/lib/insights.js';

test('a nota do roadmap vale para qualquer objetivo; a da IA, só para o objetivo em que foi dada, e vence a do roadmap', () => {
  const settings = { mainGoal: 'Ser dev back-end' };
  const roadmap = { score: 9, reason: 'Base', goal: 'Roadmap Dev Sênior', at: 50, source: 'roadmap' };
  const ai = { score: 4, reason: 'Pouco ligado', goal: 'Ser dev back-end', at: 10 };
  assert.equal(aiScore({ aiPriority: roadmap }, settings), 9);
  assert.equal(aiScore({ aiPriority: ai }, settings), 4);
  assert.equal(aiScore({ aiPriority: ai }, { mainGoal: 'Outro objetivo' }), null);
  // Ao juntar as versões de duas máquinas, a nota da IA fica mesmo sendo mais antiga; entre duas da IA, a mais recente.
  assert.equal(newerPriority(roadmap, ai), ai);
  assert.equal(newerPriority(ai, roadmap), ai);
  assert.equal(newerPriority(ai, { ...ai, score: 6, at: 20 }).score, 6);
  assert.equal(newerPriority(null, roadmap), roadmap);
});

test('o conteúdo pede a nota da IA ao ser adicionado: sem nota, fora dos descartáveis e salvo há menos de 24 horas', () => {
  const now = Date.UTC(2026, 10, 23, 12);
  const item = { status: 'todo', aiPriority: null, createdAt: now - 60_000 };
  assert.equal(needsAutoScore(item, now), true);
  assert.equal(needsAutoScore({ ...item, aiPriority: { score: 5 } }, now), false);
  assert.equal(needsAutoScore({ ...item, status: 'discarded' }, now), false);
  assert.equal(needsAutoScore({ ...item, createdAt: now - AUTO_SCORE_HOURS * 3_600_000 }, now), false);
});
