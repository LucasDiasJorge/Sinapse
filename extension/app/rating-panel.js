// 📈 O painel da evolução técnica, na tela de Projetos: as avaliações que a IA faz do código dos projetos escolhidos,
// analisadas como dados. Em cima, a pergunta, os projetos da avaliação e os botões que pedem a nota no navegador ao
// lado. Os filtros (pergunta, período e IA) valem para tudo embaixo: os indicadores (a nota, a tendência por mês com
// R², média e desvio, a dimensão mais forte e a mais fraca, a média da análise automática do código), o gráfico no
// tempo (nota geral, análise do código e cada dimensão, com a reta da tendência), as dimensões comparadas com outra
// avaliação, o mapa de calor, a nota de cada projeto, a análise da IA e o histórico (com exportação em CSV). Clicar
// numa avaliação (no gráfico, no mapa ou no histórico) mostra ela em tudo. O campo da pergunta não é redesenhado
// enquanto se escreve nele; os filtros e as séries ficam guardados neste computador.
import { html } from '../lib/dom.js';
import { AI_PROVIDERS, providerOf } from '../lib/ai.js';
import { previousRating, ratingTrack } from '../lib/rating.js';
import { CODE_MEAN, OVERALL, PERIODS, codeMean, compareRatings, describe, dimensionKeys, extremes, filterRatings, linearTrend, questionTracks, ratingsCsv, seriesOf, valueOf } from '../lib/evolution.js';
import { downloadText, formatDate, relativeTime, uniqueStrings } from '../lib/util.js';
import * as store from './store.js';
import { sparkline } from './charts.js';
import { SOFT_LIMIT } from './project-picker.js';
import { askRating, cancelRating, chooseRatingProjects, copyRatingPrompt, deleteRating, onRatingJob, pasteRating, ratingJob, ratingProjects, ratingQuestion, ratings, takeRatingNow } from './rating-ai.js';
import { confirmDialog, toast } from './ui.js';

const PREFS_KEY = 'estudoteca:evolucao';
const PALETTE = ['#4cc2ff', '#f59e0b', '#22c55e', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#84cc16', '#eab308', '#6366f1'];
const PERIOD_LABELS = { '30d': '30 dias', '90d': '90 dias', '12m': '12 meses', tudo: 'Tudo' };
const CHART_H = 240;
const MARGIN = { left: 36, right: 16, top: 14, bottom: 28 };
const HEAT_COLUMNS = 24;

const round = (value) => Math.round(value * 10) / 10;
const number = (value, digits = 1) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (value, digits = 0) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${number(Math.abs(value), digits)}`;
const deltaTone = (delta) => (delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-same');
const deltaText = (delta) => (delta > 0 ? `▲ ${delta}` : delta < 0 ? `▼ ${-delta}` : '=');
const providerName = (id) => AI_PROVIDERS[id]?.name || (id === 'colada' ? 'colada' : id || '');
const shortDate = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      track: typeof saved.track === 'string' ? saved.track : null,
      period: PERIODS[saved.period] != null ? saved.period : 'tudo',
      provider: typeof saved.provider === 'string' ? saved.provider : '',
      // Lista vazia vale: tudo desmarcado em "Exibir" continua desmarcado ao voltar à tela.
      series: Array.isArray(saved.series) ? saved.series.filter((key) => typeof key === 'string') : [OVERALL, CODE_MEAN],
      collapsed: !!saved.collapsed,
    };
  } catch {
    return { track: null, period: 'tudo', provider: '', series: [OVERALL, CODE_MEAN], collapsed: false };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Sem localStorage: os filtros valem só até fechar a tela.
  }
}

/** A cor de cada série: a nota geral na cor de destaque, a análise do código em cinza e as dimensões na paleta (pela ordem de todas). */
function seriesColor(key, allDims) {
  if (key === OVERALL) return 'var(--accent-ink)';
  if (key === CODE_MEAN) return 'var(--text-dim)';
  const index = allDims.findIndex((d) => d.code === key);
  return PALETTE[Math.max(0, index) % PALETTE.length];
}

/** O nome da série, por extenso (a sigla da dimensão só identifica a série entre as avaliações; não aparece). */
function seriesLabel(key, allDims) {
  if (key === OVERALL) return 'Nota geral';
  if (key === CODE_MEAN) return 'Código (análise)';
  const dim = allDims.find((d) => d.code === key);
  return dim?.name || dim?.code || key;
}

// ---------- indicadores ----------

function trendTile(trend, mixed) {
  if (!trend) return { value: '—', sub: 'a partir de 2 avaliações', tone: '' };
  const note = mixed ? ' · perguntas misturadas' : '';
  if (!trend.reliable) {
    return { value: `${signed(trend.delta)} pts`, sub: `em ${plural(Math.max(1, Math.round(trend.spanDays)), 'dia', 'dias')}: pouco tempo para medir por mês${note}`, tone: deltaTone(trend.delta) };
  }
  const fit = trend.r2 == null ? '' : ` · R² ${number(trend.r2, 2)}`;
  return { value: `${signed(trend.perMonth, 1)} /mês`, sub: `${plural(trend.n, 'avaliação', 'avaliações')}${fit}${note}`, tone: deltaTone(Math.round(trend.perMonth * 10)) };
}

function kpisHtml(list, shown, mixed) {
  const previous = previousRating(ratings(), shown);
  const delta = previous ? shown.overall - previous.overall : null;
  const trend = trendTile(linearTrend(seriesOf(list, OVERALL)), mixed);
  const stats = describe(list.map((r) => r.overall));
  const ends = extremes(shown);
  const code = codeMean(shown);
  const analyzed = (shown.evaluated || []).filter((p) => p.code != null).length;
  const tile = (label, value, sub, tone = '', hint = '') => html`<div class="ev-kpi ${tone}" title="${hint}"><span class="ev-kpi-label">${label}</span><b class="ev-kpi-value">${value}</b><span class="ev-kpi-sub">${sub}</span></div>`;
  return html`
    ${tile('Nota', html`${String(shown.overall)}${delta != null ? html` <small class="delta ${deltaTone(delta)}">${deltaText(delta)}</small>` : ''}`, [shown.position, shown.level].filter(Boolean).join(' · ') || formatDate(shown.at), '', previous ? `Antes: ${previous.overall}, em ${formatDate(previous.at)}` : 'Primeira avaliação desta pergunta')}
    ${tile('Tendência', trend.value, trend.sub, trend.tone, 'Reta dos mínimos quadrados da nota geral nas avaliações filtradas; o R² diz quanto a reta explica (de 0 a 1)')}
    ${tile('Média ± desvio', stats ? `${number(stats.mean)} ± ${number(stats.sd)}` : '—', stats ? `de ${stats.min} a ${stats.max} · mediana ${number(stats.median)}` : '', '', 'Da nota geral nas avaliações filtradas')}
    ${tile('Mais forte', ends ? String(ends.strongest.score) : '—', ends ? ends.strongest.name || ends.strongest.code : 'sem dimensões', 'is-strong', ends ? `${ends.strongest.name || ends.strongest.code}: ${ends.strongest.score}` : '')}
    ${tile('A melhorar', ends ? String(ends.weakest.score) : '—', ends ? ends.weakest.name || ends.weakest.code : 'sem dimensões', 'is-weak', ends ? `${ends.weakest.name || ends.weakest.code}: ${ends.weakest.score}` : '')}
    ${tile('Código (análise)', code != null ? String(code) : '—', code != null ? `média de ${plural(analyzed, 'projeto', 'projetos')}` : 'sem a análise do código nesta avaliação', '', 'A média da análise automática do código dos projetos avaliados, na hora da avaliação')}`;
}

// ---------- gráfico ----------

function timeTicks(first, last, count) {
  if (last <= first) return [first];
  return Array.from({ length: count }, (_, i) => first + ((last - first) * i) / (count - 1));
}

function tickLabel(ms, span) {
  const d = new Date(ms);
  if (span < 2 * 86_400_000) return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (span < 400 * 86_400_000) return shortDate(ms);
  return d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
}

/** O gráfico das séries visíveis no tempo, na largura medida. Devolve o SVG e o modelo para o cursor (hover). */
function buildChart(list, visible, allDims, width, shownId) {
  const W = Math.max(300, Math.round(width));
  const series = visible
    .map((key) => ({ key, color: seriesColor(key, allDims), label: seriesLabel(key, allDims), points: seriesOf(list, key) }))
    .filter((s) => s.points.length);
  if (!series.length) return { svg: html`<p class="ev-muted ev-chart-empty">Nada marcado em "Exibir": marque a nota geral ou uma dimensão.</p>`, model: null };
  const values = series.flatMap((s) => s.points.map((p) => p.score));
  let lo = Math.max(0, Math.floor((Math.min(...values) - 4) / 10) * 10);
  let hi = Math.min(100, Math.ceil((Math.max(...values) + 4) / 10) * 10);
  if (hi - lo < 20) {
    lo = Math.max(0, Math.min(lo, hi - 20));
    hi = Math.min(100, lo + 20);
  }
  const first = list[0].at;
  const last = list.at(-1).at;
  const innerW = W - MARGIN.left - MARGIN.right;
  const innerH = CHART_H - MARGIN.top - MARGIN.bottom;
  const x = (at) => round(MARGIN.left + (last > first ? ((at - first) / (last - first)) * innerW : innerW / 2));
  const y = (value) => round(MARGIN.top + ((hi - value) / (hi - lo)) * innerH);
  const step = hi - lo > 50 ? 20 : 10;
  const grid = [];
  for (let value = lo; value <= hi; value += step) grid.push(value);
  const ticks = timeTicks(first, last, Math.max(2, Math.min(8, Math.floor(innerW / 120))));
  const trend = visible.includes(OVERALL) ? linearTrend(seriesOf(list, OVERALL)) : null;
  const shown = list.find((r) => r.id === shownId);
  const svg = html`<svg class="ev-svg" width="${String(W)}" height="${String(CHART_H)}" viewBox="0 0 ${String(W)} ${String(CHART_H)}" role="img" aria-label="Evolução de ${series.map((s) => s.label).join(', ')} em ${plural(list.length, 'avaliação', 'avaliações')}">
    <defs><clipPath id="ev-clip"><rect x="${String(MARGIN.left)}" y="${String(MARGIN.top)}" width="${String(innerW)}" height="${String(innerH)}"></rect></clipPath></defs>
    <g class="ev-gridlines">${grid.map((value) => html`<line x1="${String(MARGIN.left)}" x2="${String(W - MARGIN.right)}" y1="${String(y(value))}" y2="${String(y(value))}"></line><text x="${String(MARGIN.left - 8)}" y="${String(y(value) + 4)}" text-anchor="end">${String(value)}</text>`)}</g>
    <g class="ev-xaxis">${ticks.map((t, i) => html`<text x="${String(x(t))}" y="${String(CHART_H - 8)}" text-anchor="${ticks.length > 1 && i === 0 ? 'start' : ticks.length > 1 && i === ticks.length - 1 ? 'end' : 'middle'}">${tickLabel(t, last - first)}</text>`)}</g>
    ${shown ? html`<line class="ev-sel-line" x1="${String(x(shown.at))}" x2="${String(x(shown.at))}" y1="${String(MARGIN.top)}" y2="${String(CHART_H - MARGIN.bottom)}"></line>` : ''}
    ${trend && trend.n >= 3
      ? html`<line class="ev-trendline" clip-path="url(#ev-clip)" x1="${String(x(first))}" y1="${String(y(trend.intercept))}" x2="${String(x(last))}" y2="${String(y(trend.intercept + trend.perDay * ((last - first) / 86_400_000)))}"><title>Tendência: ${signed(trend.perMonth, 1)} por mês</title></line>`
      : ''}
    ${series.map(
      (s) => html`<g class="ev-series${s.key === OVERALL ? ' is-main' : ''}${s.key === CODE_MEAN ? ' is-code' : ''}" style="--c:${s.color}">
        ${s.points.length > 1 ? html`<polyline points="${s.points.map((p) => `${x(p.at)},${y(p.score)}`).join(' ')}"></polyline>` : ''}
        ${s.points.map((p) => html`<circle class="${p.id === shownId ? 'is-on' : ''}" cx="${String(x(p.at))}" cy="${String(y(p.score))}" r="${s.key === OVERALL ? '4' : '3'}"></circle>`)}
      </g>`,
    )}
    <line class="ev-cross" x1="0" x2="0" y1="${String(MARGIN.top)}" y2="${String(CHART_H - MARGIN.bottom)}" visibility="hidden"></line>
    ${list.map((r) => html`<circle class="ev-pt" data-ev-show="${r.id}" tabindex="0" role="button" cx="${String(x(r.at))}" cy="${String(y(r.overall))}" r="9" aria-label="Ver a avaliação de ${formatDate(r.at)}: nota ${String(r.overall)}"></circle>`)}
  </svg>`;
  return { svg, model: { W, points: list.map((r) => ({ rating: r, x: x(r.at) })), series } };
}

function tipHtml(rating, series) {
  return html`<b>${formatDate(rating.at)}</b>${rating.question ? html`<span class="ev-tip-q">${rating.question}</span>` : ''}
    <ul>${series.map((s) => {
      const value = valueOf(rating, s.key);
      return value == null ? '' : html`<li style="--c:${s.color}"><i></i><span>${s.label}</span><b>${String(value)}</b></li>`;
    })}</ul>`;
}

// ---------- dimensões, mapa de calor, projetos, análise e histórico ----------

function dimsHtml(shown, base, list, allDims) {
  const cmp = compareRatings(shown, base);
  if (!cmp.dimensions.length) return html`<p class="ev-muted">Esta avaliação não tem dimensões.</p>`;
  return html`<ul class="ev-dims">${cmp.dimensions.map((d) => {
    const color = seriesColor(d.code, allDims);
    const name = d.name || d.code;
    return html`<li class="ev-dim${d.now == null ? ' is-gone' : ''}">
      <i class="ev-dim-dot" style="--c:${color}" aria-hidden="true"></i>
      <span class="ev-dim-name" title="${name}">${name}</span>
      <span class="ev-dim-bar" role="img" aria-label="${d.name}: ${d.now == null ? 'só na outra avaliação' : String(d.now)}${d.before != null ? `, antes ${d.before}` : ''}">${d.now != null ? html`<i style="width:${String(d.now)}%;--c:${color}"></i>` : ''}${d.before != null ? html`<b style="left:${String(d.before)}%" title="Na comparada: ${String(d.before)}"></b>` : ''}</span>
      <span class="ev-dim-score">${d.now == null ? '—' : String(d.now)}</span>
      <span class="ev-dim-delta delta ${d.delta == null ? '' : deltaTone(d.delta)}">${d.delta != null ? deltaText(d.delta) : base && d.now != null ? 'nova' : base ? 'saiu' : ''}</span>
      <span class="ev-dim-spark" style="--c:${color}">${sparkline(seriesOf(list, d.code), { width: 76, height: 22, label: `${name} nas avaliações filtradas` })}</span>
    </li>`;
  })}</ul>`;
}

function heatHtml(list, shownId) {
  const columns = list.slice(-HEAT_COLUMNS);
  const rows = dimensionKeys(columns).slice(0, 10);
  if (columns.length < 2) return html`<p class="ev-muted">O mapa de calor aparece a partir da segunda avaliação.</p>`;
  const cell = (value, rating) =>
    html`<span class="ev-cell${rating.id === shownId ? ' is-on' : ''}${value == null ? ' is-empty' : ''}" style="${value == null ? '' : `--v:${value}`}" title="${formatDate(rating.at)}${value == null ? ': sem esta dimensão' : `: ${value}`}">${value == null ? '' : String(value)}</span>`;
  return html`<div class="ev-heat" style="--cols:${String(columns.length)}" role="table" aria-label="Notas por dimensão em cada avaliação">
    <span class="ev-heat-corner"></span>
    ${columns.map((r) => html`<button class="ev-heat-col${r.id === shownId ? ' is-on' : ''}" type="button" data-ev-show="${r.id}" title="Ver a avaliação de ${formatDate(r.at)}">${shortDate(r.at)}</button>`)}
    <span class="ev-heat-label is-main">Nota</span>${columns.map((r) => cell(r.overall, r))}
    ${rows.map((d) => html`<span class="ev-heat-label" title="${d.name || d.code}">${d.name || d.code}</span>${columns.map((r) => cell(valueOf(r, d.code), r))}`)}
  </div>`;
}

function projectsHtml(shown, base) {
  if (!shown.evaluated?.length) {
    return html`<p class="ev-muted">Avaliação de antes da escolha de projetos: a IA leu ${shown.projects ? `todos os ${shown.projects} projeto(s) da época` : 'todos os projetos da época'}, sem a nota de cada um.</p>`;
  }
  const cmp = compareRatings(shown, base);
  const scored = new Map(cmp.projectScores.map((p) => [p.id || `nome:${p.name.toLowerCase()}`, p]));
  const rows = shown.evaluated
    .map((p) => ({ ...p, ai: scored.get(p.id) || scored.get(`nome:${p.name.toLowerCase()}`) || null }))
    .sort((a, b) => (b.ai?.score ?? -1) - (a.ai?.score ?? -1) || (b.code ?? -1) - (a.code ?? -1));
  const name = (p) => (store.getProject(p.id) ? html`<a href="#/projeto/${p.id}">${p.name}</a>` : html`<span>${p.name}</span>`);
  const moved = cmp.projects && (cmp.projects.entered.length || cmp.projects.left.length);
  return html`
    <div class="ev-table-wrap"><table class="ev-table ev-scores">
      <thead><tr><th>Projeto</th><th class="num" title="Análise automática do código, na hora da avaliação">Código</th><th class="num" title="A nota que a IA deu ao projeto">IA</th><th class="num" title="Diferença da nota da IA desde a avaliação comparada">Δ</th><th>Comentário da IA</th></tr></thead>
      <tbody>${rows.map(
        (p) => html`<tr>
          <td class="ev-name-cell">${name(p)}</td>
          <td class="num">${p.code == null ? '—' : String(p.code)}</td>
          <td class="num"><b>${p.ai ? String(p.ai.score) : '—'}</b></td>
          <td class="num"><span class="delta ${p.ai?.delta == null ? '' : deltaTone(p.ai.delta)}">${p.ai?.delta == null ? '' : deltaText(p.ai.delta)}</span></td>
          <td class="ev-comment">${p.ai?.comment || ''}</td>
        </tr>`,
      )}</tbody>
    </table></div>
    ${moved
      ? html`<p class="ev-moved small">${cmp.projects.entered.length ? html`<span class="is-up">Entraram: ${cmp.projects.entered.map((p) => p.name).join(', ')}</span>` : ''}${cmp.projects.left.length ? html`<span class="is-down">Saíram: ${cmp.projects.left.map((p) => p.name).join(', ')}</span>` : ''}</p>`
      : ''}`;
}

const listHtml = (title, entries, kind) => (entries.length ? html`<section class="ev-list ev-list-${kind}"><h4>${title}</h4><ul>${entries.map((entry) => html`<li>${entry}</li>`)}</ul></section>` : '');

function analysisHtml(shown) {
  const by = providerName(shown.provider);
  return html`
    <p class="ev-meta small">${formatDate(shown.at)}${by ? ` · ${by}` : ''} · ${shown.question || 'sem pergunta'}</p>
    ${shown.summary ? html`<p class="ev-summary">${shown.summary}</p>` : ''}
    ${shown.evolution ? html`<p class="ev-evolution"><b>Evolução:</b> ${shown.evolution}</p>` : ''}
    <div class="ev-lists">${listHtml('Pontos fortes', shown.strengths, 'good')}${listHtml('O que falta', shown.gaps, 'gap')}${listHtml('Próximos passos', shown.next, 'next')}</div>`;
}

function historyHtml(list, shownId, sort) {
  const all = ratings();
  const rows = [...list].sort(sort === 'score' ? (a, b) => b.overall - a.overall || b.at - a.at : (a, b) => b.at - a.at);
  return html`<div class="ev-table-wrap"><table class="ev-table ev-history">
    <thead><tr>
      <th><button class="ev-sort${sort === 'date' ? ' is-on' : ''}" type="button" data-ev-sort="date">Data</button></th>
      <th>Pergunta</th><th>IA</th>
      <th class="num"><button class="ev-sort${sort === 'score' ? ' is-on' : ''}" type="button" data-ev-sort="score">Nota</button></th>
      <th class="num">Δ</th><th class="num">Projetos</th><th><span class="sr-only">Excluir</span></th>
    </tr></thead>
    <tbody>${rows.map((r) => {
      const previous = previousRating(all, r);
      const delta = previous ? r.overall - previous.overall : null;
      return html`<tr class="${r.id === shownId ? 'is-on' : ''}" data-ev-show="${r.id}" tabindex="0" aria-label="Ver a avaliação de ${formatDate(r.at)}">
        <td class="ev-when" title="${relativeTime(r.at)}">${formatDate(r.at)}</td>
        <td class="ev-q-cell" title="${r.question}">${r.question || 'sem pergunta'}</td>
        <td>${providerName(r.provider)}</td>
        <td class="num"><b>${String(r.overall)}</b></td>
        <td class="num"><span class="delta ${delta == null ? '' : deltaTone(delta)}">${delta == null ? '' : deltaText(delta)}</span></td>
        <td class="num">${String(r.evaluated?.length || r.projects)}</td>
        <td><button class="icon-btn" type="button" data-ev-del="${r.id}" title="Excluir esta avaliação" aria-label="Excluir a avaliação de ${formatDate(r.at)}">×</button></td>
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/** Monta o painel em el (uma <section>). Devolve a função que o desmonta. */
export function mountRatingPanel(el) {
  const prefs = loadPrefs();
  let selectedId = null;
  let compareWith = 'prev';
  let historySort = 'date';
  let signature = '';
  let chart = null;

  el.innerHTML = String(html`
    <div class="ev">
      <header class="ev-head">
        <button class="icon-btn ev-collapse" type="button" data-ev="collapse" id="ev-collapse"></button>
        <div class="ev-title">
          <h2 id="ov-title">📈 Evolução técnica</h2>
          <p class="small muted" id="ev-sub"></p>
        </div>
        <div class="ev-actions" id="ev-actions"></div>
      </header>
      <div class="ev-setup" id="ev-setup">
        <div class="ev-question">
          <label class="small muted" for="ev-q">Pergunta para a IA</label>
          <input type="text" id="ev-q" list="ev-q-list" maxlength="300" autocomplete="off" />
          <datalist id="ev-q-list"></datalist>
        </div>
        <div class="ev-projects">
          <span class="small muted">Projetos avaliados</span>
          <button class="btn ev-projects-btn" type="button" data-ev="pick" id="ev-projects"></button>
        </div>
      </div>
      <div id="ev-job"></div>
      <div class="ev-body" id="ev-body"></div>
    </div>`);
  const input = el.querySelector('#ev-q');
  const allDims = () => dimensionKeys(ratings());
  const track = () => (prefs.track == null ? ratingTrack(ratingQuestion()) : prefs.track);
  const filtered = () => filterRatings(ratings(), { track: track(), period: prefs.period, provider: prefs.provider });
  const shownRating = (list = filtered()) => list.find((r) => r.id === selectedId) || list.at(-1) || null;
  const baseRating = (list, shown) => {
    const index = list.indexOf(shown);
    if (compareWith === 'prev') return index > 0 ? list[index - 1] : null;
    if (compareWith === 'first') return list[0] !== shown ? list[0] : null;
    return list.find((r) => r.id === compareWith && r !== shown) || null;
  };
  const remember = () => savePrefs(prefs);

  const drawActions = () => {
    const main = providerOf(store.settings().aiProvider);
    const other = providerOf(main.id === 'claude' ? 'chatgpt' : 'claude');
    const busy = !!ratingJob();
    const slot = el.querySelector('#ev-actions');
    // A etapa do pedido muda enquanto o menu ⋯ está aberto: ele continua aberto.
    const menuOpen = !!slot.querySelector('details.menu')?.open;
    slot.innerHTML = String(html`
      <button class="btn btn-primary btn-sm" type="button" data-ev="ask" data-provider="${main.id}" ${busy ? 'disabled' : ''} title="Analisa o código dos projetos escolhidos, abre o ${main.name} no navegador ao lado com tudo e guarda a nota no histórico">✨ Avaliar com ${main.name}</button>
      <button class="btn btn-sm" type="button" data-ev="ask" data-provider="${other.id}" ${busy ? 'disabled' : ''} title="Avaliar com o ${other.name}">${other.name}</button>
      <details class="menu menu-right">
        <summary class="icon-btn" title="Mais opções da avaliação" aria-label="Mais opções da avaliação">⋯</summary>
        <div class="menu-list">
          <button class="menu-item" type="button" data-ev="pick">🗂 Escolher os projetos…</button>
          <button class="menu-item" type="button" data-ev="edit">✎ Editar o prompt…</button>
          <button class="menu-item" type="button" data-ev="copy">⧉ Copiar o prompt</button>
          <button class="menu-item" type="button" data-ev="paste">📋 Colar a resposta da IA…</button>
          <button class="menu-item" type="button" data-ev="csv" ${ratings().length ? '' : 'disabled'}>⬇ Exportar as avaliações (CSV)</button>
          ${ratings().length ? html`<button class="menu-item is-danger" type="button" data-ev="delete-shown">🗑 Excluir a avaliação mostrada…</button>` : ''}
        </div>
      </details>`);
    if (menuOpen) slot.querySelector('details.menu').open = true;
  };

  const drawJob = () => {
    const job = ratingJob();
    el.querySelector('#ev-job').innerHTML = job
      ? String(html`<div class="tldr-job ev-job" role="status">
          <span class="spinner" aria-hidden="true"></span>
          <span class="grow">${job.text}</span>
          <span class="tldr-job-actions">${job.canTake ? html`<button class="btn btn-sm btn-primary" type="button" data-ev="take" title="Usa o que a IA já escreveu no navegador ao lado">✓ Usar a resposta</button>` : ''}<button class="btn btn-sm btn-ghost" type="button" data-ev="cancel">Cancelar</button></span>
        </div>`)
      : '';
    drawActions();
  };

  const drawSetup = () => {
    const chosen = ratingProjects();
    if (document.activeElement !== input) input.value = ratingQuestion();
    el.querySelector('#ev-q-list').innerHTML = String(html`${uniqueStrings([ratingQuestion(), ...[...ratings()].reverse().map((r) => r.question)]).map((q) => html`<option value="${q}"></option>`)}`);
    const names = chosen.slice(0, 3).map((p) => p.name).join(', ') + (chosen.length > 3 ? ` e mais ${chosen.length - 3}` : '');
    const button = el.querySelector('#ev-projects');
    button.classList.toggle('is-warn', chosen.length > SOFT_LIMIT);
    button.classList.toggle('is-empty', !chosen.length);
    button.title = chosen.length > SOFT_LIMIT ? `Muitos projetos: o pedido resume cada um para caber. De 5 a ${SOFT_LIMIT} costuma dar a avaliação mais precisa.` : 'Escolher os projetos que a IA avalia';
    button.innerHTML = String(chosen.length ? html`🗂 <b>${plural(chosen.length, 'projeto', 'projetos')}</b><span class="ev-projects-names">${names}</span>` : html`🗂 <b>Escolher os projetos…</b>`);
  };

  const drawChart = () => {
    const slot = el.querySelector('#ev-chart');
    if (!slot) return;
    const list = filtered();
    const shown = shownRating(list);
    if (!list.length || !shown) return;
    const built = buildChart(list, prefs.series, allDims(), slot.clientWidth, shown.id);
    chart = built.model;
    slot.innerHTML = `${String(built.svg)}<div class="ev-tip" hidden></div>`;
  };

  const drawBody = () => {
    const body = el.querySelector('#ev-body');
    const all = ratings();
    const collapse = el.querySelector('#ev-collapse');
    collapse.textContent = prefs.collapsed ? '▸' : '▾';
    collapse.title = prefs.collapsed ? 'Mostrar a análise' : 'Recolher o painel';
    collapse.setAttribute('aria-expanded', String(!prefs.collapsed));
    el.querySelector('#ev-setup').hidden = prefs.collapsed;
    const sub = el.querySelector('#ev-sub');
    if (!all.length) {
      sub.textContent = 'A nota que a IA dá ao código dos projetos que você escolhe, avaliação após avaliação.';
      body.innerHTML = String(html`<div class="ev-empty ev-start">
        <ol class="ev-steps">
          <li class="ev-step"><span class="ev-step-n">1</span><div><b>Escolha os projetos</b><p>Os que mostram o que você sabe fazer hoje: filtre pelos mais recentes, pela linguagem ou pela nota do código.</p></div></li>
          <li class="ev-step"><span class="ev-step-n">2</span><div><b>A Sinapse lê o código</b><p>Organização, funções, complexidade, duplicação, erros, segurança, legibilidade e testes, com trechos lidos no GitHub.</p></div></li>
          <li class="ev-step"><span class="ev-step-n">3</span><div><b>A IA dá a nota</b><p>De 0 a 100 para a pergunta, com as dimensões, a nota de cada projeto e os próximos passos.</p></div></li>
          <li class="ev-step"><span class="ev-step-n">4</span><div><b>Acompanhe a evolução</b><p>Repita de tempos em tempos: aqui ficam a tendência, os filtros e a comparação entre as avaliações.</p></div></li>
        </ol>
        <div class="row row-wrap"><button class="btn btn-primary btn-sm" type="button" data-ev="pick">🗂 Escolher os projetos…</button></div>
      </div>`);
      return;
    }
    const tracks = questionTracks(all);
    const list = filtered();
    const shown = shownRating(list);
    const mixed = !track() && new Set(list.map((r) => ratingTrack(r.question))).size > 1;
    sub.textContent = shown ? `${plural(list.length, 'avaliação', 'avaliações')} no filtro · a última ${relativeTime(list.at(-1).at)}` : 'Nenhuma avaliação com esses filtros.';
    const filters = html`<div class="ev-filters" role="group" aria-label="Filtros das avaliações">
      <label class="ev-filter"><span>Pergunta</span><select id="ev-f-track">
        <option value="__current" ${prefs.track == null ? 'selected' : ''}>A do campo acima</option>
        <option value="" ${prefs.track === '' ? 'selected' : ''}>Todas (${String(all.length)})</option>
        ${tracks.map((t) => html`<option value="${t.track}" ${prefs.track === t.track ? 'selected' : ''}>${t.question} (${String(t.count)})</option>`)}
      </select></label>
      <div class="ev-filter"><span>Período</span><div class="pills">${Object.keys(PERIODS).map((id) => html`<button class="pill${prefs.period === id ? ' is-on' : ''}" type="button" data-ev-period="${id}">${PERIOD_LABELS[id]}</button>`)}</div></div>
      <label class="ev-filter"><span>IA</span><select id="ev-f-provider">
        <option value="">Todas</option>
        ${uniqueStrings(all.map((r) => r.provider).filter(Boolean)).map((id) => html`<option value="${id}" ${prefs.provider === id ? 'selected' : ''}>${providerName(id)}</option>`)}
      </select></label>
    </div>`;
    if (!shown) {
      body.innerHTML = String(html`${prefs.collapsed ? '' : filters}<div class="ev-empty"><p>Nenhuma avaliação com esses filtros.</p><button class="btn btn-sm" type="button" data-ev="clear-filters">Limpar os filtros</button></div>`);
      return;
    }
    if (selectedId && shown.id !== selectedId) selectedId = null;
    const compareOptions = list.filter((r) => r !== shown);
    if (compareWith !== 'prev' && compareWith !== 'first' && !compareOptions.some((r) => r.id === compareWith)) compareWith = 'prev';
    const base = baseRating(list, shown);
    const dims = allDims();
    const visibleDims = dimensionKeys(list);
    const hasCode = list.some((r) => codeMean(r) != null);
    const legend = [{ key: OVERALL }, ...(hasCode ? [{ key: CODE_MEAN }] : []), ...visibleDims.map((d) => ({ key: d.code }))];
    const kpis = html`<div class="ev-kpis">${kpisHtml(list, shown, mixed)}</div>`;
    if (prefs.collapsed) {
      body.innerHTML = String(kpis);
      return;
    }
    body.innerHTML = String(html`
      ${filters}
      ${shown !== list.at(-1) ? html`<p class="ev-old small">Vendo a avaliação de ${formatDate(shown.at)}. <button class="btn btn-ghost btn-sm" type="button" data-ev="latest">Ver a mais recente</button></p>` : ''}
      ${kpis}
      <div class="ev-grid">
        <section class="ev-card ev-card-chart">
          <header class="ev-card-head"><h3>Evolução</h3>
            <div class="ev-legend" role="group" aria-label="Exibir no gráfico"><span class="ev-legend-label">Exibir</span>${legend.map((s) => {
              const on = prefs.series.includes(s.key);
              return html`<button class="ev-chip${on ? ' is-on' : ''}" type="button" data-ev-series="${s.key}" aria-pressed="${String(on)}" title="${on ? 'Esconder do gráfico' : 'Mostrar no gráfico'}" style="--c:${seriesColor(s.key, dims)}"><i></i>${seriesLabel(s.key, dims)}</button>`;
            })}</div>
          </header>
          <div class="ev-chart" id="ev-chart"></div>
          ${list.length < 2 ? html`<p class="ev-muted small">A linha da evolução aparece a partir da segunda avaliação desta pergunta.</p>` : ''}
        </section>
        <section class="ev-card ev-card-dims">
          <header class="ev-card-head"><h3>Dimensões</h3>
            <label class="ev-compare"><span>comparar com</span><select id="ev-cmp">
              <option value="prev" ${compareWith === 'prev' ? 'selected' : ''}>a anterior</option>
              <option value="first" ${compareWith === 'first' ? 'selected' : ''}>a primeira do filtro</option>
              ${compareOptions.map((r) => html`<option value="${r.id}" ${compareWith === r.id ? 'selected' : ''}>${formatDate(r.at)} · ${String(r.overall)}</option>`)}
            </select></label>
          </header>
          ${base ? html`<p class="ev-muted small">Contra ${formatDate(base.at)} (nota ${String(base.overall)}): a marca na barra é a nota de lá.</p>` : html`<p class="ev-muted small">Sem outra avaliação para comparar.</p>`}
          ${dimsHtml(shown, base, list, dims)}
        </section>
        <section class="ev-card ev-card-projects">
          <header class="ev-card-head"><h3>Projetos avaliados</h3><span class="d-count">${String(shown.evaluated?.length || shown.projects)}</span></header>
          ${projectsHtml(shown, base)}
        </section>
        <section class="ev-card ev-card-heat">
          <header class="ev-card-head"><h3>Mapa de calor</h3><span class="ev-muted small">dimensões × avaliações</span></header>
          ${heatHtml(list, shown.id)}
        </section>
        <section class="ev-card ev-card-analysis">
          <header class="ev-card-head"><h3>Análise da IA</h3><span class="spacer"></span><button class="btn btn-ghost btn-sm ev-delete" type="button" data-ev-del="${shown.id}" title="Exclui esta avaliação (a de ${formatDate(shown.at)}) do histórico e dos gráficos">🗑 Excluir</button></header>
          <div class="ev-analysis-body">${analysisHtml(shown)}</div>
        </section>
        <section class="ev-card ev-card-history">
          <header class="ev-card-head"><h3>Histórico</h3><span class="d-count">${String(list.length)}</span><span class="spacer"></span><button class="btn btn-ghost btn-sm" type="button" data-ev="csv" data-ev-scope="filtered" title="As avaliações do filtro, uma por linha, com as dimensões em colunas">⬇ CSV</button></header>
          ${historyHtml(list, shown.id, historySort)}
        </section>
      </div>`);
    drawChart();
  };

  const drawAll = () => {
    drawSetup();
    drawBody();
    drawActions();
  };

  const saveQuestion = async () => {
    const value = input.value.trim();
    if (!value) {
      input.value = ratingQuestion();
      return;
    }
    if (value !== store.settings().ratingQuestion) await store.updateSettings({ ratingQuestion: value }, 'rating');
  };

  const ask = async (providerId) => {
    await saveQuestion();
    askRating({ providerId, question: ratingQuestion() });
  };

  const show = (id) => {
    selectedId = id;
    drawBody();
  };

  const exportCsv = (scope) => {
    const list = scope === 'filtered' ? filtered() : [...ratings()].sort((a, b) => a.at - b.at);
    if (!list.length) return;
    downloadText(`sinapse-avaliacoes-${new Date().toISOString().slice(0, 10)}.csv`, ratingsCsv(list), 'text/csv');
  };

  /** Pergunta e exclui a avaliação (do histórico, dos gráficos e, na sincronização, das outras máquinas). */
  const removeRating = async (id) => {
    const rating = ratings().find((r) => r.id === id);
    if (!rating || !(await confirmDialog(`Excluir a avaliação de ${formatDate(rating.at)} (nota ${rating.overall})? Ela sai do histórico e dos gráficos, também nas outras máquinas.`, { title: 'Excluir avaliação', okLabel: 'Excluir', danger: true }))) return;
    if (selectedId === rating.id) selectedId = null;
    await deleteRating(rating.id);
    toast(`Avaliação de ${formatDate(rating.at)} excluída.`, { type: 'ok' });
  };

  const onClick = async (event) => {
    const del = event.target.closest('[data-ev-del]');
    if (del) {
      event.stopPropagation();
      await removeRating(del.dataset.evDel);
      return;
    }
    const series = event.target.closest('[data-ev-series]');
    if (series) {
      const key = series.dataset.evSeries;
      prefs.series = prefs.series.includes(key) ? prefs.series.filter((k) => k !== key) : [...prefs.series, key];
      remember();
      drawBody();
      return;
    }
    const period = event.target.closest('[data-ev-period]');
    if (period) {
      prefs.period = period.dataset.evPeriod;
      remember();
      drawBody();
      return;
    }
    const sort = event.target.closest('[data-ev-sort]');
    if (sort) {
      historySort = sort.dataset.evSort;
      drawBody();
      return;
    }
    const target = event.target.closest('[data-ev-show]');
    if (target) {
      show(target.dataset.evShow);
      return;
    }
    // Um clique no gráfico mostra a avaliação mais perto do cursor.
    if (chart && event.target.closest('.ev-svg')) {
      const nearest = nearestPoint(event);
      if (nearest) show(nearest.rating.id);
      return;
    }
    const button = event.target.closest('[data-ev]');
    if (!button) return;
    button.closest('details.menu')?.removeAttribute('open');
    const action = button.dataset.ev;
    if (action === 'ask') await ask(button.dataset.provider);
    else if (action === 'take') await takeRatingNow();
    else if (action === 'cancel') cancelRating();
    else if (action === 'latest') show(null);
    else if (action === 'pick') await chooseRatingProjects();
    else if (action === 'edit') location.hash = '#/config?secao=overall';
    else if (action === 'copy') await copyRatingPrompt(input.value.trim() || ratingQuestion());
    else if (action === 'paste') await pasteRating({ question: input.value.trim() || ratingQuestion() });
    else if (action === 'csv') exportCsv(button.dataset.evScope);
    else if (action === 'delete-shown') {
      const shown = shownRating();
      if (shown) await removeRating(shown.id);
    } else if (action === 'collapse') {
      prefs.collapsed = !prefs.collapsed;
      remember();
      drawBody();
    } else if (action === 'clear-filters') {
      Object.assign(prefs, { track: null, period: 'tudo', provider: '' });
      remember();
      drawBody();
    }
  };

  const onChange = (event) => {
    const { id, value } = event.target;
    if (id === 'ev-f-track') prefs.track = value === '__current' ? null : value;
    else if (id === 'ev-f-provider') prefs.provider = value;
    else if (id === 'ev-cmp') compareWith = value;
    else return;
    if (id !== 'ev-cmp') {
      selectedId = null;
      remember();
    }
    drawBody();
  };

  const onKey = (event) => {
    if (event.target === input && event.key === 'Enter') {
      event.preventDefault();
      if (!ratingJob()) ask(store.settings().aiProvider);
      return;
    }
    const row = event.target.closest?.('[data-ev-show]');
    if (row && (event.key === 'Enter' || event.key === ' ') && !event.target.closest('button')) {
      event.preventDefault();
      show(row.dataset.evShow);
    }
  };

  function nearestPoint(event) {
    const svg = el.querySelector('.ev-svg');
    if (!svg || !chart) return null;
    const x = event.clientX - svg.getBoundingClientRect().left;
    return chart.points.reduce((best, p) => (!best || Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best), null);
  }

  const onMove = (event) => {
    const slot = el.querySelector('#ev-chart');
    if (!chart || !slot) return;
    if (!event.target.closest?.('.ev-svg')) {
      onLeave();
      return;
    }
    const nearest = nearestPoint(event);
    const cross = slot.querySelector('.ev-cross');
    const tip = slot.querySelector('.ev-tip');
    if (!nearest || !cross || !tip) return;
    cross.setAttribute('x1', String(nearest.x));
    cross.setAttribute('x2', String(nearest.x));
    cross.setAttribute('visibility', 'visible');
    tip.innerHTML = String(tipHtml(nearest.rating, chart.series));
    tip.hidden = false;
    const left = nearest.x + 14 + tip.offsetWidth > chart.W ? nearest.x - 14 - tip.offsetWidth : nearest.x + 14;
    tip.style.left = `${Math.max(0, left)}px`;
  };
  const onLeave = () => {
    el.querySelector('#ev-chart .ev-cross')?.setAttribute('visibility', 'hidden');
    const tip = el.querySelector('#ev-chart .ev-tip');
    if (tip) tip.hidden = true;
  };

  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('keydown', onKey);
  el.addEventListener('mousemove', onMove);
  el.addEventListener('mouseleave', onLeave);
  input.addEventListener('change', saveQuestion);
  // Redesenha só quando muda o que o painel mostra: o meta também muda a cada minuto de foco.
  const currentSignature = () => {
    const settings = store.settings();
    return `${ratings()
      .map((r) => r.id)
      .join()}|${settings.ratingQuestion}|${settings.aiProvider}|${(settings.ratingProjects || []).join()}|${store.allProjects().length}`;
  };
  const unsubscribe = store.subscribe((change) => {
    if (!change.meta && !change.projects.length) return;
    const next = currentSignature();
    if (next === signature) return;
    signature = next;
    drawAll();
  });
  const offJob = onRatingJob(drawJob);
  // O gráfico tem a largura do espaço (o texto fica no tamanho real): só a largura conta, não a altura.
  let chartWidth = 0;
  const resize = new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width === chartWidth) return;
    chartWidth = width;
    requestAnimationFrame(drawChart);
  });
  resize.observe(el);

  signature = currentSignature();
  drawAll();
  drawJob();

  return () => {
    el.removeEventListener('click', onClick);
    el.removeEventListener('change', onChange);
    el.removeEventListener('keydown', onKey);
    el.removeEventListener('mousemove', onMove);
    el.removeEventListener('mouseleave', onLeave);
    input.removeEventListener('change', saveQuestion);
    unsubscribe();
    offJob();
    resize.disconnect();
  };
}
