// Onde pôr os rótulos das setas para nenhum cobrir uma caixa, outro texto ou uma linha. Conta pura, sem DOM: a mesma
// de ui/LabelPlacer.kt, no Android. Retângulos: { x, y, w, h }, com x e y no canto de cima, à esquerda.

const ALONG = [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3]; // onde, no caminho, a partir do lugar preferido
const AWAY = [0, 5, 11, 18, 27, 38, 50, 64]; // quanto a mais longe da linha
const GAP = 3; // folga entre o rótulo e a própria linha
const PAD = 2; // folga em volta do rótulo ao medir o que ele cobre

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};
const covers = (r, p) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;

/** O ponto em t (0 a 1) de uma linha feita de pontos, e a direção dela ali. */
function pointAt(path, t) {
  const at = t * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(at));
  const [a, b] = [path[i], path[i + 1]];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x + (b.x - a.x) * (at - i), y: a.y + (b.y - a.y) * (at - i), ux: (b.x - a.x) / len, uy: (b.y - a.y) / len };
}

/** O quanto um lugar é ruim: cobrir texto ou caixa pesa mais, depois as linhas, depois ficar longe do meio da seta. */
function cost(rect, { boxes, lines, own, placed, view }) {
  const r = { x: rect.x - PAD, y: rect.y - PAD, w: rect.w + 2 * PAD, h: rect.h + 2 * PAD };
  const size = r.w * r.h;
  let sum = 0;
  for (const box of boxes) sum += (overlap(r, box) / size) * 260;
  for (const box of placed) if (box) sum += (overlap(r, box) / size) * 320;
  for (const line of lines) if (line !== own) sum += line.filter((p) => covers(r, p)).length * 5;
  sum += own.filter((p) => covers(rect, p)).length * 7;
  if (view) sum += (1 - overlap(r, view) / size) * 600;
  return sum;
}

/**
 * labels: [{ w, h, path, end, below }], com path (a seta, a curva) em pontos igualmente espaçados; end: 'start' ou 'end'
 * para ficar perto de uma ponta, e não do meio; below: prefere embaixo. boxes: o que não pode ser coberto; lines: as
 * linhas da figura, em pontos. → o retângulo de cada rótulo, na ordem dada. Cada um vai para o lugar mais barato; uma
 * segunda volta reposiciona os primeiros, que não conheciam os últimos.
 */
export function placeLabels(labels, { boxes = [], lines = [], view = null } = {}) {
  const placed = labels.map(() => null);
  for (let round = 0; round < 2; round++) {
    labels.forEach(({ w, h, path, end, below }, index) => {
      const inset = Math.min(0.5, (w / 2 + 4) / (pathLength(path) || 1));
      const middle = end === 'start' ? inset : end === 'end' ? 1 - inset : 0.5;
      placed[index] = null;
      let best = null;
      for (const step of ALONG) {
        const t = middle + step;
        if (t < 0 || t > 1) continue;
        const p = pointAt(path, t);
        // A normal que aponta para cima (ou para a direita, numa seta em pé).
        let [nx, ny] = [p.uy, -p.ux];
        if (ny > 0.001 || (Math.abs(ny) <= 0.001 && nx < 0)) [nx, ny] = [-nx, -ny];
        // O mínimo para o retângulo não encostar na linha.
        const clear = (Math.abs(nx) * w + Math.abs(ny) * h) / 2 + GAP;
        const ways = [[nx, ny, clear]];
        // Numa seta inclinada, também dá para ir só para o lado, na mesma altura.
        if (Math.abs(ny) > 0.05 && Math.abs(nx) > 0.3) ways.push([Math.sign(nx), 0, clear / Math.abs(nx)]);
        for (const [dx, dy, from] of ways) for (const side of [1, -1]) {
          for (const away of AWAY) {
            const rect = { x: p.x + side * dx * (from + away) - w / 2, y: p.y + side * dy * (from + away) - h / 2, w, h };
            const value = cost(rect, { boxes, lines, own: path, placed, view }) + away * 0.9 + Math.abs(step) * 24 + (side < 0 === !below ? 4 : 0);
            if (!best || value < best.value - 1e-6) best = { value, rect };
          }
        }
      }
      placed[index] = best.rect;
    });
  }
  return placed;
}

const pathLength = (path) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0);

/** Uma linha quebrada em pontos igualmente espaçados. */
export function samplePath(points, count = 48) {
  const total = pathLength(points);
  if (points.length < 2 || !total) return [points[0], points[0]];
  const out = [];
  let i = 0;
  let before = 0; // o comprimento até o começo do trecho i
  for (let k = 0; k <= count; k++) {
    const want = (total * k) / count;
    let len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    while (before + len < want - 1e-9 && i < points.length - 2) {
      before += len;
      i++;
      len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    }
    const t = len ? (want - before) / len : 0;
    out.push({ x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t });
  }
  return out;
}

/** Uma curva (ou reta) em pontos: a, b e, na curva, o ponto de controle. */
export function sampleLink(a, control, b, count = 24) {
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count;
    const u = 1 - t;
    return control
      ? { x: u * u * a.x + 2 * u * t * control.x + t * t * b.x, y: u * u * a.y + 2 * u * t * control.y + t * t * b.y }
      : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}
