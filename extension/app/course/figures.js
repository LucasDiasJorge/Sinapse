// As figuras do palco além dos nós: áreas (zones) atrás dos nós, fileiras de células (cells, para logs, partições e
// faixas de chave), linha do tempo (timeline, para o que acontece em paralelo e na ordem) e gráfico (chart, barras ou
// curvas). Cada figura vira uma lista de elementos SVG soltos, cada um com uma chave; de um passo para o outro, o
// elemento com a mesma chave continua e muda de lugar e tamanho por transição de CSS (x, y, width, height, d,
// transform), o novo aparece e o que saiu some. É o mesmo efeito dos nós: o olho acompanha o que mudou.

import { sampleLink, samplePath } from './labels.js';

const NS = 'http://www.w3.org/2000/svg';
const f = (n) => Number(n).toFixed(1);
const px = (n) => `${f(n)}px`;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const toneClass = (tone, fallback = '') => (tone || fallback ? `tone-${tone || fallback}` : '');
const cls = (...parts) => parts.filter(Boolean).join(' ');

const rect = (key, layer, className, x, y, w, h, extra = {}) => ({ key, layer, tag: 'rect', cls: className, style: { x: px(x), y: px(y), width: px(Math.max(0, w)), height: px(Math.max(0, h)) }, ...extra });
const text = (key, layer, className, x, y, content, extra = {}) => ({ key, layer, tag: 'text', cls: className, at: { x, y }, style: { transform: `translate(${px(x)}, ${px(y)})` }, text: String(content ?? ''), ...extra });
const path = (key, layer, className, d, extra = {}) => ({ key, layer, tag: 'path', cls: className, style: { d: `path('${d}')` }, ...extra });
const circle = (key, layer, className, cx, cy, r, extra = {}) => ({ key, layer, tag: 'circle', cls: className, style: { cx: px(cx), cy: px(cy), r: px(r) }, ...extra });

/** Um número como a tela mostra: vírgula decimal, uma casa no máximo, e a unidade (%, /s grudados; o resto com espaço). */
export function formatValue(value, unit = '') {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const v = Number(value);
  if (unit === 'ms' && Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
  const n = v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  if (!unit) return n;
  return unit === '%' || unit.startsWith('/') ? `${n}${unit}` : `${n} ${unit}`;
}

/** Um passo “redondo” para dividir range em cerca de count partes (1, 2, 2,5, 5 × 10^k). */
function niceStep(range, count = 4) {
  if (!(range > 0)) return 1;
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
}

/** A caixa de uma figura no palco do desenho: a dada (centro e tamanho, no palco das aulas) ou o palco inteiro. */
function boxOf(box, view) {
  if (!box) return { x: 22, y: 16, w: view.w - 44, h: view.h - 32 };
  const c = view.toView(box.x, box.y);
  const w = box.w * view.sx;
  return { x: c.x - w / 2, y: c.y - box.h / 2, w, h: box.h };
}

function zoneItems(zones, view) {
  const out = [];
  for (const [id, zone] of Object.entries(zones || {})) {
    const c = view.toView(zone.x, zone.y);
    const w = zone.w * view.sx;
    const left = c.x - w / 2;
    const top = c.y - zone.h / 2;
    const tone = toneClass(zone.tone, 'ink');
    out.push(rect(`z:${id}`, 'back', cls('cs-zone', tone, zone.style && `is-${zone.style}`), left, top, w, zone.h, { attrs: { rx: 18 } }));
    if (zone.label) out.push(text(`z:${id}:t`, 'back', cls('cs-zone-label', tone), left + 14, zone.labelAt === 'bottom' ? top + zone.h - 12 : top + 20, zone.label, { fit: w - 28 }));
  }
  return out;
}

function cellItems(rows, view) {
  const out = [];
  for (const [id, row] of Object.entries(rows || {})) {
    const items = row.items || [];
    const cw = (row.cw || 56) * view.sx;
    const ch = row.ch || 40;
    const gap = (row.gap ?? 6) * view.sx;
    const total = items.length * cw + Math.max(0, items.length - 1) * gap;
    const c = view.toView(row.x, row.y);
    const left = c.x - total / 2;
    const top = c.y - ch / 2;
    const cellX = (i) => left + i * (cw + gap);
    if (row.label) out.push(text(`c:${id}:label`, 'top', 'cs-cells-label', left, top - (row.index != null ? 26 : 12), row.label, { fit: Math.max(total, 160) }));
    items.forEach((item, i) => {
      const cell = typeof item === 'object' && item ? item : { t: item };
      const x = cellX(i);
      out.push(rect(`c:${id}:${i}`, 'mid', cls('cs-cell', toneClass(cell.tone), cell.dim && 'is-dim', cell.hot && 'is-hot', cell.empty && 'is-empty'), x, top, cw, ch, { attrs: { rx: 8 }, enter: { y: px(top - 14) } }));
      out.push(text(`c:${id}:${i}:t`, 'top', cls('cs-cell-text', cell.dim && 'is-dim'), x + cw / 2, top + ch / 2 + (cell.sub ? -4 : 5), cell.t ?? '', { fit: cw - 8, enter: { transform: `translate(${px(x + cw / 2)}, ${px(top - 10)})` } }));
      if (cell.sub) out.push(text(`c:${id}:${i}:s`, 'top', 'cs-cell-sub', x + cw / 2, top + ch / 2 + 15, cell.sub, { fit: cw - 6 }));
      if (row.index != null) out.push(text(`c:${id}:${i}:n`, 'top', 'cs-cell-index', x + cw / 2, top - 8, String(Number(row.index) + i)));
    });
    for (const pointer of row.pointers || []) {
      const at = clamp(Number(pointer.at) || 0, -0.5, items.length - 0.5);
      const x = left + at * (cw + gap) + cw / 2;
      const above = pointer.side === 'above';
      const tipY = above ? top - (row.index != null ? 20 : 6) : top + ch + 6;
      const tone = toneClass(pointer.tone, 'accent');
      const key = `c:${id}:p:${pointer.id || pointer.label}`;
      const d = above ? 'M-7 -10 L7 -10 L0 0 Z' : 'M-7 10 L7 10 L0 0 Z';
      out.push({ key, layer: 'top', tag: 'path', cls: cls('cs-pointer', tone), attrs: { d }, style: { transform: `translate(${px(x)}, ${px(tipY)})` } });
      if (pointer.label) out.push(text(`${key}:t`, 'top', cls('cs-pointer-label', tone), x, above ? tipY - 16 : tipY + 28, pointer.label));
    }
  }
  return out;
}

function timelineItems(timeline, view, prefix) {
  if (!timeline) return [];
  const out = [];
  const box = boxOf(timeline.box, view);
  const lanes = timeline.lanes || [];
  const items = timeline.items || [];
  const times = items.flatMap((item) => [item.from, item.to, item.at, item.end].filter((t) => typeof t === 'number'));
  const [s0, s1] = timeline.span || [Math.min(0, ...times), Math.max(1, ...times)];
  const labelW = clamp(box.w * 0.16, 84, 132);
  const x0 = box.x + labelW + 16;
  const x1 = box.x + box.w - 24;
  const top = box.y + 40;
  const bottom = box.y + box.h - 38;
  const gap = (bottom - top) / Math.max(1, lanes.length);
  const laneY = new Map(lanes.map((lane, i) => [lane.id, top + gap * (i + 0.5)]));
  const X = (t) => x0 + ((t - s0) / (s1 - s0 || 1)) * (x1 - x0);
  const barH = clamp(gap * 0.42, 18, 30);

  lanes.forEach((lane) => {
    const y = laneY.get(lane.id);
    out.push(path(`t:lane:${lane.id}`, 'back', 'cs-lane', `M${f(x0 - 8)} ${f(y)}H${f(x1)}`));
    out.push(text(`t:lane:${lane.id}:t`, 'top', cls('cs-lane-label', toneClass(lane.tone)), x0 - 18, y + (lane.sub ? -3 : 5), lane.label || lane.id, { fit: labelW - 4 }));
    if (lane.sub) out.push(text(`t:lane:${lane.id}:s`, 'top', 'cs-lane-sub', x0 - 18, y + 14, lane.sub, { fit: labelW - 4 }));
  });
  out.push(path('t:axis', 'back', 'cs-axis', `M${f(x0)} ${f(bottom + 12)}H${f(x1 + 10)}`, { attrs: { 'marker-end': `url(#${prefix}-axis)` } }));
  out.push(text('t:axis:t', 'top', 'cs-axis-label', x1 + 10, bottom + 32, timeline.axis || 'tempo'));
  for (const tick of timeline.ticks || []) {
    out.push(path(`t:tick:${tick.at}`, 'back', 'cs-axis', `M${f(X(tick.at))} ${f(bottom + 8)}V${f(bottom + 16)}`));
    if (tick.label) out.push(text(`t:tick:${tick.at}:t`, 'top', 'cs-axis-label is-tick', X(tick.at), bottom + 32, tick.label));
  }

  items.forEach((item, index) => {
    const key = `t:${item.id || `${item.type}:${item.lane || item.from || ''}:${item.label || index}`}`;
    const tone = toneClass(item.tone, item.type === 'mark' ? 'warn' : 'accent');
    if (item.type === 'bar') {
      const y = laneY.get(item.lane);
      const a = X(item.from);
      const b = X(item.to);
      out.push(rect(key, 'mid', cls('cs-tl-bar', tone, item.style && `is-${item.style}`), a, y - barH / 2, b - a, barH, { attrs: { rx: 6 }, enter: { width: '0px' } }));
      if (item.label) {
        const inside = (b - a) > String(item.label).length * 9.4 + 16;
        out.push(text(`${key}:t`, 'top', cls('cs-tl-label', inside && 'is-inside'), (a + b) / 2, inside ? y + 5 : y - barH / 2 - 8, item.label, inside ? {} : { path: sampleLink({ x: a, y }, null, { x: b, y }) }));
      }
    } else if (item.type === 'dot') {
      const y = laneY.get(item.lane);
      const x = X(item.at);
      out.push(circle(key, 'mid', cls('cs-tl-dot', tone), x, y, 6.5));
      // O rótulo parte da borda do ponto, e não do centro, para não encostar nele.
      const edge = item.below ? y + 6.5 : y - 6.5;
      if (item.label) out.push(text(`${key}:t`, 'top', 'cs-tl-label', x, item.below ? y + 26 : y - 14, item.label, { path: sampleLink({ x: x - 30, y: edge }, null, { x: x + 30, y: edge }), below: item.below }));
    } else if (item.type === 'msg') {
      const ya = laneY.get(item.from);
      const yb = laneY.get(item.to);
      const xa = X(item.at);
      const xb = X(item.end ?? item.at);
      const dir = Math.sign(yb - ya) || 1;
      const sa = { x: xa, y: ya + dir * 7 };
      const sb = { x: xb, y: yb - dir * 9 };
      const marker = `url(#${prefix}-m-${item.tone || 'accent'})`;
      out.push(path(key, 'mid', cls('cs-tl-msg', tone, item.style && `is-${item.style}`), `M${f(sa.x)} ${f(sa.y)}L${f(sb.x)} ${f(sb.y)}`, { attrs: { 'marker-end': marker }, points: sampleLink(sa, null, sb) }));
      // Com path, o palco (scene.js) acha um lugar livre ao longo da seta.
      if (item.label) out.push(text(`${key}:t`, 'top', 'cs-tl-label is-msg', (sa.x + sb.x) / 2, (sa.y + sb.y) / 2 - 8, item.label, { path: sampleLink(sa, null, sb) }));
    } else if (item.type === 'mark') {
      const x = X(item.at);
      out.push(path(key, 'back', cls('cs-tl-mark', tone), `M${f(x)} ${f(top - 14)}V${f(bottom + 6)}`, { points: sampleLink({ x, y: top - 14 }, null, { x, y: bottom + 6 }) }));
      if (item.label) out.push(text(`${key}:t`, 'top', cls('cs-tl-mark-label', tone), x, top - 22, item.label));
    }
  });
  return out;
}

function chartItems(chart, view) {
  if (!chart) return [];
  const out = [];
  const box = boxOf(chart.box, view);
  const unit = chart.unit || '';
  const x0 = box.x + 64;
  const x1 = box.x + box.w - 18;
  const y0 = box.y + (chart.title || chart.y ? 54 : 20);
  const y1 = box.y + box.h - (chart.x ? 52 : 32);
  if (chart.title) out.push(text('g:title', 'top', 'cs-chart-title', box.x + 8, box.y + 18, chart.title, { fit: box.w - 16 }));
  if (chart.y) out.push(text('g:ylabel', 'top', 'cs-chart-axis-label', x0 - 8, y0 - 16, chart.y));
  if (chart.x) out.push(text('g:xlabel', 'top', 'cs-chart-axis-label is-x', x1, y1 + 42, chart.x));

  const bars = chart.type === 'line' ? [] : chart.bars || [];
  const series = chart.type === 'line' ? chart.series || [] : [];
  const values = [...bars.map((b) => b.value), ...series.flatMap((s) => (s.points || []).map((p) => p[1])), ...(chart.refs || []).map((r) => r.value)].filter(Number.isFinite);
  const lo = chart.min ?? Math.min(0, ...values);
  const top = chart.max ?? Math.max(...values, lo + 1) * 1.04;
  const yStep = niceStep(top - lo);
  const hi = chart.max ?? lo + Math.ceil((top - lo) / yStep) * yStep;
  const Y = (v) => y1 - ((v - lo) / (hi - lo || 1)) * (y1 - y0);
  for (let v = lo; v <= hi + yStep / 1e6; v += yStep) {
    const value = Number(v.toPrecision(10));
    out.push(path(`g:grid:${value}`, 'back', cls('cs-grid', value === lo && 'is-base'), `M${f(x0)} ${f(Y(value))}H${f(x1)}`));
    out.push(text(`g:tick:${value}`, 'top', 'cs-chart-tick', x0 - 9, Y(value) + 4, formatValue(value, chart.tickUnit ?? unit)));
  }

  let X = null;
  if (bars.length) {
    const band = (x1 - x0) / bars.length;
    const barW = Math.min(band * (chart.gap === 0 ? 0.92 : 0.64), 78);
    X = (at) => x0 + band * (at + 0.5);
    bars.forEach((bar, i) => {
      const key = `g:b:${bar.id || bar.label || i}`;
      const cx = X(i);
      const y = Y(Math.max(lo, bar.value));
      const tone = toneClass(bar.tone, 'accent');
      out.push(rect(key, 'mid', cls('cs-bar', tone, bar.dim && 'is-dim'), cx - barW / 2, y, barW, y1 - y, { attrs: { rx: 4 }, enter: { y: px(y1), height: '0px' } }));
      const note = bar.note ?? (chart.values === false ? '' : formatValue(bar.value, unit));
      if (note) out.push(text(`${key}:v`, 'top', cls('cs-bar-value', bar.note && tone), cx, y - 7, note, { enter: { transform: `translate(${px(cx)}, ${px(y1 - 7)})` } }));
      if (bar.label) out.push(text(`${key}:l`, 'top', 'cs-bar-label', cx, y1 + 19, bar.label, { fit: Math.max(band - 4, 24) }));
    });
  }
  if (series.length) {
    const xs = series.flatMap((s) => (s.points || []).map((p) => p[0]));
    const a = chart.xmin ?? Math.min(...xs);
    const b = chart.xmax ?? Math.max(...xs);
    X = (v) => x0 + ((v - a) / (b - a || 1)) * (x1 - x0);
    const ticks = chart.xticks || (() => {
      const s = niceStep(b - a, 5);
      const out2 = [];
      for (let v = Math.ceil(a / s) * s; v <= b + s / 1e6; v += s) out2.push(Number(v.toPrecision(10)));
      return out2;
    })();
    // Um tique é um número ou { at, label }.
    for (const tick of ticks) {
      const at = Number(tick?.at ?? tick);
      out.push(text(`g:xt:${at}`, 'top', 'cs-chart-tick is-x', X(at), y1 + 19, tick?.label ?? formatValue(at, chart.xunit || '')));
    }
    for (const s of series) {
      const points = s.points || [];
      if (!points.length) continue;
      const tone = toneClass(s.tone, 'accent');
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${f(X(p[0]))} ${f(Y(p[1]))}`).join('');
      const line = samplePath(points.map((p) => ({ x: X(p[0]), y: Y(p[1]) })));
      out.push(path(`g:s:${s.id}`, 'mid', cls('cs-series', tone, s.style && `is-${s.style}`), d, { points: line }));
      if (s.dots) points.forEach((p, i) => out.push(circle(`g:s:${s.id}:${i}`, 'mid', cls('cs-series-dot', tone), X(p[0]), Y(p[1]), 3.6)));
      if (s.label) {
        const last = points.at(-1);
        out.push(text(`g:s:${s.id}:t`, 'top', cls('cs-series-label', tone), X(last[0]) - 4, Y(last[1]) - 12, s.label, { path: line, end: 'end' }));
      }
    }
  }
  for (const ref of chart.refs || []) {
    const y = Y(ref.value);
    const tone = toneClass(ref.tone, 'warn');
    const key = `g:r:${ref.id || ref.label}`;
    out.push(path(key, 'back', cls('cs-ref', tone), `M${f(x0)} ${f(y)}H${f(x1)}`, { points: sampleLink({ x: x0, y }, null, { x: x1, y }, 48) }));
    if (ref.label) out.push(text(`${key}:t`, 'top', cls('cs-ref-label', ref.at === 'left' && 'is-mark', tone), ref.at === 'left' ? x0 + 6 : x1 - 4, ref.below ? y + 17 : y - 7, ref.label, { path: sampleLink({ x: x0, y }, null, { x: x1, y }), end: ref.at === 'left' ? 'start' : 'end', below: ref.below }));
  }
  if (X) {
    for (const mark of chart.marks || []) {
      const x = X(mark.at);
      const tone = toneClass(mark.tone, 'warn');
      const key = `g:m:${mark.id || mark.label}`;
      out.push(path(key, 'back', cls('cs-ref', 'is-mark', tone), `M${f(x)} ${f(y0 - 4)}V${f(y1)}`, { points: sampleLink({ x, y: y0 - 4 }, null, { x, y: y1 }) }));
      const left = x > x0 + (x1 - x0) * 0.6;
      if (mark.label) out.push(text(`${key}:t`, 'top', cls('cs-ref-label', !left && 'is-mark', tone), left ? x - 6 : x + 6, y0 + 10 + (mark.row || 0) * 18, mark.label, { path: sampleLink({ x, y: y0 + 4 + (mark.row || 0) * 18 }, null, { x, y: y1 }), end: 'start' }));
    }
  }
  return out;
}

/** Os elementos de todas as figuras de uma cena, cada um com a camada em que vai (back, mid ou top). */
export function figureItems(scene, view, prefix) {
  return [...zoneItems(scene.zones, view), ...cellItems(scene.cells, view), ...timelineItems(scene.timeline, view, prefix), ...chartItems(scene.chart, view)];
}

const applyStyle = (node, style) => {
  for (const [key, value] of Object.entries(style || {})) node.style.setProperty(key, value);
};

/** Aperta um texto que passou da largura máxima (a fonte pode ser larga). */
export function fitText(node) {
  const max = Number(node.dataset.fit);
  if (!max) return;
  node.removeAttribute('textLength');
  node.removeAttribute('lengthAdjust');
  if (node.getComputedTextLength() > max) {
    node.setAttribute('textLength', String(Math.max(8, max)));
    node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
}

/**
 * Põe os elementos nas camadas ({ back, mid, top }): o que tem a mesma chave continua (e a transição de CSS leva da
 * posição velha à nova), o novo entra (com o estilo de entrada, se houver, e invisível, e no quadro seguinte vai ao
 * final), o que sumiu sai com fadeOut. Elementos que continuam não mudam de lugar no DOM, para não perder a transição.
 */
export function reconcileFigures(layers, items, { animate, fadeOut }) {
  const current = new Map();
  for (const layer of Object.values(layers)) for (const child of layer.children) if (!child.classList.contains('is-leaving')) current.set(child.dataset.key, child);
  const wanted = new Map(items.map((item) => [item.key, item]));
  for (const [key, node] of current) {
    const item = wanted.get(key);
    if (!item || item.tag !== node.localName || layers[item.layer] !== node.parentNode) {
      current.delete(key);
      fadeOut(node);
    }
  }
  const entering = [];
  for (const item of items) {
    let node = current.get(item.key);
    const fresh = !node;
    if (fresh) {
      node = document.createElementNS(NS, item.tag);
      node.dataset.key = item.key;
    }
    node.setAttribute('class', item.cls);
    for (const [key, value] of Object.entries(item.attrs || {})) node.setAttribute(key, value);
    if ('text' in item) node.textContent = item.text;
    if (item.fit) node.dataset.fit = String(item.fit);
    else delete node.dataset.fit;
    node.finalStyle = item.style;
    item.node = node;
    if (fresh && animate) {
      applyStyle(node, { ...item.style, ...(item.enter || {}) });
      node.classList.add('is-entering');
      entering.push(node);
    } else applyStyle(node, item.style);
    if (fresh) layers[item.layer].append(node);
    if (item.tag === 'text') fitText(node);
  }
  if (entering.length) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        for (const node of entering) {
          if (!node.isConnected) continue;
          node.classList.remove('is-entering');
          applyStyle(node, node.finalStyle);
        }
      }),
    );
  }
}
