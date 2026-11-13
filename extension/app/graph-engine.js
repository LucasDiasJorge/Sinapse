// Grafo de força dirigida em canvas (repulsão, molas, gravidade e colisão), com zoom, pan, arrastar e seleção.
const KIND_WEIGHT = { category: 4, project: 3, subcategory: 2, item: 1 };

function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export class ForceGraph {
  constructor(canvas, { onSelect, onOpen, onHover } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.handlers = { onSelect, onOpen, onHover };
    this.nodes = [];
    this.links = [];
    this.byId = new Map();
    this.view = { x: 0, y: 0, k: 1 };
    this.alpha = 0;
    this.running = false;
    this.hover = null;
    this.selected = null;
    this.query = '';
    this.matches = null;
    this.pointer = null;
    this.fitPending = true;
    this.frame = 0;
    this.loop = this.loop.bind(this);
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
  }

  readColors() {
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
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(200, rect.width);
    this.height = Math.max(200, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.requestDraw();
  }

  setData(nodes, links) {
    const previous = this.byId;
    this.nodes = nodes.map((n) => {
      const old = previous.get(n.id);
      return {
        ...n,
        x: old?.x ?? n.x ?? null,
        y: old?.y ?? n.y ?? null,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        weight: KIND_WEIGHT[n.kind] || 1,
        degree: 0,
      };
    });
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    for (const n of this.nodes) {
      if (n.x != null) continue;
      const seed = n.seed ? this.byId.get(n.seed) : null;
      const base = seed && seed.x != null ? seed : { x: 0, y: 0 };
      const spread = seed ? 90 : 400;
      n.x = base.x + (Math.random() - 0.5) * spread;
      n.y = base.y + (Math.random() - 0.5) * spread;
    }
    this.links = links
      .map((l) => ({ ...l, source: this.byId.get(l.source), target: this.byId.get(l.target) }))
      .filter((l) => l.source && l.target && l.source !== l.target);
    for (const l of this.links) {
      l.source.degree++;
      l.target.degree++;
    }
    for (const l of this.links) l.strength = (l.strength ?? 1) / Math.min(l.source.degree, l.target.degree);
    if (this.selected && !this.byId.has(this.selected.id)) this.selected = null;
    else if (this.selected) this.selected = this.byId.get(this.selected.id);
    this.setQuery(this.query);
    this.reheat(previous.size ? 0.5 : 1);
  }

  setQuery(query) {
    this.query = query;
    const q = query.trim().toLowerCase();
    this.matches = q ? new Set(this.nodes.filter((n) => n.search?.includes(q)).map((n) => n.id)) : null;
    this.requestDraw();
  }

  reheat(alpha = 0.8) {
    this.alpha = Math.max(this.alpha, alpha);
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.loop);
    }
  }

  requestDraw() {
    if (this.running || this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(() => {
      this.drawQueued = false;
      this.draw();
    });
  }

  loop() {
    if (this.destroyed) return;
    if (this.alpha > 0.004) {
      const steps = this.nodes.length > 800 ? 1 : 2;
      for (let i = 0; i < steps; i++) this.tick();
      // Enquadra acompanhando o layout até o usuário mexer no zoom/posição.
      if (this.fitPending && this.alpha < 0.5 && ++this.frame % 8 === 0) this.fit();
    }
    this.draw();
    if (this.alpha > 0.004 || this.pointer?.node) requestAnimationFrame(this.loop);
    else {
      this.running = false;
      if (this.fitPending) this.fit();
    }
  }

  tick() {
    const nodes = this.nodes;
    const n = nodes.length;
    const alpha = this.alpha;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) {
          dx = (Math.random() - 0.5) * 0.1;
          dy = (Math.random() - 0.5) * 0.1;
          d2 = dx * dx + dy * dy;
        }
        const minDist = a.r + b.r + 4;
        if (d2 < minDist * minDist) {
          const d = Math.sqrt(d2);
          const push = ((minDist - d) / d) * 0.5;
          const total = a.weight + b.weight;
          a.x -= dx * push * (b.weight / total);
          a.y -= dy * push * (b.weight / total);
          b.x += dx * push * (a.weight / total);
          b.y += dy * push * (a.weight / total);
        }
        if (d2 > 900 * 900) continue;
        const f = (alpha * 90) / d2;
        a.vx -= dx * f * b.weight;
        a.vy -= dy * f * b.weight;
        b.vx += dx * f * a.weight;
        b.vy += dy * f * a.weight;
      }
    }
    for (const l of this.links) {
      const s = l.source;
      const t = l.target;
      let dx = t.x + t.vx - s.x - s.vx;
      let dy = t.y + t.vy - s.y - s.vy;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      const k = ((d - l.distance) / d) * alpha * l.strength;
      dx *= k;
      dy *= k;
      const bias = s.degree / (s.degree + t.degree);
      t.vx -= dx * bias;
      t.vy -= dy * bias;
      s.vx += dx * (1 - bias);
      s.vy += dy * (1 - bias);
    }
    for (const node of nodes) {
      node.vx -= node.x * 0.012 * alpha;
      node.vy -= node.y * 0.012 * alpha;
      if (node.fx != null) {
        node.x = node.fx;
        node.y = node.fy;
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx *= 0.6;
      node.vy *= 0.6;
      node.x += node.vx;
      node.y += node.vy;
    }
    this.alpha += (0 - this.alpha) * 0.0228;
  }

  toWorld(sx, sy) {
    return { x: (sx - this.width / 2 - this.view.x) / this.view.k, y: (sy - this.height / 2 - this.view.y) / this.view.k };
  }

  toScreen(x, y) {
    return { x: x * this.view.k + this.width / 2 + this.view.x, y: y * this.view.k + this.height / 2 + this.view.y };
  }

  hit(sx, sy) {
    const p = this.toWorld(sx, sy);
    const slack = 4 / this.view.k;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      if (dx * dx + dy * dy <= (n.r + slack) ** 2) return n;
    }
    return null;
  }

  fit() {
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
    const pad = 60;
    const k = Math.min(2.2, Math.max(0.15, Math.min((this.width - pad * 2) / (maxX - minX || 1), (this.height - pad * 2) / (maxY - minY || 1))));
    this.view.k = k;
    this.view.x = -((minX + maxX) / 2) * k;
    this.view.y = -((minY + maxY) / 2) * k;
    this.requestDraw();
  }

  focusNode(id) {
    const node = this.byId.get(id);
    if (!node) return;
    this.selected = node;
    this.view.k = Math.max(this.view.k, 1.4);
    this.view.x = -node.x * this.view.k;
    this.view.y = -node.y * this.view.k;
    this.handlers.onSelect?.(node);
    this.requestDraw();
  }

  neighbors(node) {
    const set = new Set([node.id]);
    for (const l of this.links) {
      if (l.source === node) set.add(l.target.id);
      if (l.target === node) set.add(l.source.id);
    }
    return set;
  }

  bindEvents() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      const node = this.hit(e.offsetX, e.offsetY);
      this.pointer = { startX: e.offsetX, startY: e.offsetY, lastX: e.offsetX, lastY: e.offsetY, node, moved: false };
      canvas.setPointerCapture(e.pointerId);
      if (node) {
        node.fx = node.x;
        node.fy = node.y;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (p) {
        if (Math.abs(e.offsetX - p.startX) + Math.abs(e.offsetY - p.startY) > 4) p.moved = true;
        if (p.moved) this.fitPending = false;
        if (p.node && p.moved) {
          const w = this.toWorld(e.offsetX, e.offsetY);
          p.node.fx = w.x;
          p.node.fy = w.y;
          this.reheat(0.25);
        } else if (!p.node) {
          this.view.x += e.offsetX - p.lastX;
          this.view.y += e.offsetY - p.lastY;
          this.requestDraw();
        }
        p.lastX = e.offsetX;
        p.lastY = e.offsetY;
        return;
      }
      const node = this.hit(e.offsetX, e.offsetY);
      if (node !== this.hover) {
        this.hover = node;
        canvas.style.cursor = node ? 'pointer' : 'grab';
        this.requestDraw();
      }
      this.handlers.onHover?.(node, e.offsetX, e.offsetY);
    });
    const release = (e) => {
      const p = this.pointer;
      if (!p) return;
      this.pointer = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (p.node) {
        p.node.fx = null;
        p.node.fy = null;
      }
      if (!p.moved) {
        this.selected = p.node;
        this.handlers.onSelect?.(p.node);
        this.requestDraw();
      }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
      if (this.hover) {
        this.hover = null;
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
        const before = this.toWorld(e.offsetX, e.offsetY);
        const k = Math.min(5, Math.max(0.1, this.view.k * Math.exp(-e.deltaY * 0.0015)));
        this.view.k = k;
        this.view.x = e.offsetX - this.width / 2 - before.x * k;
        this.view.y = e.offsetY - this.height / 2 - before.y * k;
        this.requestDraw();
      },
      { passive: false },
    );
  }

  draw() {
    if (this.destroyed) return;
    if (!this.colors) this.readColors();
    const { ctx, colors } = this;
    const dpr = window.devicePixelRatio || 1;
    const k = this.view.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.translate(this.width / 2 + this.view.x, this.height / 2 + this.view.y);
    ctx.scale(k, k);

    const focus = this.selected || this.hover;
    const near = focus ? this.neighbors(focus) : null;
    const isDim = (id) => (near && !near.has(id)) || (this.matches && !this.matches.has(id));

    for (const l of this.links) {
      const dim = isDim(l.source.id) || isDim(l.target.id);
      ctx.globalAlpha = dim ? 0.05 : l.kind === 'related' ? 0.85 : l.kind === 'project' ? 0.5 : 0.25;
      ctx.strokeStyle = l.kind === 'related' ? colors.accent : l.kind === 'project' ? colors.accent2 : colors.line;
      ctx.lineWidth = (l.kind === 'related' ? 1.8 : 1) / Math.sqrt(k);
      ctx.setLineDash(l.kind === 'related' ? [5 / k, 4 / k] : []);
      ctx.beginPath();
      ctx.moveTo(l.source.x, l.source.y);
      ctx.lineTo(l.target.x, l.target.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const n of this.nodes) {
      ctx.globalAlpha = isDim(n.id) ? 0.15 : n.faded ? 0.4 : 1;
      ctx.lineWidth = 1.5 / Math.sqrt(k);
      if (n.kind === 'project') {
        ctx.fillStyle = colors.accent2;
        ctx.beginPath();
        ctx.moveTo(n.x, n.y - n.r);
        ctx.lineTo(n.x + n.r, n.y);
        ctx.lineTo(n.x, n.y + n.r);
        ctx.lineTo(n.x - n.r, n.y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        if (n.kind === 'category') {
          ctx.fillStyle = n.color;
          ctx.fill();
        } else if (n.kind === 'subcategory') {
          ctx.fillStyle = colors.bg;
          ctx.fill();
          ctx.globalAlpha *= 0.9;
          ctx.strokeStyle = n.color;
          ctx.lineWidth = 2 / Math.sqrt(k);
          ctx.stroke();
        } else {
          const style = n.status;
          ctx.fillStyle = style === 'todo' ? colors.bg : n.color;
          if (style === 'doing') ctx.globalAlpha *= 0.65;
          ctx.fill();
          ctx.strokeStyle = n.color;
          ctx.stroke();
        }
      }
      if (n.important) {
        ctx.globalAlpha = isDim(n.id) ? 0.15 : 1;
        ctx.strokeStyle = colors.star;
        ctx.lineWidth = 2 / Math.sqrt(k);
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 3 / Math.sqrt(k), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (n === this.selected) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 2 / k;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 6 / k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const n of this.nodes) {
      const emphasized = n === this.hover || n === this.selected || (this.matches && this.matches.has(n.id)) || (near && near.has(n.id) && n.kind !== 'item');
      const visible =
        emphasized ||
        n.kind === 'category' ||
        n.kind === 'project' ||
        (n.kind === 'subcategory' && k > 0.75) ||
        (n.kind === 'item' && k > 1.7);
      if (!visible || isDim(n.id)) continue;
      const size = (n.kind === 'category' ? 13 : n.kind === 'item' ? 11 : 12) / Math.min(1.6, Math.max(0.6, k));
      ctx.font = `${n.kind === 'category' || n.kind === 'project' ? 600 : 400} ${size}px system-ui, sans-serif`;
      const label = n.label.length > 42 ? `${n.label.slice(0, 41)}…` : n.label;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 3 / k;
      ctx.strokeStyle = colors.bg;
      ctx.strokeText(label, n.x, n.y + n.r + 3 / k);
      ctx.fillStyle = n.kind === 'item' ? colors.dim : colors.text;
      ctx.fillText(label, n.x, n.y + n.r + 3 / k);
    }
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.destroyed = true;
    this.resizeObserver.disconnect();
  }
}
