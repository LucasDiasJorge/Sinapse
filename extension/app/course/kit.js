// Peças para montar os diagramas das aulas sem repetir objetos inteiros. O palco tem 760 × 400: x e y são o centro do
// nó. Opções de um nó: sub (segunda linha), tone (accent, ok, warn, danger, violet), badge (etiqueta no canto),
// load (0 a 1: a barra de carga embaixo), down (caiu), dim (apagado), hot (sobrecarregado, pulsa), w e h (tamanho).
// Ligação: label, style (dashed, fail, faint). Fluxo: a ligação por onde passam os pontinhos, back (no sentido
// contrário), tone, n (quantos) e dur (segundos para atravessar).

const node = (kind) => (x, y, label, extra = {}) => ({ kind, x, y, label, ...extra });

export const user = node('user');
export const phone = node('phone');
export const server = node('server');
export const db = node('db');
export const cache = node('cache');
export const queue = node('queue');
export const lb = node('lb');
export const worker = node('worker');
export const service = node('service');
export const cdn = node('cdn');
export const table = node('table');
export const index = node('index');
export const box = node('box');
export const mail = node('mail');
export const disk = node('disk');

export const link = (from, to, extra = {}) => ({ from, to, ...extra });
export const flow = (linkId, extra = {}) => ({ link: linkId, ...extra });

/** Um fluxo de ida e outro de volta pela mesma ligação (pedido e resposta). */
export const roundTrip = (linkId, extra = {}) => [flow(linkId, extra), flow(linkId, { tone: 'ok', ...extra, back: true })];

/** Junta pedaços de cena: { nodes, links, flows } de vários lugares numa só. */
export function scene(...parts) {
  const out = { nodes: {}, links: {}, flows: [] };
  for (const part of parts) {
    Object.assign(out.nodes, part.nodes);
    Object.assign(out.links, part.links);
    out.flows.push(...(part.flows || []));
  }
  return out;
}
