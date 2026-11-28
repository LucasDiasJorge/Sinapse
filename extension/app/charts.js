// Gráficos pequenos em SVG, sem biblioteca: a linha da evolução de uma nota (0 a 100) no tempo, usada no painel do
// código de cada projeto e nas dimensões do painel de evolução.
import { html } from '../lib/dom.js';

const round = (value) => Math.round(value * 10) / 10;

/**
 * A linha de pontos { at, score } no tempo, com o último ponto marcado. A escala vertical acompanha os valores (com
 * pelo menos 8 pontos de altura, para uma variação pequena não parecer um abismo). '' com menos de 2 pontos.
 */
export function sparkline(points, { width = 96, height = 26, label = '' } = {}) {
  if (!points || points.length < 2) return '';
  const pad = 3;
  const scores = points.map((p) => p.score);
  const span = Math.max(8, Math.max(...scores) - Math.min(...scores));
  const middle = (Math.max(...scores) + Math.min(...scores)) / 2;
  const first = points[0].at;
  const last = points.at(-1).at;
  const x = (p, index) => round(pad + (last > first ? (p.at - first) / (last - first) : index / (points.length - 1)) * (width - 2 * pad));
  const y = (score) => round(pad + ((middle + span / 2 - score) / span) * (height - 2 * pad));
  const end = points.at(-1);
  return html`<svg class="spark" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}" role="img" aria-label="${label || `Evolução: ${scores.join(', ')}`}">
    <polyline points="${points.map((p, index) => `${x(p, index)},${y(p.score)}`).join(' ')}"></polyline>
    <circle cx="${String(x(end, points.length - 1))}" cy="${String(y(end.score))}" r="2.4"></circle>
  </svg>`;
}
