import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentPriorities, mergeWeeklyReviews, reviewDue, shiftWeek, weekDays, weekStart, weekSummary } from '../extension/lib/weekly.js';

const at = (key, hour = 12) => new Date(`${key}T${String(hour).padStart(2, '0')}:00:00`);

test('a semana vai de segunda a domingo, inclusive na virada do mês e do ano', () => {
  assert.equal(weekStart(at('2025-12-31')), '2025-12-29');
  assert.equal(weekStart(at('2026-01-04', 23)), '2025-12-29');
  assert.equal(weekStart(at('2026-01-05', 0)), '2026-01-05');
  assert.equal(shiftWeek('2025-12-29', 1), '2026-01-05');
  assert.deepEqual(weekDays('2025-12-29'), ['2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
});

test('os números da semana contam só o que caiu entre segunda e domingo', () => {
  const week = '2026-03-02';
  const inside = at('2026-03-04').getTime();
  const before = at('2026-03-01', 23).getTime();
  const after = at('2026-03-09', 0).getTime();
  const summary = weekSummary(week, {
    items: [
      { id: 'a', status: 'done', studiedAt: inside, createdAt: before, materials: [{ cards: [{ reviewedAt: inside }, { reviewedAt: before }] }] },
      { id: 'b', status: 'done', studiedAt: after, createdAt: inside },
      { id: 'c', status: 'doing', studiedAt: inside, createdAt: inside },
    ],
    notes: [{ createdAt: inside }, { createdAt: after }],
    projects: [{ id: 'p', updatedAt: inside }, { id: 'q', updatedAt: before }],
    studyLog: { '2026-03-01': 9999, '2026-03-02': 1800, '2026-03-05': 30, '2026-03-08': 3600 },
    contributions: { '2026-03-03': 2, '2026-03-08': 1, '2026-03-09': 5 },
  });
  assert.equal(summary.focusSeconds, 5430);
  assert.equal(summary.activeDays, 2, 'menos de 1 minuto não conta como dia de foco');
  assert.deepEqual(summary.studied.map((it) => it.id), ['a']);
  assert.equal(summary.added, 2);
  assert.equal(summary.notes, 1);
  assert.equal(summary.cards, 1);
  assert.deepEqual(summary.projects.map((p) => p.id), ['p']);
  assert.equal(summary.commits, 3);
  assert.equal(weekSummary(week, {}).commits, null, 'sem o quadro do GitHub, os commits ficam em aberto');
});

test('na sincronização fica a revisão editada por último de cada semana', () => {
  const merged = mergeWeeklyReviews(
    [{ week: '2026-03-02', wentWell: 'local', updatedAt: 5 }, { week: '2026-02-23', wentWell: 'antiga', updatedAt: 1 }],
    [{ week: '2026-03-02', wentWell: 'outra máquina', updatedAt: 9, priorities: ['a', 'a', 'b', 'c', 'd'] }, { week: 'lixo' }],
  );
  assert.deepEqual(merged.map((r) => [r.week, r.wentWell]), [['2026-03-02', 'outra máquina'], ['2026-02-23', 'antiga']]);
  assert.deepEqual(merged[0].priorities, ['a', 'b', 'c'], 'no máximo 3 prioridades, sem repetir');
});

test('o lembrete aparece de sexta a segunda até a semana ser revisada; as prioridades valem na semana seguinte', () => {
  assert.equal(reviewDue([], at('2026-03-04')), null, 'quarta: ainda não');
  assert.equal(reviewDue([], at('2026-03-06')), '2026-03-02');
  assert.equal(reviewDue([], at('2026-03-09')), '2026-03-02', 'segunda: a semana que acabou');
  assert.equal(reviewDue([{ week: '2026-03-02', doneAt: 1, priorities: [] }], at('2026-03-08')), null);

  const reviews = [{ week: '2026-03-02', doneAt: 1, priorities: ['a', 'b'] }];
  assert.deepEqual(currentPriorities(reviews, at('2026-03-11')), { week: '2026-03-02', priorities: ['a', 'b'] });
  assert.equal(currentPriorities(reviews, at('2026-03-18')), null, 'duas semanas depois já não valem');
  assert.equal(currentPriorities([{ week: '2026-03-02', doneAt: 0, priorities: ['a'] }], at('2026-03-11')), null, 'revisão não concluída');
});
