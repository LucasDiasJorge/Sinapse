// Grafo de força dirigida em canvas, com zoom, pan, arrastar e seleção.
// Física: repulsão aproximada por Barnes–Hut (quadtree), com a colisão no mesmo percurso, molas e gravidade.
// A simulação roda com orçamento de tempo por quadro e para sozinha. O desenho troca o estado do canvas uma vez
// por grupo de estilo, só desenha o que está na tela, e os rótulos que se sobreporiam ficam de fora.
import { perfProfile } from '../lib/performance.js';
const KIND_WEIGHT = { category: 4, project: 3, subcategory: 2, item: 1 };
const KIND_RANK = { category: 0, subcategory: 1, item: 2, project: 3 };
const LINK_KINDS = ['taxonomy', 'project', 'related'];
const LABEL_STYLE = {
  category: { weight: 600, size: 13, min: 11, minZoom: 0 },
  project: { weight: 600, size: 12, min: 10, minZoom: 0 },
  subcategory: { weight: 400, size: 12, min: 9, minZoom: 0.75 },
  item: { weight: 400, size: 11, min: 9, minZoom: 1.7 },
};
// Quem ganha o espaço quando os rótulos se sobrepõem, e a ordem de pintura (os mais importantes por cima).
const LABEL_PRIORITY = ['category', 'project', 'subcategory', 'item'];
const LABEL_LAYERS = ['item', 'subcategory', 'project', 'category'];

const ALPHA_MIN = 0.004;
const VELOCITY_KEEP = 0.6;
const GRAVITY = 0.012;
const REPULSION = 90;
const MAX_FORCE_DIST2 = 900 * 900;
// Barnes–Hut: uma célula de lado s a uma distância d vira um corpo só quando s/d < θ (θ = 0,9).
const THETA2 = 0.81;
const COLLIDE_PAD = 4;
const MAX_DEPTH = 18;
// O orçamento por quadro, os passos da simulação, o resfriamento, a resolução e os rótulos vêm do perfil de desempenho
// (o "PC forte" usa 10 ms, 10 passos, 0,0228, até 2x de resolução e 250 rótulos).
const DRAG_TICKS_PER_FRAME = 2;
const LABEL_MAX = 42;
const LABEL_CELL = 96;
// Rótulos por quadro (fora o do hover e o selecionado): além disso, quase todos se sobreporiam.
// Enquanto o layout ainda se espalha (alpha alto), os títulos dos estudos só pesariam: ficam para depois.
const ITEM_LABEL_ALPHA = 0.3;
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 5;
const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function fontOf(style, px, family) {
  if (style.fontPx !== px || style.fontFamily !== family) {
    style.fontPx = px;
    style.fontFamily = family;
    style.font = `${style.weight} ${px}px ${family}`;
  }
  return style.font;
}

function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export class ForceGraph {
  /** labelMinZoom: { tipo: zoom } troca, só nesta instância, o zoom a partir do qual os rótulos de um tipo aparecem. */
  constructor(canvas, { onSelect, onOpen, onHover, onSettle, labelMinZoom = {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.handlers = { onSelect, onOpen, onHover, onSettle };
    this.labelMinZoom = labelMinZoom;
    // Margem, em pixels, ao enquadrar: quem tem rótulos largos nas bordas pode aumentar.
    this.fitPadding = 60;
    this.nodes = [];
    this.links = [];
    this.byId = new Map();
    this.byKind = { category: [], subcategory: [], item: [], project: [] };
    this.groups = [];
    this.linksByKind = LINK_KINDS.map(() => []);
    this.directedKinds = LINK_KINDS.map(() => false);
    this.important = [];
    this.structure = '';
    this.view = { x: 0, y: 0, k: 1 };
    this.camera = null;
    this.alpha = 0;
    this.hover = null;
    this.selected = null;
    this.query = '';
    this.hasQuery = false;
    this.matchCount = 0;
    this.pointer = null;
    this.pendingMove = null;
    this.fitPending = true;
    this.frameRequested = false;
    this.dirty = false;
    this.maxRadius = 0;
    this.nearNode = null;
    this.nearSet = null;
    this.labelFrame = 0;
    this.pool = [];
    this.poolSize = 0;
    this.stack = [];
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.frame = this.frame.bind(this);
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.syncLabelFont();
  }

  /** Rótulos na fonte da interface (OpenDyslexic ou a do Windows), relida com as cores: a configuração pode mudar. */
  syncLabelFont() {
    const font = `${cssVar('--font-text', "'OpenDyslexic'")}, system-ui, sans-serif`;
    if (font === this.labelFont) return;
    this.labelFont = font;
    for (const n of this.nodes) n.labelW = 0;
    // O canvas não pede a fonte sozinho: medidos antes de ela chegar, os rótulos ficariam com a largura da fonte reserva.
    Promise.all(['400', '600'].map((weight) => document.fonts?.load(`${weight} 12px ${font}`)))
      .then(() => {
        if (this.labelFont !== font) return;
        for (const n of this.nodes) n.labelW = 0;
        this.requestDraw();
      })
      .catch(() => {});
  }

  readColors() {
    this.syncLabelFont();
    this.colors = {
      bg: cssVar('--bg', '#0e1016'),
      text: cssVar('--text', '#e7eaf3'),
      dim: cssVar('--text-dim', '#a2abc0'),
      line: cssVar('--border-strong', '#3a4360'),
      accent: cssVar('--accent', '#7c6cff'),
      accent2: cssVar('--accent-2', '#22d3ee'),
      star: cssVar('--star', '#fbbf24'),
    };
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = Math.min(perfProfile().graph.dpr, window.devicePixelRatio || 1);
    this.width = Math.max(200, rect.width);
    this.height = Math.max(200, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    if (this.fitPending && this.nodes.length) this.fit();
    this.requestDraw();
  }

  /** Troca os dados mantendo as posições. Só reaquece a simulação quando a estrutura (nós ou ligações) mudou. */
  setData(nodes, links) {
    const previous = this.byId;
    const hadSelection = !!this.selected;
    const sorted = [...nodes].sort((a, b) => (KIND_RANK[a.kind] ?? 2) - (KIND_RANK[b.kind] ?? 2));
    let known = 0;
    this.nodes = sorted.map((n, index) => {
      const old = previous.get(n.id);
      const x = Number.isFinite(old?.x) ? old.x : Number.isFinite(n.x) ? n.x : NaN;
      const y = Number.isFinite(old?.y) ? old.y : Number.isFinite(n.y) ? n.y : NaN;
      const placed = !Number.isNaN(x) && !Number.isNaN(y);
      if (placed) known++;
      const label = String(n.label ?? '');
      const labelText = label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label;
      // Todos os nós com o mesmo formato e campos sempre numéricos: o laço da física fica monomórfico no V8
      // (com formatos diferentes por tipo de nó, cada acesso a x/y/vx/vy ficava várias vezes mais lento).
      return {
        id: n.id,
        kind: n.kind,
        label,
        color: n.color || '',
        r: Number(n.r) || 5,
        status: n.status || '',
        important: !!n.important,
        faded: !!n.faded,
        seed: n.seed || '',
        data: n.data || null,
        search: n.search || '',
        index,
        x: placed ? x : NaN,
        y: placed ? y : NaN,
        vx: old ? old.vx : 0,
        vy: old ? old.vy : 0,
        fixed: false,
        fx: 0,
        fy: 0,
        weight: KIND_WEIGHT[n.kind] || 1,
        degree: 0,
        adj: [],
        dim: false,
        vis: true,
        match: false,
        labelText,
        // A largura medida continua valendo enquanto o texto e o tipo forem os mesmos.
        labelW: old && old.labelText === labelText && old.kind === n.kind ? old.labelW : 0,
        labelFrame: -1,
      };
    });
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.placeNew();

    this.links = [];
    this.linksByKind = LINK_KINDS.map(() => []);
    this.directedKinds = LINK_KINDS.map(() => false);
    for (const l of links) {
      const source = this.byId.get(l.source);
      const target = this.byId.get(l.target);
      if (!source || !target || source === target) continue;
      const kindIndex = Math.max(0, LINK_KINDS.indexOf(l.kind));
      // directed: a ligação ganha uma ponta de seta no destino.
      const link = { source, target, kind: LINK_KINDS[kindIndex], kindIndex, distance: Number(l.distance) || 50, strength: l.strength ?? 1, bias: 0.5, directed: !!l.directed };
      this.links.push(link);
      this.linksByKind[kindIndex].push(link);
      if (link.directed) this.directedKinds[kindIndex] = true;
      source.degree++;
      target.degree++;
      source.adj.push(target);
      target.adj.push(source);
    }
    for (const l of this.links) {
      l.strength /= Math.min(l.source.degree, l.target.degree);
      l.bias = l.source.degree / (l.source.degree + l.target.degree);
    }

    this.byKind = { category: [], subcategory: [], item: [], project: [] };
    this.important = [];
    const groups = new Map();
    let maxRadius = 0;
    for (const n of this.nodes) {
      (this.byKind[n.kind] || this.byKind.item).push(n);
      if (n.important) this.important.push(n);
      if (n.r > maxRadius) maxRadius = n.r;
      const key = n.kind === 'item' ? `item|${n.color}|${n.status}|${n.faded ? 1 : 0}` : `${n.kind}|${n.color}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { kind: n.kind, color: n.color, status: n.status, faded: !!n.faded, nodes: [] }));
      group.nodes.push(n);
    }
    // Os nós vêm ordenados por tipo, então os grupos também: áreas por baixo, projetos por cima.
    this.groups = [...groups.values()];
    this.maxRadius = maxRadius;

    const remap = (node) => (node ? this.byId.get(node.id) || null : null);
    this.selected = remap(this.selected);
    this.hover = remap(this.hover);
    if (this.pointer?.node) {
      const node = remap(this.pointer.node);
      if (node) {
        node.fixed = true;
        node.fx = this.pointer.node.fx;
        node.fy = this.pointer.node.fy;
      }
      this.pointer.node = node;
    }
    if (hadSelection && !this.selected) this.handlers.onSelect?.(null);
    this.nearNode = null;
    // Relê as cores: o tema pode ter mudado.
    this.colors = null;
    this.setQuery(this.query);

    const structure = `${this.nodes.map((n) => n.id).join('\n')}\n#\n${this.links.map((l) => `${l.source.id}>${l.target.id}`).join('\n')}`;
    const changed = structure !== this.structure;
    this.structure = structure;
    const count = this.nodes.length;
    if (changed && count) {
      // Posições conhecidas (da sessão ou salvas): só um ajuste leve, sem bagunçar o mapa que o usuário já conhece.
      if (this.fitPending && known === count) this.fit();
      this.reheat(known === count ? 0.08 : known ? Math.min(1, 0.3 + 0.7 * (1 - known / count)) : 1);
    }
    this.requestDraw();
    return changed;
  }

  /**
   * Nós sem posição nascem em espiral (girassol) em volta do nó-semente: espalhados desde o início, colidem
   * pouco e o layout assenta bem mais rápido do que a partir de um amontoado aleatório.
   * Os nós vêm por tipo, então a semente (área antes da subcategoria, que vem antes do estudo) já tem posição.
   */
  placeNew() {
    if (!this.nodes.some((n) => Number.isNaN(n.x))) return;
    const spin = new Map();
    const index = new Map();
    for (const n of this.nodes) {
      if (!Number.isNaN(n.x)) continue;
      const seed = n.seed ? this.byId.get(n.seed) : null;
      if (!seed || Number.isNaN(seed.x)) {
        n.x = (Math.random() - 0.5) * 400;
        n.y = (Math.random() - 0.5) * 400;
        continue;
      }
      const i = index.get(seed) || 0;
      index.set(seed, i + 1);
      if (!spin.has(seed)) spin.set(seed, Math.random() * TAU);
      const spacing = n.r * 2 + COLLIDE_PAD + 3;
      const radius = seed.r + n.r + 8 + spacing * Math.sqrt(i + 0.5);
      const angle = spin.get(seed) + i * GOLDEN_ANGLE;
      n.x = seed.x + Math.cos(angle) * radius;
      n.y = seed.y + Math.sin(angle) * radius;
    }
  }

  setQuery(query) {
    this.query = query || '';
    const q = this.query.trim().toLowerCase();
    let count = 0;
    for (const n of this.nodes) {
      n.match = !!q && !!n.search && n.search.includes(q);
      if (n.match) count++;
    }
    this.hasQuery = !!q;
    this.matchCount = count;
    this.requestDraw();
    return count;
  }

  matches() {
    return this.nodes.filter((n) => n.match);
  }

  positions() {
    return this.nodes.map((n) => [n.id, Math.round(n.x * 10) / 10, Math.round(n.y * 10) / 10]);
  }

  reheat(alpha = 0.8) {
    this.alpha = Math.max(this.alpha, alpha);
    this.schedule();
  }

  schedule() {
    if (this.frameRequested || this.destroyed) return;
    this.frameRequested = true;
    requestAnimationFrame(this.frame);
  }

  requestDraw() {
    this.dirty = true;
    this.schedule();
  }

  frame() {
    this.frameRequested = false;
    if (this.destroyed) return;
    let again = false;
    if (this.alpha > ALPHA_MIN) {
      const start = performance.now();
      const { ticksPerFrame, frameBudgetMs } = perfProfile().graph;
      const max = this.pointer?.node ? Math.min(DRAG_TICKS_PER_FRAME, ticksPerFrame) : ticksPerFrame;
      let ticks = 0;
      do this.tick();
      while (++ticks < max && this.alpha > ALPHA_MIN && performance.now() - start < frameBudgetMs);
      this.dirty = true;
      if (this.alpha > ALPHA_MIN) again = true;
      else this.alpha = 0;
      // Enquadra acompanhando o layout até o usuário mexer no zoom ou na posição.
      if (this.fitPending) this.fit(true);
      if (!again) this.handlers.onSettle?.();
    }
    if (this.camera) again = this.stepCamera() || again;
    if (this.pendingMove && !this.pointer) this.updateHover();
    if (this.dirty) {
      this.dirty = false;
      this.draw();
    }
    if (again) this.schedule();
  }

  // ---------- física ----------

  tick() {
    const nodes = this.nodes;
    const count = nodes.length;
    if (!count) return;
    const alpha = this.alpha;
    const root = this.buildTree();
    const stack = this.stack;
    for (let i = 0; i < count; i++) {
      const a = nodes[i];
      let sp = 0;
      stack[sp++] = root;
      while (sp > 0) {
        const cell = stack[--sp];
        if (cell.leaf) {
          const extra = cell.extra;
          const total = extra ? extra.length + 1 : 1;
          for (let j = 0; j < total; j++) {
            const b = j === 0 ? cell.body : extra[j - 1];
            if (b === a) continue;
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1e-6) {
              dx = (Math.random() - 0.5) * 0.1;
              dy = (Math.random() - 0.5) * 0.1;
              d2 = dx * dx + dy * dy;
            }
            // Cada par colide uma vez só: quem resolve é o de índice menor.
            if (b.index > a.index) {
              const min = a.r + b.r + COLLIDE_PAD;
              if (d2 < min * min) {
                const d = Math.sqrt(d2);
                const push = ((min - d) / d) * 0.5;
                const sum = a.weight + b.weight;
                a.x -= dx * push * (b.weight / sum);
                a.y -= dy * push * (b.weight / sum);
                b.x += dx * push * (a.weight / sum);
                b.y += dy * push * (a.weight / sum);
              }
            }
            if (d2 < MAX_FORCE_DIST2) {
              const f = (alpha * REPULSION * b.weight) / d2;
              a.vx -= dx * f;
              a.vy -= dy * f;
            }
          }
          continue;
        }
        const dx = cell.cx - a.x;
        const dy = cell.cy - a.y;
        const d2 = dx * dx + dy * dy;
        const s = cell.size;
        // Célula ao alcance de uma colisão (ou que contém o nó) é sempre aberta.
        const reach = a.r + cell.rmax + COLLIDE_PAD;
        const near = a.x > cell.x0 - reach && a.x < cell.x0 + s + reach && a.y > cell.y0 - reach && a.y < cell.y0 + s + reach;
        if (!near && s * s < THETA2 * d2) {
          if (d2 < MAX_FORCE_DIST2) {
            const f = (alpha * REPULSION * cell.mass) / d2;
            a.vx -= dx * f;
            a.vy -= dy * f;
          }
          continue;
        }
        const kids = cell.kids;
        for (let q = 0; q < 4; q++) if (kids[q]) stack[sp++] = kids[q];
      }
    }
    for (const l of this.links) {
      const s = l.source;
      const t = l.target;
      let dx = t.x + t.vx - s.x - s.vx;
      let dy = t.y + t.vy - s.y - s.vy;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      const f = ((d - l.distance) / d) * alpha * l.strength;
      dx *= f;
      dy *= f;
      t.vx -= dx * l.bias;
      t.vy -= dy * l.bias;
      s.vx += dx * (1 - l.bias);
      s.vy += dy * (1 - l.bias);
    }
    for (const node of nodes) {
      node.vx -= node.x * GRAVITY * alpha;
      node.vy -= node.y * GRAVITY * alpha;
      if (node.fixed) {
        node.x = node.fx;
        node.y = node.fy;
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx *= VELOCITY_KEEP;
      node.vy *= VELOCITY_KEEP;
      node.x += node.vx;
      node.y += node.vy;
    }
    // O resfriamento da simulação vem do perfil: no "PC fraco" ela assenta em menos passos (leiaute um pouco menos fino).
    this.alpha *= 1 - perfProfile().graph.alphaDecay;
  }

  /** Quadtree dos nós; as células vêm de um pool reaproveitado a cada tique, sem lixo para o GC. */
  buildTree() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of this.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    this.poolSize = 0;
    const root = this.cell(minX, minY, Math.max(maxX - minX, maxY - minY) + 1);
    for (const n of this.nodes) this.insert(root, n);
    this.accumulate(root);
    return root;
  }

  cell(x0, y0, size) {
    let c = this.pool[this.poolSize];
    if (!c) {
      c = { x0: 0, y0: 0, size: 0, mass: 0, cx: 0, cy: 0, rmax: 0, body: null, extra: null, leaf: true, kids: [null, null, null, null] };
      this.pool.push(c);
    }
    this.poolSize++;
    c.x0 = x0;
    c.y0 = y0;
    c.size = size;
    c.body = null;
    c.leaf = true;
    if (c.extra) c.extra.length = 0;
    c.kids[0] = c.kids[1] = c.kids[2] = c.kids[3] = null;
    return c;
  }

  quadrant(cell, node) {
    const half = cell.size / 2;
    const right = node.x >= cell.x0 + half ? 1 : 0;
    const bottom = node.y >= cell.y0 + half ? 1 : 0;
    const index = bottom * 2 + right;
    return cell.kids[index] || (cell.kids[index] = this.cell(cell.x0 + right * half, cell.y0 + bottom * half, half));
  }

  insert(root, node) {
    let cell = root;
    for (let depth = 0; ; depth++) {
      if (cell.leaf) {
        if (!cell.body) {
          cell.body = node;
          return;
        }
        // Nós no mesmo ponto: ficam juntos na folha mais funda.
        if (depth >= MAX_DEPTH) {
          (cell.extra || (cell.extra = [])).push(node);
          return;
        }
        const old = cell.body;
        cell.body = null;
        cell.leaf = false;
        this.quadrant(cell, old).body = old;
      }
      cell = this.quadrant(cell, node);
    }
  }

  accumulate(cell) {
    let mass = 0;
    let sx = 0;
    let sy = 0;
    let rmax = 0;
    if (cell.leaf) {
      const extra = cell.extra;
      const total = extra ? extra.length + 1 : 1;
      for (let j = 0; j < total; j++) {
        const b = j === 0 ? cell.body : extra[j - 1];
        mass += b.weight;
        sx += b.x * b.weight;
        sy += b.y * b.weight;
        if (b.r > rmax) rmax = b.r;
      }
    } else {
      for (const kid of cell.kids) {
        if (!kid) continue;
        this.accumulate(kid);
        mass += kid.mass;
        sx += kid.cx * kid.mass;
        sy += kid.cy * kid.mass;
        if (kid.rmax > rmax) rmax = kid.rmax;
      }
    }
    cell.mass = mass;
    cell.cx = sx / mass;
    cell.cy = sy / mass;
    cell.rmax = rmax;
  }

  // ---------- câmera ----------

  toWorld(sx, sy) {
    return { x: (sx - this.width / 2 - this.view.x) / this.view.k, y: (sy - this.height / 2 - this.view.y) / this.view.k };
  }

  fit(animate = false) {
    if (!this.nodes.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of this.nodes) {
      minX = Math.min(minX, n.x - n.r);
      minY = Math.min(minY, n.y - n.r);
      maxX = Math.max(maxX, n.x + n.r);
      maxY = Math.max(maxY, n.y + n.r);
    }
    const pad = this.fitPadding;
    const k = clamp(Math.min((this.width - pad * 2) / (maxX - minX || 1), (this.height - pad * 2) / (maxY - minY || 1)), 0.15, 2.2);
    const target = { k, x: -((minX + maxX) / 2) * k, y: -((minY + maxY) / 2) * k };
    if (animate) this.animateTo(target);
    else {
      this.camera = null;
      Object.assign(this.view, target);
      this.requestDraw();
    }
  }

  /** Enquadrar tudo e voltar a acompanhar o layout enquanto ele se acomoda. */
  fitAll() {
    this.fitPending = true;
    this.fit(true);
  }

  zoomBy(factor) {
    this.fitPending = false;
    const base = this.camera || this.view;
    const k = clamp(base.k * factor, ZOOM_MIN, ZOOM_MAX);
    const ratio = k / base.k;
    this.animateTo({ k, x: base.x * ratio, y: base.y * ratio });
  }

  focusNode(id) {
    const node = this.byId.get(id);
    if (!node) return;
    this.fitPending = false;
    this.select(node);
    const k = Math.max(this.view.k, 1.4);
    this.animateTo({ k, x: -node.x * k, y: -node.y * k });
  }

  animateTo(target) {
    if (this.reducedMotion) {
      this.camera = null;
      Object.assign(this.view, target);
      this.requestDraw();
      return;
    }
    this.camera = target;
    this.schedule();
  }

  stepCamera() {
    const c = this.camera;
    const v = this.view;
    v.k += (c.k - v.k) * 0.2;
    v.x += (c.x - v.x) * 0.2;
    v.y += (c.y - v.y) * 0.2;
    this.dirty = true;
    if (Math.abs(c.k - v.k) < c.k * 1e-3 && Math.abs(c.x - v.x) < 0.5 && Math.abs(c.y - v.y) < 0.5) {
      Object.assign(v, c);
      this.camera = null;
      return false;
    }
    return true;
  }

  // ---------- interação ----------

  select(node) {
    this.selected = node || null;
    this.handlers.onSelect?.(this.selected);
    this.requestDraw();
  }

  /** Reorganizar: sacode as posições e roda a simulação de novo. */
  shake() {
    for (const n of this.nodes) {
      n.x += (Math.random() - 0.5) * 200;
      n.y += (Math.random() - 0.5) * 200;
      n.vx = 0;
      n.vy = 0;
    }
    this.fitPending = true;
    this.reheat(1);
  }

  hit(sx, sy) {
    const p = this.toWorld(sx, sy);
    const slack = 4 / this.view.k;
    // De cima para baixo: projetos, estudos, subcategorias e áreas.
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const r = n.r + slack;
      if (dx * dx + dy * dy <= r * r) return n;
    }
    return null;
  }

  nearOf(node) {
    if (this.nearNode !== node) {
      this.nearNode = node;
      this.nearSet = new Set([node, ...node.adj]);
    }
    return this.nearSet;
  }

  /** O hover é calculado uma vez por quadro, com a última posição do ponteiro. */
  updateHover() {
    const { x, y } = this.pendingMove;
    this.pendingMove = null;
    const node = this.hit(x, y);
    if (node !== this.hover) {
      this.hover = node;
      this.canvas.style.cursor = node ? 'pointer' : '';
      this.dirty = true;
    }
    this.handlers.onHover?.(node, x, y);
  }

  bindEvents() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const node = this.hit(e.offsetX, e.offsetY);
      this.pointer = { id: e.pointerId, startX: e.offsetX, startY: e.offsetY, lastX: e.offsetX, lastY: e.offsetY, node, moved: false };
      canvas.setPointerCapture(e.pointerId);
      if (node) {
        node.fixed = true;
        node.fx = node.x;
        node.fy = node.y;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (!p) {
        this.pendingMove = { x: e.offsetX, y: e.offsetY };
        this.schedule();
        return;
      }
      if (!p.moved && Math.abs(e.offsetX - p.startX) + Math.abs(e.offsetY - p.startY) > 4) {
        p.moved = true;
        this.fitPending = false;
        this.camera = null;
        canvas.style.cursor = 'grabbing';
        this.handlers.onHover?.(null);
      }
      if (p.moved) {
        if (p.node) {
          const w = this.toWorld(e.offsetX, e.offsetY);
          p.node.fx = w.x;
          p.node.fy = w.y;
          this.reheat(0.25);
        } else {
          this.view.x += e.offsetX - p.lastX;
          this.view.y += e.offsetY - p.lastY;
          this.requestDraw();
        }
      }
      p.lastX = e.offsetX;
      p.lastY = e.offsetY;
    });
    const release = (e) => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      this.pointer = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      canvas.style.cursor = this.hover ? 'pointer' : '';
      if (p.node) p.node.fixed = false;
      if (!p.moved && e.type === 'pointerup') this.select(p.node);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
      this.pendingMove = null;
      if (this.hover && !this.pointer) {
        this.hover = null;
        canvas.style.cursor = '';
        this.requestDraw();
      }
      this.handlers.onHover?.(null);
    });
    canvas.addEventListener('dblclick', (e) => {
      const node = this.hit(e.offsetX, e.offsetY);
      if (node) this.handlers.onOpen?.(node);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.fitPending = false;
        this.camera = null;
        const before = this.toWorld(e.offsetX, e.offsetY);
        const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        const k = clamp(this.view.k * Math.exp(-delta * 0.0015), ZOOM_MIN, ZOOM_MAX);
        this.view.k = k;
        this.view.x = e.offsetX - this.width / 2 - before.x * k;
        this.view.y = e.offsetY - this.height / 2 - before.y * k;
        this.requestDraw();
      },
      { passive: false },
    );
  }

  // ---------- desenho ----------

  draw() {
    if (this.destroyed) return;
    if (!this.colors) this.readColors();
    const { ctx, dpr, width, height, colors } = this;
    const { k } = this.view;
    const ox = width / 2 + this.view.x;
    const oy = height / 2 + this.view.y;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!this.nodes.length) return;
    const margin = this.maxRadius + 10 / k;
    const bounds = [-ox / k - margin, -oy / k - margin, (width - ox) / k + margin, (height - oy) / k + margin];
    const focus = this.selected || this.hover;
    const near = focus ? this.nearOf(focus) : null;
    let dimmed = false;
    for (const n of this.nodes) {
      n.dim = (near !== null && !near.has(n)) || (this.hasQuery && !n.match);
      n.vis = n.x >= bounds[0] && n.x <= bounds[2] && n.y >= bounds[1] && n.y <= bounds[3];
      if (n.dim) dimmed = true;
    }
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    // O que está apagado vai por baixo: a vizinhança do foco e os resultados da busca ficam por cima.
    if (dimmed) {
      this.drawLinks(true, k, bounds);
      this.drawNodes(true, k);
    }
    this.drawLinks(false, k, bounds);
    this.drawNodes(false, k);
    const ring = (n, width, gap, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = width / k;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + gap / k, 0, TAU);
      ctx.stroke();
    };
    if (this.hover && this.hover !== this.selected && this.hover.vis) ring(this.hover, 1.5, 4, 0.6);
    if (this.selected?.vis) ring(this.selected, 2, 6, 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawLabels(k, ox, oy, near);
    ctx.globalAlpha = 1;
  }

  drawLinks(dimPass, k, bounds) {
    const { ctx, colors } = this;
    const [x0, y0, x1, y1] = bounds;
    const thin = 1 / Math.sqrt(k);
    for (let kind = 0; kind < LINK_KINDS.length; kind++) {
      let count = 0;
      ctx.beginPath();
      for (const l of this.linksByKind[kind]) {
        const s = l.source;
        const t = l.target;
        if ((s.dim || t.dim) !== dimPass) continue;
        if ((s.x < x0 && t.x < x0) || (s.x > x1 && t.x > x1) || (s.y < y0 && t.y < y0) || (s.y > y1 && t.y > y1)) continue;
        count++;
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
      }
      if (!count) continue;
      const related = LINK_KINDS[kind] === 'related';
      const project = LINK_KINDS[kind] === 'project';
      ctx.globalAlpha = dimPass ? 0.05 : related ? 0.85 : project ? 0.5 : 0.25;
      ctx.strokeStyle = related ? colors.accent : project ? colors.accent2 : colors.line;
      ctx.lineWidth = (related ? 1.8 : 1) * thin;
      ctx.setLineDash(related ? [5 / k, 4 / k] : []);
      ctx.stroke();
      if (this.directedKinds[kind]) this.drawArrows(this.linksByKind[kind], dimPass, bounds, thin);
    }
    ctx.setLineDash([]);
  }

  /** Pontas de seta das ligações com direção, encostadas na borda do nó de destino (fora do anel de importante). */
  drawArrows(links, dimPass, bounds, thin) {
    const { ctx } = this;
    const [x0, y0, x1, y1] = bounds;
    const size = 8 * thin;
    ctx.beginPath();
    for (const l of links) {
      const s = l.source;
      const t = l.target;
      if (!l.directed || (s.dim || t.dim) !== dimPass || t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1) continue;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const length = Math.hypot(dx, dy);
      const gap = t.r + (t.important ? 5 : 2) * thin;
      if (length <= gap + size) continue;
      const ux = dx / length;
      const uy = dy / length;
      const tipX = t.x - ux * gap;
      const tipY = t.y - uy * gap;
      const baseX = tipX - ux * size;
      const baseY = tipY - uy * size;
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(baseX - uy * size * 0.45, baseY + ux * size * 0.45);
      ctx.lineTo(baseX + uy * size * 0.45, baseY - ux * size * 0.45);
      ctx.closePath();
    }
    ctx.globalAlpha = dimPass ? 0.08 : 0.9;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  }

  drawNodes(dimPass, k) {
    const { ctx, colors } = this;
    const thin = 1 / Math.sqrt(k);
    for (const group of this.groups) {
      const alpha = dimPass ? 0.15 : group.faded ? 0.4 : 1;
      // Contorno colorido com miolo da cor do fundo: subcategorias e estudos "a estudar".
      const hollow = group.kind === 'subcategory' || (group.kind === 'item' && group.status === 'todo');
      const outlined = hollow || (group.kind === 'item' && 5.5 * k >= 3);
      let styled = false;
      for (const n of group.nodes) {
        if (n.dim !== dimPass || !n.vis) continue;
        if (!styled) {
          styled = true;
          ctx.globalAlpha = group.kind === 'item' && group.status === 'doing' ? alpha * 0.65 : alpha;
          ctx.fillStyle = group.kind === 'project' ? colors.accent2 : hollow ? colors.bg : group.color;
          ctx.strokeStyle = group.color;
          ctx.lineWidth = (group.kind === 'subcategory' ? 2 : 1.5) * thin;
        }
        const { x, y, r } = n;
        if (group.kind === 'project') {
          ctx.beginPath();
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
          ctx.fill();
        } else if (r * k < 1.5) {
          // Menos de 3 px na tela: um quadrado é indistinguível do círculo e sai mais barato.
          if (hollow) ctx.strokeRect(x - r, y - r, r * 2, r * 2);
          else ctx.fillRect(x - r, y - r, r * 2, r * 2);
        } else {
          // Um círculo por caminho: a GPU desenha ovais isoladas por uma via rápida, enquanto um caminho único
          // com centenas de círculos precisa ser triangulado na CPU (medido: o dobro do tempo por quadro).
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
          if (outlined) ctx.stroke();
        }
      }
    }
    let styled = false;
    for (const n of this.important) {
      if (n.dim !== dimPass || !n.vis) continue;
      if (!styled) {
        styled = true;
        ctx.globalAlpha = dimPass ? 0.15 : 1;
        ctx.strokeStyle = colors.star;
        ctx.lineWidth = 2 * thin;
      }
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + 3 * thin, 0, TAU);
      ctx.stroke();
    }
  }

  /**
   * Rótulos em coordenadas de tela (texto nítido em qualquer zoom), por prioridade e sem sobreposição.
   * Cada um tem uma caixa de fundo, bem mais barata que contornar o texto (strokeText).
   */
  drawLabels(k, ox, oy, near) {
    const { ctx, colors, width, height } = this;
    const scale = k / clamp(k, 0.6, 1.6);
    const frame = ++this.labelFrame;
    const itemLabels = this.alpha <= ITEM_LABEL_ALPHA;
    const grid = new Map();
    const layers = { category: [], project: [], subcategory: [], item: [] };
    const forced = [];
    let placed = 0;
    const MAX_LABELS = perfProfile().graph.labels;
    const place = (n, force) => {
      if (n.labelFrame === frame || !n.labelText) return;
      if (!force && (placed >= MAX_LABELS || (n.kind === 'item' && !itemLabels))) return;
      n.labelFrame = frame;
      const style = LABEL_STYLE[n.kind] || LABEL_STYLE.item;
      // Tamanho em pixels inteiros: com o zoom animando, um tamanho novo a cada quadro obrigaria a rasterizar
      // de novo os glifos (os emojis das áreas custam caro) e o cache de glifos nunca acertaria.
      // Com o grafo afastado, o texto não encolhe abaixo do legível: a sobreposição já limita quantos aparecem.
      const px = Math.max(style.min, Math.round(style.size * scale));
      if (!n.labelW) {
        ctx.font = fontOf(style, style.size, this.labelFont);
        n.labelW = ctx.measureText(n.labelText).width;
      }
      const half = (n.labelW * px) / style.size / 2 + 3;
      const sx = n.x * k + ox;
      const sy = (n.y + n.r) * k + oy + 3;
      const left = sx - half;
      const right = sx + half;
      const top = sy - 1;
      const bottom = sy + px + 3;
      if (right < 0 || left > width || bottom < 0 || top > height) return;
      const c0 = Math.floor(left / LABEL_CELL);
      const c1 = Math.floor(right / LABEL_CELL);
      const r0 = Math.floor(top / LABEL_CELL);
      const r1 = Math.floor(bottom / LABEL_CELL);
      if (!force) {
        for (let c = c0; c <= c1; c++) {
          for (let r = r0; r <= r1; r++) {
            const cell = grid.get(c * 1024 + r);
            if (cell) for (const b of cell) if (b[0] < right && b[2] > left && b[1] < bottom && b[3] > top) return;
          }
        }
        placed++;
      }
      const box = [left, top, right, bottom];
      for (let c = c0; c <= c1; c++) {
        for (let r = r0; r <= r1; r++) {
          const key = c * 1024 + r;
          const cell = grid.get(key);
          if (cell) cell.push(box);
          else grid.set(key, [box]);
        }
      }
      (force ? forced : layers[n.kind] || layers.item).push(n, sx, sy, px, half);
    };
    if (this.selected) place(this.selected, true);
    if (this.hover) place(this.hover, true);
    if (this.hasQuery) for (const n of this.nodes) if (n.match && n.vis && !n.dim) place(n, false);
    if (near) for (const n of near) if (n.vis && !n.dim) place(n, false);
    for (const kind of LABEL_PRIORITY) {
      if (k <= (this.labelMinZoom[kind] ?? LABEL_STYLE[kind].minZoom) || placed >= MAX_LABELS) continue;
      for (const n of this.byKind[kind]) {
        if (n.vis && !n.dim) place(n, false);
        if (placed >= MAX_LABELS) break;
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const kind of LABEL_LAYERS) this.paintLabels(layers[kind], 0.9, kind === 'item' ? colors.dim : colors.text);
    this.paintLabels(forced, 1, colors.text);
  }

  paintLabels(list, alpha, color) {
    if (!list.length) return;
    const { ctx, colors } = this;
    ctx.globalAlpha = 0.72 * alpha;
    ctx.fillStyle = colors.bg;
    for (let i = 0; i < list.length; i += 5) {
      const px = list[i + 3];
      const half = list[i + 4];
      ctx.beginPath();
      ctx.roundRect(list[i + 1] - half, list[i + 2] - 1, half * 2, px + 4, 4);
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    let font = '';
    for (let i = 0; i < list.length; i += 5) {
      const n = list[i];
      const next = fontOf(LABEL_STYLE[n.kind] || LABEL_STYLE.item, list[i + 3], this.labelFont);
      if (next !== font) ctx.font = font = next;
      ctx.fillText(n.labelText, list[i + 1], list[i + 2] + 1);
    }
  }

  destroy() {
    this.destroyed = true;
    this.resizeObserver.disconnect();
  }
}
