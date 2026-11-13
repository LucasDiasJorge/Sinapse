import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { ForceGraph } from '../graph-engine.js';
import { categoryChip, statusBadge, quickActions, bindItemActions } from '../components.js';
import { STATUSES, typeById } from '../../lib/taxonomy.js';
import { wikiTargets } from '../../lib/markdown.js';
import { normalizeText, debounce, formatMinutes } from '../../lib/util.js';

const options = { subs: true, items: true, projects: true, discarded: false, cat: '', status: '' };

function buildGraph() {
  const categories = store.state.meta.categories;
  const items = store
    .allItems()
    .filter((it) => (options.discarded || it.status !== 'discarded') && (!options.cat || it.category === options.cat) && (!options.status || it.status === options.status));
  const visibleIds = new Set(items.map((it) => it.id));
  const nodes = [];
  const links = [];
  const catColor = (id) => store.category(id).color;

  const subParent = new Map();
  for (const c of categories) for (const s of c.subcategories) subParent.set(normalizeText(s.name), c.id);
  const subStats = new Map();
  for (const it of items) {
    for (const s of it.subcategories) {
      const key = normalizeText(s);
      const stat = subStats.get(key) || { name: s, count: 0, cats: new Map() };
      stat.count++;
      stat.cats.set(it.category, (stat.cats.get(it.category) || 0) + 1);
      subStats.set(key, stat);
    }
  }
  const parentOf = (key, stat) => subParent.get(key) || [...stat.cats.entries()].sort((a, b) => b[1] - a[1])[0][0];

  const usedCats = categories.filter((c) => items.some((it) => it.category === c.id));
  usedCats.forEach((c, i) => {
    const count = items.filter((it) => it.category === c.id).length;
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

  if (options.subs) {
    for (const [key, stat] of subStats) {
      const parent = parentOf(key, stat);
      nodes.push({
        id: `s:${key}`,
        kind: 'subcategory',
        label: stat.name,
        color: catColor(parent),
        r: 6 + Math.sqrt(stat.count) * 2,
        seed: `c:${parent}`,
        data: { name: stat.name, count: stat.count, categoryId: parent },
        search: key,
      });
      if (nodes.some((n) => n.id === `c:${parent}`)) links.push({ source: `s:${key}`, target: `c:${parent}`, kind: 'taxonomy', distance: 70 });
    }
  }

  if (options.items) {
    for (const it of items) {
      const subs = options.subs ? it.subcategories.map((s) => `s:${normalizeText(s)}`) : [];
      nodes.push({
        id: `i:${it.id}`,
        kind: 'item',
        label: it.type === 'topic' ? `💡 ${it.title}` : it.title,
        color: catColor(it.category),
        r: it.important ? 7 : 5.5,
        status: it.status,
        important: it.important,
        faded: it.status === 'discarded',
        seed: subs[0] || `c:${it.category}`,
        data: { itemId: it.id },
        search: normalizeText(`${it.title} ${it.subcategories.join(' ')} ${it.source.author}`),
      });
      if (subs.length) for (const s of subs) links.push({ source: `i:${it.id}`, target: s, kind: 'taxonomy', distance: 38 });
      else links.push({ source: `i:${it.id}`, target: `c:${it.category}`, kind: 'taxonomy', distance: 60 });

      const related = new Set(it.links);
      for (const target of [...wikiTargets(it.notes), ...wikiTargets(it.summary)]) {
        const ref = store.resolveItemRef(target);
        if (ref) related.add(ref.id);
      }
      for (const other of related) {
        if (other !== it.id && visibleIds.has(other)) links.push({ source: `i:${it.id}`, target: `i:${other}`, kind: 'related', distance: 80, strength: 0.6 });
      }
    }
  }

  if (options.projects) {
    for (const p of store.allProjects()) {
      const linked = p.itemIds.filter((id) => visibleIds.has(id));
      if (!linked.length && (options.cat || options.status)) continue;
      nodes.push({
        id: `p:${p.id}`,
        kind: 'project',
        label: `🚀 ${p.name}`,
        color: '#22d3ee',
        r: 10 + Math.sqrt(linked.length) * 2,
        seed: linked.length ? `c:${store.getItem(linked[0]).category}` : null,
        data: { projectId: p.id },
        search: normalizeText(p.name),
      });
      if (options.items) for (const id of linked) links.push({ source: `p:${p.id}`, target: `i:${id}`, kind: 'project', distance: 90 });
      else for (const cat of new Set(linked.map((id) => store.getItem(id).category))) links.push({ source: `p:${p.id}`, target: `c:${cat}`, kind: 'project', distance: 120 });
    }
  }

  const seen = new Set();
  const uniqueLinks = links.filter((l) => {
    const key = [l.source, l.target].sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { nodes, links: uniqueLinks, itemCount: items.length };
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
    const items = store.allItems().filter((it) => it.category === d.categoryId && it.status !== 'discarded');
    const counts = Object.fromEntries(STATUSES.map((s) => [s.id, items.filter((it) => it.status === s.id).length]));
    const cat = store.category(d.categoryId);
    return html`
      <h3>${cat.icon} ${cat.name}</h3>
      <p class="small muted">${items.length} estudo(s): ${counts.todo} a estudar · ${counts.doing} estudando · ${counts.done} estudados</p>
      <a class="btn btn-sm btn-primary" href="#/biblioteca?cat=${cat.id}">Ver na biblioteca</a>`;
  }
  if (node.kind === 'subcategory') {
    const items = store.allItems().filter((it) => it.status !== 'discarded' && it.subcategories.some((s) => normalizeText(s) === normalizeText(d.name)));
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
        <label class="check"><input type="checkbox" data-opt="subs" ${options.subs ? 'checked' : ''} /> Subcategorias</label>
        <label class="check"><input type="checkbox" data-opt="items" ${options.items ? 'checked' : ''} /> Estudos</label>
        <label class="check"><input type="checkbox" data-opt="projects" ${options.projects ? 'checked' : ''} /> Projetos</label>
        <label class="check"><input type="checkbox" data-opt="discarded" ${options.discarded ? 'checked' : ''} /> Descartáveis</label>
        <select data-opt="cat"><option value="">Todas as áreas</option>${categories.map((c) => html`<option value="${c.id}" ${options.cat === c.id ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
        <select data-opt="status"><option value="">Todos os status</option>${STATUSES.map((s) => html`<option value="${s.id}" ${options.status === s.id ? 'selected' : ''}>${s.icon} ${s.label}</option>`)}</select>
        <input type="search" id="g-q" placeholder="Destacar no grafo…" />
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" id="g-fit" title="Enquadrar tudo">⤢ Enquadrar</button>
        <button class="btn btn-sm" type="button" id="g-shake" title="Recalcular o layout">↻ Reorganizar</button>
      </div>
      <div class="graph-wrap" id="g-wrap">
        <canvas id="g-canvas"></canvas>
        <div class="graph-tip" id="g-tip" hidden></div>
        <aside class="graph-info" id="g-info" hidden></aside>
        <div class="graph-legend small">
          <span><i class="lg lg-cat"></i>área</span><span><i class="lg lg-sub"></i>subcategoria</span>
          <span><i class="lg lg-todo"></i>a estudar</span><span><i class="lg lg-doing"></i>estudando</span><span><i class="lg lg-done"></i>estudado</span>
          <span><i class="lg lg-star"></i>importante</span><span><i class="lg lg-project"></i>projeto</span><span><i class="lg lg-related"></i>ligação entre estudos</span>
        </div>
        <div class="graph-empty" id="g-empty" hidden></div>
      </div>
    </div>`);

  const tip = view.querySelector('#g-tip');
  const info = view.querySelector('#g-info');
  const empty = view.querySelector('#g-empty');
  const graph = new ForceGraph(view.querySelector('#g-canvas'), {
    onHover: (node, x, y) => {
      if (!node) {
        tip.hidden = true;
        return;
      }
      tip.textContent = node.kind === 'subcategory' || node.kind === 'category' ? `${node.label} · ${node.data.count} estudo(s)` : node.label;
      tip.hidden = false;
      tip.style.left = `${x + 14}px`;
      tip.style.top = `${y + 14}px`;
    },
    onSelect: (node) => {
      info.hidden = !node;
      info.innerHTML = node ? String(infoFor(node)) : '';
    },
    onOpen: (node) => {
      if (node.kind === 'item') location.hash = `#/item/${node.data.itemId}`;
      else if (node.kind === 'project') location.hash = `#/projeto/${node.data.projectId}`;
      else if (node.kind === 'category') location.hash = `#/biblioteca?cat=${node.data.categoryId}`;
      else if (node.kind === 'subcategory') location.hash = `#/biblioteca?sub=${encodeURIComponent(node.data.name)}`;
    },
  });

  const refresh = () => {
    const { nodes, links, itemCount } = buildGraph();
    empty.hidden = !!nodes.length;
    if (!nodes.length) empty.innerHTML = itemCount ? 'Nada para mostrar com esses filtros.' : 'Salve alguns estudos para ver as conexões entre áreas, subcategorias e projetos.';
    graph.setData(nodes, links);
    if (graph.selected) info.innerHTML = String(infoFor(graph.selected));
  };
  refresh();

  view.querySelector('.graph-toolbar').addEventListener('change', (e) => {
    const key = e.target.dataset.opt;
    if (!key) return;
    options[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    graph.fitPending = true;
    refresh();
  });
  view.querySelector('#g-q').addEventListener('input', (e) => graph.setQuery(normalizeText(e.target.value)));
  view.querySelector('#g-fit').addEventListener('click', () => graph.fit());
  view.querySelector('#g-shake').addEventListener('click', () => {
    for (const n of graph.nodes) {
      n.x += (Math.random() - 0.5) * 200;
      n.y += (Math.random() - 0.5) * 200;
    }
    graph.fitPending = true;
    graph.reheat(1);
  });
  const unbind = bindItemActions(info);
  const redraw = debounce(refresh, 300);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length || change.projects.length || change.meta) redraw();
  });
  return () => {
    graph.destroy();
    unbind();
    unsubscribe();
    redraw.cancel();
  };
}
