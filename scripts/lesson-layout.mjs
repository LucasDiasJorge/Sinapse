// Confere o desenho das figuras (linha do tempo, gráfico, células, áreas) sem abrir o navegador: monta os elementos com
// o mesmo figureItems do palco e estima o tamanho de cada rótulo pela fonte (OpenDyslexic é larga, ~0,72 em por letra).
// Os rótulos que o app move sozinho (labels.js) são conferidos no lugar para onde ele os leva. Aponta rótulo em cima de
// rótulo, rótulo em cima de um ponto da linha do tempo e rótulo saindo do palco: problemas que o JSON válido não mostra
// e que só apareciam olhando a aula. É estimativa; trate como aviso, não como erro.
import { figureItems } from '../extension/app/course/figures.js';
import { placeLabels } from '../extension/app/course/labels.js';

const STAGE = { w: 760, h: 400 };
const VIEW = { w: 900, h: 420 };
const view = {
  w: VIEW.w,
  h: VIEW.h,
  sx: VIEW.w / STAGE.w,
  toView: (x, y) => ({ x: (x * VIEW.w) / STAGE.w, y: y + (VIEW.h - STAGE.h) / 2 }),
};
const EM = 0.72;
const MARGIN = 6;

// Classe → [tamanho da fonte, âncora]. Modificadores mudam a âncora (is-side, is-mark, is-tick, is-x).
const FONTS = {
  'cs-zone-label': [12.5, 'start'],
  'cs-cell-text': [14, 'middle'],
  'cs-cell-sub': [11, 'middle'],
  'cs-cell-index': [11, 'middle'],
  'cs-cells-label': [13, 'start'],
  'cs-pointer-label': [13, 'middle'],
  'cs-lane-label': [14, 'end'],
  'cs-lane-sub': [11, 'end'],
  'cs-axis-label': [12, 'end'],
  'cs-tl-label': [13, 'middle'],
  'cs-tl-mark-label': [13, 'middle'],
  'cs-chart-tick': [12, 'end'],
  'cs-chart-title': [15, 'start'],
  'cs-chart-axis-label': [12, 'start'],
  'cs-bar-value': [13, 'middle'],
  'cs-bar-label': [12, 'middle'],
  'cs-series-label': [13.5, 'end'],
  'cs-ref-label': [13, 'end'],
};

function anchorOf(classes, base) {
  if (classes.includes('is-side')) return 'start';
  if (classes.includes('cs-ref-label') && classes.includes('is-mark')) return 'start';
  if (classes.includes('cs-axis-label') && classes.includes('is-tick')) return 'middle';
  if (classes.includes('cs-chart-tick') && classes.includes('is-x')) return 'middle';
  if (classes.includes('cs-chart-axis-label') && classes.includes('is-x')) return 'end';
  return base;
}

const translate = (style) => {
  const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(style?.transform || '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
};

function textBox(item) {
  const classes = String(item.cls || '').split(/\s+/);
  const kind = classes.find((c) => FONTS[c]);
  const at = translate(item.style);
  if (!kind || !at || !item.text.trim()) return null;
  const [size, base] = FONTS[kind];
  let w = [...item.text].length * size * EM;
  if (item.fit) w = Math.min(w, item.fit);
  const anchor = anchorOf(classes, base);
  const left = anchor === 'start' ? at.x : anchor === 'end' ? at.x - w : at.x - w / 2;
  return { text: item.text, x0: left, x1: left + w, y0: at.y - size * 0.8, y1: at.y + size * 0.25, path: item.path, end: item.end, below: item.below };
}

/** O app procura um lugar livre para o rótulo que tem caminho (setas, séries, marcas): aqui também, com o tamanho estimado. */
function moveLabels(texts, items) {
  const box = (t) => ({ x: t.x0, y: t.y0, w: t.x1 - t.x0, h: t.y1 - t.y0 });
  const free = texts.filter((t) => t.path);
  const labels = free.map((t) => ({ ...box(t), path: t.path, end: t.end, below: t.below }));
  const lines = items.map((item) => item.points).filter(Boolean);
  const px = (item, ...keys) => keys.map((key) => parseFloat(item.style[key]));
  const shapes = items.flatMap((item) => {
    if (item.tag === 'rect' && !String(item.cls).includes('cs-zone')) {
      const [x, y, w, h] = px(item, 'x', 'y', 'width', 'height');
      return [{ x, y, w, h }];
    }
    if (item.tag !== 'circle' || !String(item.cls).includes('cs-tl-dot')) return [];
    const [x, y] = px(item, 'cx', 'cy');
    return [{ x: x - 6, y: y - 6, w: 12, h: 12 }];
  });
  placeLabels(labels, { boxes: [...texts.filter((t) => !t.path).map(box), ...shapes], lines, view: { x: 4, y: 4, w: view.w - 8, h: view.h - 8 } })
    .forEach((r, i) => Object.assign(free[i], { x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h }));
}

const overlaps = (a, b, pad = 1) => a.x0 + pad < b.x1 && b.x0 + pad < a.x1 && a.y0 + pad < b.y1 && b.y0 + pad < a.y1;

/** Os avisos de desenho de um passo (lista de frases curtas). */
export function layoutWarnings(scene) {
  if (!scene || !(scene.timeline || scene.chart || scene.cells || scene.zones)) return [];
  const items = figureItems(scene, view, 'check');
  const texts = items.filter((item) => item.tag === 'text').map(textBox).filter(Boolean);
  moveLabels(texts, items);
  const dots = items
    .filter((item) => item.tag === 'circle' && String(item.cls).includes('cs-tl-dot'))
    .map((item) => {
      const cx = parseFloat(item.style.cx), cy = parseFloat(item.style.cy), r = parseFloat(item.style.r);
      return { x0: cx - r, x1: cx + r, y0: cy - r, y1: cy + r };
    });
  const out = [];
  for (const t of texts) {
    if (t.x0 < MARGIN || t.x1 > view.w - MARGIN || t.y0 < 0 || t.y1 > view.h) out.push(`“${t.text}” sai do palco`);
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++)
      if (overlaps(texts[i], texts[j])) out.push(`“${texts[i].text}” e “${texts[j].text}” se sobrepõem`);
  for (const t of texts) if (dots.some((d) => overlaps(t, d, 0))) out.push(`“${t.text}” fica em cima de um ponto da linha do tempo`);
  return [...new Set(out)];
}
