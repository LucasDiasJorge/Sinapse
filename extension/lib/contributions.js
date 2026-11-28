// 🟩 O quadro de contribuições do GitHub no Painel: a leitura da página pública de contribuições do perfil (a mesma que
// desenha o quadro do perfil), as sequências de dias seguidos (a atual e a maior), o período escolhido (de 3 meses a
// tudo, ou desde o começo da sequência atual), as semanas do quadro, os níveis de cor e as estatísticas do período.
// Funções puras; as datas são textos "AAAA-MM-DD" (o dia do calendário do GitHub), com as contas em UTC.

const DAY = 86_400_000;

export const BOARD_PERIODS = [
  { id: '3m', label: '3 meses', days: 91 },
  { id: '6m', label: '6 meses', days: 182 },
  { id: '1a', label: '1 ano', days: 365 },
  { id: '2a', label: '2 anos', days: 730 },
  { id: '3a', label: '3 anos', days: 1095 },
  { id: '5a', label: '5 anos', days: 1826 },
  { id: 'sequencia', label: 'Sequência atual' },
  { id: 'tudo', label: 'Desde o começo' },
];
export const DEFAULT_BOARD_PERIOD = '1a';
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const toTime = (date) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const pad = (n) => String(n).padStart(2, '0');
const fromTime = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
/** O dia a n dias de date (n negativo volta). */
export const addDays = (date, n) => fromTime(toTime(date) + n * DAY);
/** Quantos dias de a até b (b − a). */
export const daysBetween = (a, b) => Math.round((toTime(b) - toTime(a)) / DAY);
/** O dia de hoje no relógio deste computador. */
export const localToday = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/**
 * As contribuições de cada dia na página github.com/users/<login>/contributions: cada célula (data-date e id) tem um
 * tool-tip com o texto "3 contributions on…" ou "No contributions on…". { 'AAAA-MM-DD': contagem }.
 */
export function parseContributionsHtml(text) {
  const html = String(text || '');
  const dateOf = new Map();
  for (const m of html.matchAll(/<td\b[^>]*>/g)) {
    const date = m[0].match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/)?.[1];
    const id = m[0].match(/\bid="([^"]+)"/)?.[1];
    if (date && id) dateOf.set(id, date);
  }
  const days = {};
  for (const m of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const date = dateOf.get(m[1]);
    if (!date) continue;
    const count = m[2].match(/^\s*([\d.,]+)\s+contributions?\b/i);
    days[date] = count ? Number(count[1].replace(/[.,]/g, '')) : 0;
  }
  // Sem os tool-tips (o GitHub mudou?), cada dia ao menos conta como "com contribuição" pelo nível da cor.
  if (!Object.keys(days).length) {
    for (const m of html.matchAll(/<td\b[^>]*>/g)) {
      const date = m[0].match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/)?.[1];
      const level = Number(m[0].match(/\bdata-level="(\d)"/)?.[1] || 0);
      if (date) days[date] = level;
    }
  }
  return days;
}

/**
 * As sequências de dias seguidos com contribuição, até today. A atual continua viva enquanto o dia de hoje ainda não
 * tem contribuição (ela conta até ontem, como no perfil). { current: { length, start, end, today }, longest }.
 */
export function streaks(days = {}, today) {
  const has = (date) => (days[date] || 0) > 0;
  const dates = Object.keys(days).filter((d) => d <= today && has(d)).sort();
  let longest = { length: 0, start: '', end: '' };
  let run = null;
  for (const date of dates) {
    run = run && daysBetween(run.end, date) === 1 ? { ...run, end: date, length: run.length + 1 } : { start: date, end: date, length: 1 };
    if (run.length > longest.length) longest = run;
  }
  const end = has(today) ? today : addDays(today, -1);
  const current = { length: 0, start: '', end: '', today: has(today) };
  if (has(end)) {
    let start = end;
    while (has(addDays(start, -1))) start = addDays(start, -1);
    Object.assign(current, { length: daysBetween(start, end) + 1, start, end });
  }
  return { current, longest };
}

/** O primeiro dia do quadro para o período (do BOARD_PERIODS). first: o primeiro dia com dados (a conta). */
export function periodStart(period, today, { first = '', streakStart = '' } = {}) {
  if (period === 'tudo') return first || addDays(today, -364);
  if (period === 'sequencia') return streakStart || addDays(today, -90);
  const days = BOARD_PERIODS.find((p) => p.id === period)?.days || 365;
  const start = addDays(today, -(days - 1));
  return first && start < first ? first : start;
}

/**
 * As colunas do quadro, uma por semana (domingo a sábado, como no GitHub): cada dia { date, count }, ou null fora de
 * from…to. O quadro pode cobrir mais que o período (gridFrom…gridTo: o ano inteiro, para as linhas de cada ano ficarem
 * alinhadas). months: o rótulo do mês na coluna em que ele começa.
 */
export function boardWeeks(days, from, to, { gridFrom = from, gridTo = to } = {}) {
  const start = addDays(gridFrom, -new Date(toTime(gridFrom)).getUTCDay());
  const weeks = [];
  const months = [];
  for (let sunday = start; sunday <= gridTo; sunday = addDays(sunday, 7)) {
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(sunday, i);
      return date < from || date > to ? null : { date, count: days[date] || 0 };
    });
    const inGrid = Array.from({ length: 7 }, (_, i) => addDays(sunday, i)).filter((d) => d >= gridFrom && d <= gridTo);
    const firstOfMonth = inGrid.find((d) => d.slice(8) === '01') || (!weeks.length ? inGrid[0] : null);
    if (firstOfMonth) {
      const month = Number(firstOfMonth.slice(5, 7)) - 1;
      const label = month === 0 || !months.length ? `${MONTHS[month]} ${firstOfMonth.slice(2, 4)}` : MONTHS[month];
      months.push({ week: weeks.length, label });
    }
    weeks.push(week);
  }
  // Um rótulo encostado no seguinte (o primeiro mês pela metade) sai.
  const spaced = months.filter((m, i) => !months[i + 1] || months[i + 1].week - m.week >= 3);
  return { weeks, months: spaced };
}

/** Os limites dos níveis 1 a 4 (como no GitHub): os quartis das contagens dos dias com contribuição. */
export function levelThresholds(counts = []) {
  const positive = counts.filter((c) => c > 0).sort((a, b) => a - b);
  if (!positive.length) return [1, 2, 3, 4];
  const q = (p) => positive[Math.min(positive.length - 1, Math.floor(p * positive.length))];
  return [1, Math.max(2, q(0.25)), Math.max(3, q(0.5)), Math.max(4, q(0.75))];
}

/** O nível (0 a 4) de um dia, pelos limites de levelThresholds. */
export const levelOf = (count, thresholds) => (count <= 0 ? 0 : thresholds.filter((t) => count >= t).length);

/** O período em números: total, dias, dias ativos, média por dia ativo e o melhor dia. */
export function periodStats(days, from, to) {
  let total = 0;
  let active = 0;
  let best = { date: '', count: 0 };
  const span = daysBetween(from, to) + 1;
  for (let i = 0; i < span; i++) {
    const date = addDays(from, i);
    const count = days[date] || 0;
    total += count;
    if (count > 0) active++;
    if (count > best.count) best = { date, count };
  }
  return { total, days: span, active, activePct: span ? active / span : 0, perActiveDay: active ? total / active : 0, best };
}

/** A próxima marca da sequência (100, 200… e, depois de 1.000, a cada 100), com quantos dias faltam. */
export function nextMilestone(length) {
  const target = Math.max(100, Math.floor(length / 100) * 100 + 100);
  return { target, left: target - length };
}

const countText = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'contribuição' : 'contribuições'}`;
const daysText = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'dia' : 'dias'}`;

/** Quanto falta até a meia-noite, por extenso ("3 horas e 12 minutos", "40 minutos"). */
export function untilMidnight(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minutes = Math.max(1, Math.ceil((midnight - now) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h ? `${h} ${h === 1 ? 'hora' : 'horas'}` : '';
  const mins = m ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : '';
  return [hours, mins].filter(Boolean).join(' e ');
}

/**
 * A resposta de "fiz commit hoje?": done (houve contribuição hoje), o título e o texto da notificação e a frase para
 * falar. days: as contribuições por dia; now: a hora deste computador.
 */
export function commitAnswer(days = {}, now = new Date()) {
  const today = localToday(now);
  const count = days[today] || 0;
  const { current } = streaks(days, today);
  if (count > 0) {
    const goal = nextMilestone(current.length);
    const streakLine = `Sequência de ${daysText(current.length)}.`;
    return {
      done: true,
      count,
      streak: current.length,
      title: '✓ Commit de hoje feito',
      message: `Hoje: ${countText(count)}. ${streakLine} Faltam ${daysText(goal.left)} para ${daysText(goal.target)}.`,
      speech: `Sim! Hoje você já tem ${countText(count)}. ${streakLine}`,
    };
  }
  const left = untilMidnight(now);
  const risk = current.length ? `A sequência de ${daysText(current.length)} termina à meia-noite: faltam ${left}.` : '';
  return {
    done: false,
    count: 0,
    streak: current.length,
    title: '✗ Ainda sem commit hoje',
    message: `Nenhuma contribuição hoje. ${risk ? `${risk} ` : ''}(O GitHub pode levar alguns minutos para contar um push.)`,
    speech: `Ainda não. Nenhuma contribuição hoje.${risk ? ` ${risk}` : ''}`,
  };
}
