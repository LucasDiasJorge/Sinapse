import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { ForceGraph } from '../graph-engine.js';
import { categoryChip, statusBadge, quickActions, bindItemActions } from '../components.js';
import { STATUSES, typeById } from '../../lib/taxonomy.js';
import { wikiTargets } from '../../lib/markdown.js';
import { normalizeText, debounce, formatMinutes } from '../../lib/util.js';

// Preferências da sessão: sobrevivem à troca de tela.
const options = { subs: true, items: true, projects: true, discarded: false, cat: '', status: '', legend: true };
const SHOW = [
  ['items', 'Estudos'],
  ['subs', 'Subcategorias'],
  ['projects', 'Projetos'],
  ['discarded', 'Descartáveis'],
];
const POSITIONS_KEY = 'estudoteca.graph.positions';
const MAX_SAVED_POSITIONS = 20000;
let positions = null;

// O layout fica salvo neste navegador: reabrir o grafo mostra o mesmo mapa, sem recalcular tudo do zero.
function savedPositions() {
  if (positions) return positions;
  positions = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(POSITIONS_KEY) || '[]');
    if (Array.isArray(raw)) for (const [id, x, y] of raw) if (typeof id === 'string' && Number.isFinite(x) && Number.isFinite(y)) positions.set(id, [x, y]);
  } catch {
    // posições ilegíveis: o layout recomeça
  }
  return positions;
}

function savePositions(graph) {
  const map = savedPositions();
  for (const [id, x, y] of graph.positions()) map.set(id, [x, y]);
  for (const id of map.keys()) {
    if ((id.startsWith('i:') && !store.getItem(id.slice(2))) || (id.startsWith('p:') && !store.getProject(id.slice(2)))) map.delete(id);
  }
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify([...map].slice(-MAX_SAVED_POSITIONS).map(([id, [x, y]]) => [id, x, y])));
  } catch {
    // sem espaço: as posições ficam só nesta sessão
  }
}

// Itens são imutáveis (cada edição cria um objeto novo), então o cache por objeto nunca fica velho.
const itemCache = new WeakMap();
function itemFacts(it) {
  let facts = itemCache.get(it);
  if (!facts) {
    facts = {
      refs: [...wikiTargets(it.notes), ...wikiTargets(it.summary)],
      search: normalizeText(`${it.title} ${it.subcategories.join(' ')} ${it.source.author}`),
      subKeys: it.subcategories.map((s) => normalizeText(s)),
    };
    itemCache.set(it, facts);
  }
  return facts;
}

function buildGraph() {
  const categories = store.state.meta.categories;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const fallback = store.category('');
  // Área sumida (excluída nas configurações) aparece como a área padrão, como no resto da tela.
  const catOf = (it) => catById.get(it.category) || fallback;
  const all = store.allItems();
  const items = all.filter(
    (it) => (options.discarded || it.status !== 'discarded') && (!options.cat || catOf(it).id === options.cat) && (!options.status || it.status === options.status),
  );
  const visibleIds = new Set(items.map((it) => it.id));
  const nodes = [];
  const links = [];
  const linkKeys = new Set();
  const link = (source, target, kind, distance, strength) => {
    if (source === target) return;
    const key = source < target ? `${source}|${target}` : `${target}|${source}`;
    if (linkKeys.has(key)) return;
    linkKeys.add(key);
    links.push(strength == null ? { source, target, kind, distance } : { source, target, kind, distance, strength });
  };

  const catCount = new Map();
  for (const it of items) {
    const id = catOf(it).id;
    catCount.set(id, (catCount.get(id) || 0) + 1);
  }
  const usedCats = categories.filter((c) => catCount.has(c.id));
  usedCats.forEach((c, i) => {
    const count = catCount.get(c.id);
    const angle = (i / Math.max(1, usedCats.length)) * Math.PI * 2;
    const radius = usedCats.length > 1 ? 260 : 0;
    nodes.push({
      id: `c:${c.id}`,
      kind: 'category',
      label: `${c.icon} ${c.name}`,
      color: c.color,
      r: 14 + Math.sqrt(count) * 3,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      data: { categoryId: c.id, count },
      search: normalizeText(c.name),
    });
  });

  const subStats = new Map();
  if (options.subs) {
    const subParent = new Map();
    for (const c of categories) for (const s of c.subcategories) subParent.set(normalizeText(s.name), c.id);
    for (const it of items) {
      const cat = catOf(it).id;
      const keys = itemFacts(it).subKeys;
      it.subcategories.forEach((name, i) => {
        let stat = subStats.get(keys[i]);
        if (!stat) subStats.set(keys[i], (stat = { name, count: 0, cats: new Map() }));
        stat.count++;
        stat.cats.set(cat, (stat.cats.get(cat) || 0) + 1);
      });
    }
    for (const [key, stat] of subStats) {
      const parentId = subParent.get(key) || [...stat.cats.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const parent = catById.get(parentId) || fallback;
      nodes.push({
        id: `s:${key}`,
        kind: 'subcategory',
        label: stat.name,
        color: parent.color,
        r: 6 + Math.sqrt(stat.count) * 2,
        seed: `c:${parent.id}`,
        data: { name: stat.name, count: stat.count, categoryId: parent.id },
        search: key,
      });
      if (catCount.has(parent.id)) link(`s:${key}`, `c:${parent.id}`, 'taxonomy', 70);
    }
  }

  if (options.items) {
    // [[Título]] nas notas: um índice por título em vez de varrer a biblioteca a cada ligação.
    let titles = null;
    const resolveRef = (target) => {
      if (store.getItem(target)) return target;
      if (!titles) {
        titles = new Map();
        for (const it of all) {
          const key = it.title.trim().toLowerCase();
          if (!titles.has(key)) titles.set(key, it.id);
        }
      }
      return titles.get(target.trim().toLowerCase()) || null;
    };
    for (const it of items) {
      const cat = catOf(it);
      const facts = itemFacts(it);
      const subs = options.subs ? facts.subKeys.map((key) => `s:${key}`) : [];
      nodes.push({
        id: `i:${it.id}`,
        kind: 'item',
        label: it.type === 'topic' ? `💡 ${it.title}` : it.title,
        color: cat.color,
        r: it.important ? 7 : 5.5,
        status: it.status,
        important: it.important,
        faded: it.status === 'discarded',
        seed: subs[0] || `c:${cat.id}`,
        data: { itemId: it.id },
        search: facts.search,
      });
      if (subs.length) for (const s of subs) link(`i:${it.id}`, s, 'taxonomy', 38);
      else link(`i:${it.id}`, `c:${cat.id}`, 'taxonomy', 60);
      const related = new Set(it.links);
      for (const target of facts.refs) {
        const ref = resolveRef(target);
        if (ref) related.add(ref);
      }
      for (const other of related) if (other !== it.id && visibleIds.has(other)) link(`i:${it.id}`, `i:${other}`, 'related', 80, 0.6);
    }
  }

  let projectCount = 0;
  if (options.projects) {
    for (const p of store.allProjects()) {
      const linked = p.itemIds.filter((id) => visibleIds.has(id));
      if (!linked.length && (options.cat || options.status)) continue;
      projectCount++;
      nodes.push({
        id: `p:${p.id}`,
        kind: 'project',
        label: `🚀 ${p.name}`,
        color: '#22d3ee',
        r: 10 + Math.sqrt(linked.length) * 2,
        seed: linked.length ? `c:${catOf(store.getItem(linked[0])).id}` : null,
        data: { projectId: p.id },
        search: normalizeText(p.name),
      });
      if (options.items) for (const id of linked) link(`p:${p.id}`, `i:${id}`, 'project', 90);
      else for (const cat of new Set(linked.map((id) => catOf(store.getItem(id)).id))) link(`p:${p.id}`, `c:${cat}`, 'project', 120);
    }
  }
  return {
    nodes,
    links,
    libraryCount: all.length,
    stats: { areas: usedCats.length, subs: subStats.size, items: options.items ? items.length : 0, projects: projectCount },
  };
}

const numberFormat = new Intl.NumberFormat('pt-BR');
const fmt = (n) => numberFormat.format(n);
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

function statsText(s) {
  return [
    s.areas && plural(s.areas, 'área', 'áreas'),
    s.subs && plural(s.subs, 'subcategoria', 'subcategorias'),
    s.items && plural(s.items, 'estudo', 'estudos'),
    s.projects && plural(s.projects, 'projeto', 'projetos'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function infoFor(node) {
  if (!node) return '';
  const d = node.data;
  if (node.kind === 'item') {
    const it = store.getItem(d.itemId);
    if (!it) return '';
    const type = typeById(it.type);
    return html`
      <div data-item-id="${it.id}">
        <div class="row row-wrap">${categoryChip(it.category)} ${statusBadge(it.status)}</div>
        <h3><a href="#/item/${it.id}">${it.title}</a></h3>
        <p class="small muted">${type.icon} ${type.label}${it.estimatedMinutes ? ` · ${formatMinutes(it.estimatedMinutes)}` : ''} · ${it.source.author || it.source.siteName || it.source.domain}</p>
        ${it.subcategories.length ? html`<div class="chips">${it.subcategories.map((s) => html`<span class="chip">${s}</span>`)}</div>` : ''}
        <div class="row">${quickActions(it)}<span class="spacer"></span><a class="btn btn-sm btn-primary" href="#/item/${it.id}">Abrir</a></div>
      </div>`;
  }
  if (node.kind === 'category') {
    const items = store.allItems().filter((it) => store.category(it.category).id === d.categoryId && it.status !== 'discarded');
    const counts = Object.fromEntries(STATUSES.map((s) => [s.id, items.filter((it) => it.status === s.id).length]));
    const cat = store.category(d.categoryId);
    return html`
      <h3>${cat.icon} ${cat.name}</h3>
      <p class="small muted">${items.length} estudo(s): ${counts.todo} a estudar · ${counts.doing} estudando · ${counts.done} estudados</p>
      <a class="btn btn-sm btn-primary" href="#/biblioteca?cat=${cat.id}">Ver na biblioteca</a>`;
  }
  if (node.kind === 'subcategory') {
    const wanted = normalizeText(d.name);
    const items = store.allItems().filter((it) => it.status !== 'discarded' && itemFacts(it).subKeys.includes(wanted));
    return html`
      <h3>${d.name}</h3>
      <p class="small muted">${categoryChip(d.categoryId)} · ${items.length} estudo(s)</p>
      <ul class="plain-list">${items.slice(0, 10).map((it) => html`<li><a href="#/item/${it.id}">${typeById(it.type).icon} ${it.title}</a></li>`)}</ul>
      <a class="btn btn-sm" href="#/biblioteca?sub=${encodeURIComponent(d.name)}">Ver todos</a>`;
  }
  if (node.kind === 'project') {
    const p = store.getProject(d.projectId);
    return p
      ? html`<h3>🚀 ${p.name}</h3><p class="small muted">${p.itemIds.length} estudo(s) vinculado(s)</p><a class="btn btn-sm btn-primary" href="#/projeto/${p.id}">Abrir projeto</a>`
      : '';
  }
  return '';
}

export function render(view) {
  const categories = store.state.meta.categories;
  view.innerHTML = String(html`
    <div class="graph-page">
      <div class="graph-toolbar">
        <h1>🕸️ Grafo</h1>
        <div class="graph-search">
          <input type="search" id="g-q" data-slash-search placeholder="Buscar no grafo…" autocomplete="off" title="Destaca no grafo. Enter vai para o próximo resultado" />
          <span class="small muted" id="g-found" aria-live="polite"></span>
        </div>
        <select data-opt="cat" title="Área"><option value="">Todas as áreas</option>${categories.map((c) => html`<option value="${c.id}" ${options.cat === c.id ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
        <select data-opt="status" title="Status"><option value="">Todos os status</option>${STATUSES.map((s) => html`<option value="${s.id}" ${options.status === s.id ? 'selected' : ''}>${s.icon} ${s.label}</option>`)}</select>
        <details class="menu">
          <summary class="btn btn-sm" title="O que aparece no grafo">👁 Exibir</summary>
          <div class="menu-list">
            ${SHOW.map(([key, label]) => html`<label class="check menu-check"><input type="checkbox" data-opt="${key}" ${options[key] ? 'checked' : ''} /> ${label}</label>`)}
          </div>
        </details>
        <span class="spacer"></span>
        <span class="small muted" id="g-stats"></span>
      </div>
      <div class="graph-wrap" id="g-wrap">
        <canvas id="g-canvas"></canvas>
        <div class="graph-tip" id="g-tip" hidden></div>
        <aside class="graph-info" id="g-info" hidden></aside>
        <div class="graph-controls" role="toolbar" aria-label="Zoom e layout">
          <button class="icon-btn" type="button" data-g="zoom-in" title="Aproximar (+)">＋</button>
          <button class="icon-btn" type="button" data-g="zoom-out" title="Afastar (−)">−</button>
          <button class="icon-btn" type="button" data-g="fit" title="Enquadrar tudo (0)">⤢</button>
          <button class="icon-btn" type="button" data-g="shake" title="Reorganizar o layout">↻</button>
        </div>
        <details class="graph-legend small" id="g-legend" ${options.legend ? 'open' : ''}>
          <summary>Legenda</summary>
          <div class="graph-legend-items">
            <span><i class="lg lg-cat"></i>área</span><span><i class="lg lg-sub"></i>subcategoria</span>
            <span><i class="lg lg-todo"></i>a estudar</span><span><i class="lg lg-doing"></i>estudando</span><span><i class="lg lg-done"></i>estudado</span>
            <span><i class="lg lg-star"></i>importante</span><span><i class="lg lg-project"></i>projeto</span><span><i class="lg lg-related"></i>ligação entre estudos</span>
          </div>
          <p class="graph-hint">Arraste para mover · roda do mouse: zoom · clique: detalhes · duplo clique: abrir</p>
        </details>
        <div class="graph-empty" id="g-empty" hidden></div>
      </div>
    </div>`);

  const wrap = view.querySelector('#g-wrap');
  const tip = view.querySelector('#g-tip');
  const info = view.querySelector('#g-info');
  const empty = view.querySelector('#g-empty');
  const search = view.querySelector('#g-q');
  const found = view.querySelector('#g-found');
  const statsEl = view.querySelector('#g-stats');
  let tipNode = null;
  let matchIndex = -1;

  const showInfo = (node) => {
    const body = node ? infoFor(node) : '';
    info.hidden = !body;
    info.innerHTML = body ? String(html`<button class="icon-btn graph-info-close" type="button" data-g="close" title="Fechar (Esc)">×</button>${body}`) : '';
  };
  const graph = new ForceGraph(view.querySelector('#g-canvas'), {
    onHover: (node, x, y) => {
      if (!node) {
        tip.hidden = true;
        tipNode = null;
        return;
      }
      if (node !== tipNode) {
        tipNode = node;
        tip.textContent = node.kind === 'subcategory' || node.kind === 'category' ? `${node.label} · ${node.data.count} estudo(s)` : node.label;
      }
      tip.hidden = false;
      // Perto da borda direita, a dica vai para o lado esquerdo do ponteiro.
      const left = x + 14 + tip.offsetWidth > wrap.clientWidth ? x - 14 - tip.offsetWidth : x + 14;
      tip.style.transform = `translate(${Math.max(4, left)}px, ${y + 14}px)`;
    },
    onSelect: showInfo,
    onOpen: (node) => {
      if (node.kind === 'item') location.hash = `#/item/${node.data.itemId}`;
      else if (node.kind === 'project') location.hash = `#/projeto/${node.data.projectId}`;
      else if (node.kind === 'category') location.hash = `#/biblioteca?cat=${node.data.categoryId}`;
      else if (node.kind === 'subcategory') location.hash = `#/biblioteca?sub=${encodeURIComponent(node.data.name)}`;
    },
    onSettle: () => savePositions(graph),
  });

  const updateFound = () => {
    const count = graph.matchCount;
    found.textContent = search.value.trim() ? (count ? `${fmt(count)} no grafo · Enter ↵` : 'nada no grafo') : '';
  };

  const refresh = () => {
    const { nodes, links, libraryCount, stats } = buildGraph();
    const saved = savedPositions();
    for (const n of nodes) {
      const p = saved.get(n.id);
      if (p) [n.x, n.y] = p;
    }
    empty.hidden = !!nodes.length;
    if (!nodes.length) empty.textContent = libraryCount ? 'Nada para mostrar com esses filtros.' : 'Salve alguns estudos para ver as conexões entre áreas, subcategorias e projetos.';
    statsEl.textContent = statsText(stats);
    graph.setData(nodes, links);
    updateFound();
    if (graph.selected) showInfo(graph.selected);
  };
  refresh();

  view.querySelector('.graph-toolbar').addEventListener('change', (e) => {
    const key = e.target.dataset.opt;
    if (!key) return;
    options[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    graph.fitPending = true;
    matchIndex = -1;
    refresh();
  });
  search.addEventListener('input', () => {
    matchIndex = -1;
    graph.setQuery(normalizeText(search.value));
    updateFound();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const list = graph.matches();
    if (!list.length) return;
    matchIndex = (matchIndex + 1) % list.length;
    graph.focusNode(list[matchIndex].id);
    found.textContent = `${matchIndex + 1} de ${fmt(list.length)} · Enter ↵`;
  });
  const legend = view.querySelector('#g-legend');
  legend.addEventListener('toggle', () => (options.legend = legend.open));
  wrap.addEventListener('click', (e) => {
    const action = e.target.closest('[data-g]')?.dataset.g;
    if (action === 'zoom-in') graph.zoomBy(1.5);
    else if (action === 'zoom-out') graph.zoomBy(1 / 1.5);
    else if (action === 'fit') graph.fitAll();
    else if (action === 'shake') graph.shake();
    else if (action === 'close') graph.select(null);
  });
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dialog').open) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.key === 'Escape' && graph.selected) graph.select(null);
    else if (e.key === '+' || e.key === '=') graph.zoomBy(1.5);
    else if (e.key === '-') graph.zoomBy(1 / 1.5);
    else if (e.key === '0') graph.fitAll();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  const unbind = bindItemActions(info);
  const redraw = debounce(refresh, 300);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length || change.projects.length || change.meta) redraw();
  });
  return () => {
    savePositions(graph);
    graph.destroy();
    unbind();
    unsubscribe();
    redraw.cancel();
    document.removeEventListener('keydown', onKey);
  };
}
