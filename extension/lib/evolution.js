// 📈 A evolução nas avaliações técnicas (meta.ratings, lib/rating.js): filtros (pergunta, período e IA), as séries da
// nota geral, de cada dimensão e da média da análise automática do código, a tendência (regressão linear, com R²),
// estatísticas, a comparação entre duas avaliações (dimensões e projetos que entraram ou saíram) e a exportação em
// CSV. Funções puras: o painel de Projetos (app/rating-panel.js) só desenha.
import { ratingTrack } from './rating.js';

const DAY = 86_400_000;
const MONTH_DAYS = 30.44;
// Menos que isto entre a primeira e a última avaliação, a tendência por mês seria extrapolação demais.
export const MIN_TREND_DAYS = 14;
export const PERIODS = { '30d': 30, '90d': 90, '12m': 365, tudo: 0 };
// As séries além das dimensões: a nota geral e a média da análise automática do código dos projetos avaliados.
export const OVERALL = 'overall';
export const CODE_MEAN = 'codigo';

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** As avaliações da pergunta (track de ratingTrack; '' = todas), do período e da IA ('' = todas), da mais antiga à mais recente. */
export function filterRatings(ratings = [], { track = '', period = 'tudo', provider = '' } = {}, now = Date.now()) {
  const days = PERIODS[period] || 0;
  const since = days ? now - days * DAY : 0;
  return ratings.filter((r) => (!track || ratingTrack(r.question) === track) && r.at >= since && (!provider || r.provider === provider)).sort((a, b) => a.at - b.at);
}

/** As perguntas já avaliadas: { track, question (a redação mais recente), count, last }, da usada por último à mais antiga. */
export function questionTracks(ratings = []) {
  const byTrack = new Map();
  for (const r of [...ratings].sort((a, b) => a.at - b.at)) {
    const track = ratingTrack(r.question);
    const entry = byTrack.get(track) || { track, question: r.question, count: 0, last: 0 };
    byTrack.set(track, { ...entry, question: r.question || entry.question, count: entry.count + 1, last: r.at });
  }
  return [...byTrack.values()].sort((a, b) => b.last - a.last);
}

/** As dimensões das avaliações: { code, name (o mais recente), count }, das mais frequentes às menos (empate: a ordem em que apareceram). */
export function dimensionKeys(ratings = []) {
  const byCode = new Map();
  ratings.forEach((r, index) =>
    r.attributes.forEach((a, position) => {
      const entry = byCode.get(a.code) || { code: a.code, name: a.name, count: 0, order: index * 100 + position };
      byCode.set(a.code, { ...entry, name: a.name || entry.name, count: entry.count + 1 });
    }),
  );
  return [...byCode.values()].sort((a, b) => b.count - a.count || a.order - b.order).map(({ code, name, count }) => ({ code, name, count }));
}

/** A média da análise automática do código dos projetos que a avaliação leu, ou null (avaliações antigas). */
export function codeMean(rating) {
  const scores = (rating.evaluated || []).map((p) => p.code).filter((v) => v != null);
  return scores.length ? Math.round(mean(scores)) : null;
}

/** O valor de uma série numa avaliação: a nota geral (OVERALL), a média do código (CODE_MEAN) ou a nota de uma dimensão. */
export function valueOf(rating, key = OVERALL) {
  if (key === OVERALL) return rating.overall;
  if (key === CODE_MEAN) return codeMean(rating);
  return rating.attributes.find((a) => a.code === key)?.score ?? null;
}

/** Os pontos de uma série: [{ at, id, score }], só onde há valor. */
export const seriesOf = (ratings = [], key = OVERALL) => ratings.map((r) => ({ at: r.at, id: r.id, score: valueOf(r, key) })).filter((p) => p.score != null);

/**
 * A tendência de uma série por mínimos quadrados: perMonth (pontos por mês), r2 (quanto a reta explica, de 0 a 1;
 * null com menos de 3 pontos ou série constante), delta (última − primeira), spanDays e reliable (span de pelo menos
 * MIN_TREND_DAYS). null com menos de 2 pontos ou todos no mesmo instante.
 */
export function linearTrend(points = []) {
  if (points.length < 2) return null;
  const xs = points.map((p) => (p.at - points[0].at) / DAY);
  const ys = points.map((p) => p.score);
  const mx = mean(xs);
  const my = mean(ys);
  const sxx = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0);
  if (!sxx) return null;
  const sxy = xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i] - my), 0);
  const syy = ys.reduce((sum, y) => sum + (y - my) ** 2, 0);
  const slope = sxy / sxx;
  const spanDays = Math.max(...xs) - Math.min(...xs);
  return {
    perMonth: slope * MONTH_DAYS,
    perDay: slope,
    intercept: my - slope * mx,
    r2: points.length >= 3 && syy ? (sxy * sxy) / (sxx * syy) : null,
    delta: ys.at(-1) - ys[0],
    n: points.length,
    spanDays,
    reliable: spanDays >= MIN_TREND_DAYS,
  };
}

/** n, média, desvio-padrão (amostral), mínimo, máximo e mediana; null sem valores. */
export function describe(values = []) {
  const v = values.filter(Number.isFinite);
  if (!v.length) return null;
  const sorted = [...v].sort((a, b) => a - b);
  const m = mean(v);
  const middle = Math.floor(sorted.length / 2);
  return {
    n: v.length,
    mean: m,
    sd: v.length > 1 ? Math.sqrt(v.reduce((sum, x) => sum + (x - m) ** 2, 0) / (v.length - 1)) : 0,
    min: sorted[0],
    max: sorted.at(-1),
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
  };
}

/** A dimensão mais forte e a mais fraca da avaliação ({ code, name, score }), ou null sem dimensões. */
export function extremes(rating) {
  const sorted = [...(rating?.attributes || [])].sort((a, b) => b.score - a.score);
  return sorted.length ? { strongest: sorted[0], weakest: sorted.at(-1) } : null;
}

const projectKey = (p) => p.id || `nome:${String(p.name || '').toLowerCase()}`;

/**
 * A avaliação comparada com outra (base): a diferença da nota geral; por dimensão (a união das siglas) { code, name,
 * now, before, delta }; os projetos que entraram, saíram e ficaram (null se alguma delas não guardou quais eram); e
 * por projeto a nota da IA de agora e de antes.
 */
export function compareRatings(current, base) {
  const before = new Map((base?.attributes || []).map((a) => [a.code, a]));
  const now = new Map(current.attributes.map((a) => [a.code, a]));
  const codes = [...new Set([...now.keys(), ...before.keys()])];
  const dimensions = codes.map((code) => {
    const a = now.get(code);
    const b = before.get(code);
    return { code, name: a?.name || b?.name || code, now: a?.score ?? null, before: b?.score ?? null, delta: a && b ? a.score - b.score : null };
  });
  let projects = null;
  if (base && current.evaluated?.length && base.evaluated?.length) {
    const was = new Set(base.evaluated.map((p) => p.id));
    const is = new Set(current.evaluated.map((p) => p.id));
    projects = { entered: current.evaluated.filter((p) => !was.has(p.id)), left: base.evaluated.filter((p) => !is.has(p.id)), kept: current.evaluated.filter((p) => was.has(p.id)) };
  }
  const oldScores = new Map((base?.projectScores || []).map((p) => [projectKey(p), p.score]));
  const projectScores = (current.projectScores || []).map((p) => {
    const old = oldScores.get(projectKey(p));
    return { ...p, before: old ?? null, delta: old == null ? null : p.score - old };
  });
  return { overall: base ? current.overall - base.overall : null, dimensions, projects, projectScores };
}

/** A nota que a IA deu a um projeto ao longo das avaliações: [{ at, id, score }]. */
export const projectSeries = (ratings = [], projectId) =>
  ratings.map((r) => ({ at: r.at, id: r.id, score: r.projectScores?.find((p) => p.id === projectId)?.score ?? null })).filter((p) => p.score != null);

const csvCell = (value) => {
  const s = String(value ?? '');
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const two = (n) => String(n).padStart(2, '0');
const localStamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** As avaliações em CSV (separado por ";" e com BOM, como o Excel em português abre): uma linha por avaliação, uma coluna por dimensão. */
export function ratingsCsv(ratings = []) {
  const dims = dimensionKeys(ratings).map((d) => d.code);
  const head = ['data', 'pergunta', 'ia', 'nota', 'nivel', 'projetos', 'codigo_medio', ...dims];
  const rows = ratings.map((r) => [localStamp(r.at), r.question, r.provider, r.overall, r.level, r.evaluated?.length || r.projects, codeMean(r) ?? '', ...dims.map((code) => valueOf(r, code) ?? '')]);
  return `\uFEFF${[head, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
