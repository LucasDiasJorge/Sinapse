// O palco das aulas: um SVG que desenha os nós, as ligações e os pedidos andando por elas (os pontinhos). Ao trocar
// de passo, os nós que continuam deslizam até a nova posição, os novos aparecem e os que saem somem, para o olho
// acompanhar o que mudou. Sem animação (movimento reduzido ou modo leve), tudo muda de uma vez e as ligações com
// pedidos ganham setas no lugar dos pontinhos.
import { escapeHtml } from '../../lib/util.js';
import { figureItems, fitText, reconcileFigures } from './figures.js';
import { placeLabels, sampleLink } from './labels.js';

const NS = 'http://www.w3.org/2000/svg';
// As aulas são escritas num palco de 760 × 400; o desenho espalha os nós num palco mais largo, para sobrar espaço
// entre eles quando a fonte é larga.
export const STAGE = { w: 760, h: 400 };
const VIEW = { w: 900, h: 420 };
const toView = (x, y) => ({ x: (x * VIEW.w) / STAGE.w, y: y + (VIEW.h - STAGE.h) / 2 });
const NODE = { w: 132, h: 54 };
// Um nó cresce até caber o texto (a fonte pode ser larga, como a OpenDyslexic); passando disso, o texto se aperta.
const MAX_NODE_W = 224;
const TEXT_X = 44;
const TWEEN_MS = 520;
const FADE_MS = 320;

const ICONS = {
  user: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17.5h2"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="1.6"/><rect x="4" y="13" width="16" height="7" rx="1.6"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>',
  cache: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  queue: '<rect x="3" y="7" width="4.2" height="10" rx="1"/><rect x="9.9" y="7" width="4.2" height="10" rx="1"/><rect x="16.8" y="7" width="4.2" height="10" rx="1"/>',
  lb: '<circle cx="5" cy="12" r="2.2"/><path d="M7.2 12H11m0 0 7-6m-7 6h8m-8 0 7 6"/><path d="M16 5.5h2.5V8M17 12h2M16 18.5h2.5V16"/>',
  worker: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  service: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>',
  cdn: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z"/>',
  table: '<rect x="3.5" y="5" width="17" height="14" rx="1.6"/><path d="M3.5 10h17M3.5 14.5h17M9.5 10v9"/>',
  index: '<circle cx="12" cy="5" r="2"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="18.5" r="2"/><path d="M12 7v4.5m0 0-6 5m6-5 6 5"/>',
  box: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/>',
  mail: '<rect x="3.5" y="6" width="17" height="12" rx="1.6"/><path d="m4 7 8 6 8-6"/>',
  disk: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M7 14h.01M10.5 14h6"/>',
};
const TONES = ['accent', 'ok', 'warn', 'danger', 'violet', 'ink'];
const DOWN = '<path class="cs-x" d="M5 5l14 14M19 5 5 19"/>';

const el = (name, attrs = {}) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
let sceneCount = 0;

/** Onde a linha que sai do centro de um nó na direção (dx, dy) cruza a borda dele, com uma folga. */
function edgePoint(node, dx, dy, gap = 5) {
  const hw = node.w / 2 + gap;
  const hh = node.h / 2 + gap;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: node.x + dx * t, y: node.y + dy * t };
}

/** O caminho de uma ligação entre dois nós (reta, ou curva com bend), o ponto do meio e os pontos dela (para os rótulos). */
function linkGeometry(a, b, bend = 0) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const control = { x: (a.x + b.x) / 2 + (dy / len) * bend, y: (a.y + b.y) / 2 - (dx / len) * bend };
  const start = edgePoint(a, control.x - a.x, control.y - a.y);
  const end = edgePoint(b, control.x - b.x, control.y - b.y);
  if (!bend) return { d: `M${start.x.toFixed(1)} ${start.y.toFixed(1)}L${end.x.toFixed(1)} ${end.y.toFixed(1)}`, mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, points: () => sampleLink(start, null, end) };
  const mid = { x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x, y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y };
  return { d: `M${start.x.toFixed(1)} ${start.y.toFixed(1)}Q${control.x.toFixed(1)} ${control.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`, mid, points: () => sampleLink(start, control, end) };
}

function nodeClass(node) {
  return ['cs-node', `kind-${node.kind}`, node.tone && `tone-${node.tone}`, node.down && 'is-down', node.dim && 'is-dim', node.hot && 'is-hot'].filter(Boolean).join(' ');
}

function nodeInner(node, w, h) {
  const load = Math.max(0, Math.min(1, Number(node.load) || 0));
  const labelY = node.sub ? h / 2 - 3 : h / 2 + 4;
  const loadTone = load >= 0.9 ? 'danger' : load >= 0.7 ? 'warn' : 'ok';
  return `
    ${node.hot ? `<rect class="cs-hot-ring" x="-4" y="-4" width="${w + 8}" height="${h + 8}" rx="15"/>` : ''}
    <rect class="cs-box" width="${w}" height="${h}" rx="12"/>
    <g class="cs-icon" transform="translate(12 ${h / 2 - 12})">${ICONS[node.kind] || ICONS.box}${node.down ? DOWN : ''}</g>
    <text class="cs-label" x="${TEXT_X}" y="${labelY}">${escapeHtml(node.label || '')}</text>
    ${node.sub ? `<text class="cs-sub" x="${TEXT_X}" y="${h / 2 + 13}">${escapeHtml(node.sub)}</text>` : ''}
    ${'load' in node ? `<rect class="cs-load-bg" x="12" y="${h - 7}" width="${w - 24}" height="3" rx="1.5"/><rect class="cs-load tone-${loadTone}" x="12" y="${h - 7}" width="${((w - 24) * load).toFixed(1)}" height="3" rx="1.5"/>` : ''}
    ${node.badge ? `<g class="cs-badge" transform="translate(${w - 6} -9)"><rect height="18" rx="9"/><text y="12.5">${escapeHtml(node.badge)}</text></g>` : ''}`;
}

/** Alarga o nó até caber o rótulo e a segunda linha (medidos depois de desenhados); acima do máximo, aperta o texto. */
function fitNode(state) {
  const measure = () => [...state.group.querySelectorAll('.cs-label, .cs-sub')].map((text) => ({ text, width: text.getComputedTextLength() }));
  const need = Math.ceil(Math.max(0, ...measure().map((m) => m.width))) + TEXT_X + 14;
  const w = Math.max(state.baseW, Math.min(MAX_NODE_W, need));
  if (w !== state.w) {
    state.w = w;
    state.group.innerHTML = nodeInner(state.data, w, state.h);
  }
  const room = w - TEXT_X - 12;
  for (const { text, width } of measure()) {
    if (width > room) {
      text.setAttribute('textLength', String(room));
      text.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }
  fitBadge(state.group);
}

/** O tamanho de um texto do desenho: largura, altura, quanto sobe da linha de base e o alinhamento. */
function textSize(node) {
  const style = getComputedStyle(node);
  const font = parseFloat(style.fontSize) || 12;
  return { w: node.getComputedTextLength(), h: font * 1.2, rise: font * 0.95, anchor: style.textAnchor };
}

/** Leva o rótulo de uma figura para o lugar escolhido. */
function placeText(item, rect, size) {
  const x = rect.x + size.w * ({ middle: 0.5, end: 1 }[size.anchor] || 0);
  item.style.transform = `translate(${x.toFixed(1)}px, ${(rect.y + size.rise).toFixed(1)}px)`;
  item.node.finalStyle = item.style;
  if (!item.node.classList.contains('is-entering')) item.node.style.setProperty('transform', item.style.transform);
}

/** Ajusta a pílula das etiquetas ao texto, que só tem largura depois de desenhado. */
function fitBadge(group) {
  const badge = group.querySelector('.cs-badge');
  if (!badge) return;
  const text = badge.querySelector('text');
  const width = Math.ceil(text.getComputedTextLength()) + 16;
  const rect = badge.querySelector('rect');
  rect.setAttribute('x', String(-width));
  rect.setAttribute('width', String(width));
  text.setAttribute('x', String(-width + 8));
}

/**
 * Cria o palco dentro de host. → { update(scene, { instant }), destroy() }. motion: false desliga a animação dos
 * pontinhos e o deslizar dos nós.
 */
export function createScene(host, { motion = true, label = '' } = {}) {
  const prefix = `cs${++sceneCount}`;
  const svg = el('svg', { class: 'cs-svg', viewBox: `0 0 ${VIEW.w} ${VIEW.h}`, role: 'img', 'aria-label': label });
  const marker = (id, className) => `<marker id="${prefix}-${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 9 5 0 9z" class="${className}"/></marker>`;
  svg.innerHTML = `<defs>${marker('arrow', 'cs-arrow')}${marker('axis', 'cs-arrow is-axis')}${TONES.map((tone) => marker(`m-${tone}`, `cs-arrow tone-${tone}`)).join('')}</defs>`;
  const figBack = el('g', { class: 'cs-fig is-back' });
  const linksLayer = el('g', { class: 'cs-links' });
  const flowsLayer = el('g', { class: 'cs-flows' });
  const figMid = el('g', { class: 'cs-fig is-mid' });
  const nodesLayer = el('g', { class: 'cs-nodes' });
  const labelsLayer = el('g', { class: 'cs-link-labels' });
  const figTop = el('g', { class: 'cs-fig is-top' });
  svg.append(figBack, linksLayer, flowsLayer, figMid, nodesLayer, labelsLayer, figTop);
  const figLayers = { back: figBack, mid: figMid, top: figTop };
  const figView = { w: VIEW.w, h: VIEW.h, sx: VIEW.w / STAGE.w, toView };
  host.replaceChildren(svg);

  const nodes = new Map(); // id → { group, x, y, w, h, from, to }
  const links = new Map(); // id → { path, label, data }
  let figures = []; // as figuras do passo, com o elemento de cada uma
  let frame = 0;
  const timers = new Set();
  const later = (fn, ms) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  };

  const place = (state) => state.group.setAttribute('transform', `translate(${(state.x - state.w / 2).toFixed(1)} ${(state.y - state.h / 2).toFixed(1)})`);
  const drawLinks = () => {
    for (const state of links.values()) {
      const a = nodes.get(state.data.from);
      const b = nodes.get(state.data.to);
      if (!a || !b) continue;
      const geometry = linkGeometry(a, b, state.data.bend || 0);
      state.path.setAttribute('d', geometry.d);
      if (state.label) {
        const off = state.offset || { x: 0, y: -7 };
        state.label.setAttribute('x', (geometry.mid.x + off.x).toFixed(1));
        state.label.setAttribute('y', (geometry.mid.y + off.y).toFixed(1));
      }
    }
  };

  /**
   * Escolhe o lugar de cada rótulo (das ligações e das mensagens da linha do tempo) com os nós já no lugar final. O das
   * ligações fica guardado como distância ao meio da seta: enquanto os nós deslizam, ele acompanha.
   */
  const settleLabels = () => {
    const boxes = [];
    const lines = [];
    const labels = [];
    const at = (state) => ({ ...(state.to || state), w: state.w, h: state.h });
    for (const state of nodes.values()) {
      const { x, y, w, h } = at(state);
      boxes.push({ x: x - w / 2, y: y - h / 2, w, h });
      if (state.data.badge) {
        const width = Number(state.group.querySelector('.cs-badge rect')?.getAttribute('width')) || 40;
        boxes.push({ x: x + w / 2 - 6 - width, y: y - h / 2 - 9, w: width, h: 18 });
      }
    }
    const items = figures.filter((item) => svg.contains(item.node));
    for (const item of items) {
      if (item.points) lines.push(item.points);
      if (item.tag === 'rect' && !item.cls.includes('cs-zone')) boxes.push({ x: parseFloat(item.style.x), y: parseFloat(item.style.y), w: parseFloat(item.style.width), h: parseFloat(item.style.height) });
      if (item.tag === 'circle' && item.cls.includes('cs-tl-dot')) boxes.push({ x: parseFloat(item.style.cx) - 6, y: parseFloat(item.style.cy) - 6, w: 12, h: 12 });
      if (item.tag !== 'text' || !item.text) continue;
      const size = textSize(item.node);
      if (item.path) labels.push({ ...size, path: item.path, end: item.end, below: item.below, put: (rect) => placeText(item, rect, size) });
      else boxes.push({ x: item.at.x - size.w * ({ middle: 0.5, end: 1 }[size.anchor] || 0), y: item.at.y - size.rise, w: size.w, h: size.h });
    }
    for (const state of links.values()) {
      const [a, b] = [nodes.get(state.data.from), nodes.get(state.data.to)];
      if (!a || !b) continue;
      const geometry = linkGeometry(at(a), at(b), state.data.bend || 0);
      const path = geometry.points();
      lines.push(path);
      if (!state.label) continue;
      const size = textSize(state.label);
      labels.push({ ...size, path, put: (rect) => (state.offset = { x: rect.x + size.w / 2 - geometry.mid.x, y: rect.y + size.rise - geometry.mid.y }) });
    }
    const places = placeLabels(labels, { boxes, lines, view: { x: 4, y: 4, w: VIEW.w - 8, h: VIEW.h - 8 } });
    labels.forEach((label, i) => label.put(places[i]));
  };

  const fadeOut = (element) => {
    element.classList.add('is-leaving');
    later(() => element.remove(), FADE_MS);
  };
  const fadeIn = (element) => {
    element.classList.add('is-entering');
    requestAnimationFrame(() => requestAnimationFrame(() => element.classList.remove('is-entering')));
  };

  function update(scene, { instant = false } = {}) {
    const animate = motion && !instant;
    cancelAnimationFrame(frame);
    // Figuras (áreas, células, linha do tempo, gráfico): sem animação, as transições de CSS ficam desligadas.
    svg.classList.toggle('is-instant', !animate);
    figures = figureItems(scene, figView, prefix);
    reconcileFigures(figLayers, figures, { animate, fadeOut });
    if (!animate) {
      svg.getBoundingClientRect();
      if (motion) requestAnimationFrame(() => svg.classList.remove('is-instant'));
    }
    // Nós: os que continuam vão deslizar; os novos aparecem já no lugar; os que saíram somem.
    const wanted = scene.nodes || {};
    for (const [id, state] of nodes) {
      if (wanted[id]) continue;
      nodes.delete(id);
      fadeOut(state.group);
    }
    for (const [id, data] of Object.entries(wanted)) {
      const w = data.w || NODE.w;
      const h = data.h || NODE.h;
      const at = toView(data.x, data.y);
      let state = nodes.get(id);
      if (!state) {
        const group = el('g', { 'data-id': id });
        nodesLayer.append(group);
        state = { group, x: at.x, y: at.y, w, h };
        nodes.set(id, state);
        if (animate) fadeIn(group);
      }
      state.from = { x: state.x, y: state.y };
      state.to = at;
      state.data = data;
      state.baseW = w;
      state.w = w;
      state.h = h;
      state.group.setAttribute('class', nodeClass(data));
      state.group.innerHTML = nodeInner(data, w, h);
      fitNode(state);
      place(state);
    }
    // Ligações: recriadas quando mudam de ponta; as outras só trocam de estilo e rótulo.
    const wantedLinks = scene.links || {};
    const flowing = new Map();
    for (const flow of scene.flows || []) flowing.set(flow.link, { ...(flowing.get(flow.link) || {}), [flow.back ? 'back' : 'ahead']: true });
    for (const [id, state] of links) {
      const next = wantedLinks[id];
      if (next && next.from === state.data.from && next.to === state.data.to) continue;
      links.delete(id);
      fadeOut(state.path);
      if (state.label) fadeOut(state.label);
    }
    for (const [id, data] of Object.entries(wantedLinks)) {
      let state = links.get(id);
      if (!state) {
        const path = el('path', { id: `${prefix}-l-${id}` });
        linksLayer.append(path);
        state = { path, label: null, data };
        links.set(id, state);
        if (animate) fadeIn(path);
      }
      state.data = data;
      state.path.setAttribute('class', ['cs-link', data.style && `is-${data.style}`].filter(Boolean).join(' '));
      const arrows = !motion ? flowing.get(id) : null;
      if (arrows?.ahead) state.path.setAttribute('marker-end', `url(#${prefix}-arrow)`);
      else state.path.removeAttribute('marker-end');
      if (arrows?.back) state.path.setAttribute('marker-start', `url(#${prefix}-arrow)`);
      else state.path.removeAttribute('marker-start');
      if (data.label) {
        if (!state.label) {
          state.label = el('text', { class: 'cs-link-label' });
          labelsLayer.append(state.label);
        }
        state.label.textContent = data.label;
      } else if (state.label) {
        state.label.remove();
        state.label = null;
      }
    }
    // Pedidos andando: pontinhos que seguem o caminho da ligação, espaçados por igual.
    flowsLayer.replaceChildren();
    if (motion) {
      for (const flow of scene.flows || []) {
        if (!wantedLinks[flow.link]) continue;
        const count = Math.max(1, Math.min(12, flow.n || 2));
        const dur = flow.dur || 1.8;
        for (let i = 0; i < count; i++) {
          const dot = el('circle', { r: '4', class: `cs-dot tone-${flow.tone || 'accent'}` });
          const move = el('animateMotion', { dur: `${dur}s`, repeatCount: 'indefinite', begin: `${(-(i * dur) / count).toFixed(2)}s`, calcMode: 'linear', ...(flow.back ? { keyPoints: '1;0', keyTimes: '0;1' } : {}) });
          const mpath = el('mpath', { href: `#${prefix}-l-${flow.link}` });
          move.append(mpath);
          dot.append(move);
          flowsLayer.append(dot);
        }
      }
    }
    settleLabels();
    // O deslizar: os nós vão de from a to, e as ligações acompanham a cada quadro.
    const moving = [...nodes.values()].filter((s) => s.from.x !== s.to.x || s.from.y !== s.to.y);
    if (!animate || !moving.length) {
      for (const state of nodes.values()) Object.assign(state, state.to);
      for (const state of nodes.values()) place(state);
      drawLinks();
      return;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = ease(Math.min(1, (now - start) / TWEEN_MS));
      for (const state of moving) {
        state.x = lerp(state.from.x, state.to.x, t);
        state.y = lerp(state.from.y, state.to.y, t);
        place(state);
      }
      drawLinks();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    drawLinks();
    frame = requestAnimationFrame(tick);
  }

  // A fonte pode terminar de carregar depois do primeiro desenho: mede tudo de novo.
  const refit = () => {
    for (const state of nodes.values()) {
      state.w = state.baseW;
      state.group.innerHTML = nodeInner(state.data, state.w, state.h);
      fitNode(state);
      place(state);
    }
    for (const text of svg.querySelectorAll('.cs-fig text[data-fit]')) fitText(text);
    settleLabels();
    drawLinks();
  };
  document.fonts?.ready.then(() => svg.isConnected && refit());
  document.fonts?.addEventListener('loadingdone', refit);

  return {
    update,
    destroy() {
      cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      document.fonts?.removeEventListener('loadingdone', refit);
      svg.remove();
    },
  };
}
