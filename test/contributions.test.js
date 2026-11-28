import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, boardWeeks, commitAnswer, levelOf, levelThresholds, nextMilestone, parseContributionsHtml, periodStart, periodStats, streaks, untilMidnight } from '../extension/lib/contributions.js';

/** Dias seguidos com contribuição de start a end (inclusive), com a contagem de cada um. */
const run = (start, end, count = 2) => {
  const out = {};
  for (let d = start; d <= end; d = addDays(d, 1)) out[d] = count;
  return out;
};

test('a página pública vira a contagem de cada dia, pelo tool-tip de cada célula', () => {
  const html = `<table><tr>
    <td tabindex="0" data-ix="0" style="width: 10px" data-date="2026-01-04" id="contribution-day-component-0-1" data-level="1" class="ContributionCalendar-day"></td>
    <td data-date="2026-01-05" id="contribution-day-component-1-1" data-level="0" class="ContributionCalendar-day"></td>
    <td data-date="2026-01-06" id="contribution-day-component-2-1" data-level="4" class="ContributionCalendar-day"></td>
  </tr></table>
  <tool-tip id="tooltip-a" for="contribution-day-component-0-1" popover="manual" class="sr-only">2 contributions on January 4th.</tool-tip>
  <tool-tip id="tooltip-b" for="contribution-day-component-1-1" popover="manual" class="sr-only">No contributions on January 5th.</tool-tip>
  <tool-tip id="tooltip-c" for="contribution-day-component-2-1" popover="manual" class="sr-only">1,204 contributions on January 6th.</tool-tip>`;
  assert.deepEqual(parseContributionsHtml(html), { '2026-01-04': 2, '2026-01-05': 0, '2026-01-06': 1204 });
  // Sem os tool-tips, o nível da cor ainda diz se houve contribuição.
  assert.deepEqual(parseContributionsHtml('<td data-date="2026-02-01" id="x" data-level="3"></td><td data-date="2026-02-02" id="y" data-level="0"></td>'), { '2026-02-01': 3, '2026-02-02': 0 });
});

test('sequências: a atual continua viva sem a contribuição de hoje, e a maior atravessa a virada do ano', () => {
  const days = { ...run('2023-02-25', '2026-11-26'), '2026-11-27': 0, ...run('2022-01-01', '2022-01-10') };
  const s = streaks(days, '2026-11-27');
  assert.deepEqual(s.current, { length: 1371, start: '2023-02-25', end: '2026-11-26', today: false });
  assert.deepEqual(s.longest, { length: 1371, start: '2023-02-25', end: '2026-11-26' });
  // Com a contribuição de hoje, ela conta.
  assert.deepEqual(streaks({ ...days, '2026-11-27': 3 }, '2026-11-27').current, { length: 1372, start: '2023-02-25', end: '2026-11-27', today: true });
  // Sem contribuição ontem nem hoje, a sequência zerou; a maior fica.
  const broken = streaks({ ...days, '2026-11-26': 0 }, '2026-11-27');
  assert.equal(broken.current.length, 0);
  assert.equal(broken.longest.length, 1370);
  // Dias futuros (o calendário vai até 31/12) não contam.
  assert.equal(streaks({ ...run('2026-11-20', '2026-11-27'), ...run('2026-11-28', '2026-12-31') }, '2026-11-27').longest.length, 8);
});

test('período: de 3 meses a desde o começo, ou desde o começo da sequência atual', () => {
  assert.equal(periodStart('1a', '2026-11-27'), '2025-11-28');
  assert.equal(periodStart('3m', '2026-11-27'), '2026-08-29');
  assert.equal(periodStart('5a', '2026-11-27', { first: '2021-01-01' }), '2021-11-28');
  assert.equal(periodStart('5a', '2026-11-27', { first: '2022-06-01' }), '2022-06-01');
  assert.equal(periodStart('tudo', '2026-11-27', { first: '2021-01-01' }), '2021-01-01');
  assert.equal(periodStart('sequencia', '2026-11-27', { streakStart: '2023-02-25' }), '2023-02-25');
});

test('o quadro: semanas de domingo a sábado, dias fora do período vazios e os meses no começo de cada um', () => {
  const days = run('2026-01-01', '2026-03-31', 1);
  const { weeks, months } = boardWeeks(days, '2026-01-01', '2026-03-31');
  // 01/01/2026 é uma quinta: a primeira semana começa no domingo, 28/12/2025, com os 4 primeiros dias vazios.
  assert.deepEqual(weeks[0].slice(0, 5), [null, null, null, null, { date: '2026-01-01', count: 1 }]);
  assert.equal(weeks.length, 14);
  assert.deepEqual(months.map((m) => [m.week, m.label]), [[0, 'jan 26'], [5, 'fev'], [9, 'mar']]);
  // O ano inteiro na grade (linhas alinhadas), só o período com dias.
  const year = boardWeeks(days, '2026-03-01', '2026-03-31', { gridFrom: '2026-01-01', gridTo: '2026-12-31' });
  assert.equal(year.weeks.length, 53);
  assert.equal(year.weeks.flat().filter(Boolean).length, 31);
  assert.equal(year.months.length, 12);
});

test('níveis pelos quartis dos dias com contribuição, estatísticas do período e a próxima marca', () => {
  const t = levelThresholds([0, 1, 1, 2, 3, 4, 6, 8, 20, 72]);
  assert.deepEqual(t, [1, 2, 4, 8]);
  assert.deepEqual([0, 1, 3, 4, 7, 8, 72].map((c) => levelOf(c, t)), [0, 1, 2, 3, 3, 4, 4]);
  assert.deepEqual(levelThresholds([]), [1, 2, 3, 4]);
  const stats = periodStats({ '2026-11-25': 3, '2026-11-26': 9, '2026-11-24': 0 }, '2026-11-24', '2026-11-27');
  assert.deepEqual(stats, { total: 12, days: 4, active: 2, activePct: 0.5, perActiveDay: 6, best: { date: '2026-11-26', count: 9 } });
  assert.deepEqual(nextMilestone(1371), { target: 1400, left: 29 });
  assert.deepEqual(nextMilestone(1400), { target: 1500, left: 100 });
  assert.deepEqual(nextMilestone(12), { target: 100, left: 88 });
});

test('"fiz commit hoje?": a resposta com e sem a contribuição de hoje, com a sequência e o tempo até a meia-noite', () => {
  const evening = new Date(2026, 10, 27, 18, 56);
  const days = run('2023-02-25', '2026-11-26');
  const no = commitAnswer({ ...days, '2026-11-27': 0 }, evening);
  assert.equal(no.done, false);
  assert.equal(no.streak, 1371);
  assert.equal(no.speech, 'Ainda não. Nenhuma contribuição hoje. A sequência de 1.371 dias termina à meia-noite: faltam 5 horas e 4 minutos.');
  assert.match(no.message, /alguns minutos para contar um push/);
  const yes = commitAnswer({ ...days, '2026-11-27': 3 }, evening);
  assert.equal(yes.done, true);
  assert.equal(yes.speech, 'Sim! Hoje você já tem 3 contribuições. Sequência de 1.372 dias.');
  assert.equal(yes.message, 'Hoje: 3 contribuições. Sequência de 1.372 dias. Faltam 28 dias para 1.400 dias.');
  // Sem sequência nenhuma, só o "ainda não".
  assert.equal(commitAnswer({}, evening).speech, 'Ainda não. Nenhuma contribuição hoje.');
  assert.equal(untilMidnight(new Date(2026, 10, 27, 23, 59, 30)), '1 minuto');
  assert.equal(untilMidnight(new Date(2026, 10, 27, 22, 0)), '2 horas');
});
