import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { itemCard, bindItemActions, emptyState } from '../components.js';
import { TYPES } from '../../lib/taxonomy.js';
import { sortByPriority, isReviewDue, isQuick, isForgotten, withStatus, aiScore } from '../../lib/insights.js';
import { normalizeText, debounce, uniqueStrings } from '../../lib/util.js';
import { confirmDialog, promptDialog, toast } from '../ui.js';
import { createProjectFromItems, resetProgressWithFeedback, runAiPrioritization } from '../actions.js';
import { openAddDialog } from '../add.js';
import { openOrganizer } from '../organize.js';

const PAGE = 120;
const EXTRAS = [
  { id: '', label: 'Sem filtro extra' },
  { id: 'important', label: '★ Só importantes' },
  { id: 'review', label: '🔁 Para revisar' },
  { id: 'tired', label: '⚡ Associados aos dias cansados' },
  { id: 'quick', label: '⚡ Rápidos (até 15 min)' },
  { id: 'materials', label: '🧠 Com materiais (flashcards, resumos, vídeos)' },
  { id: 'files', label: '📎 Arquivos locais (PDF, vídeo, áudio)' },
  { id: 'forgotten', label: '🕸️ Esquecidos (30+ dias sem abrir)' },
];
const STATUS_FILTERS = [
  { id: 'active', label: 'Ativos', title: 'Tudo, menos os descartáveis' },
  { id: 'todo', label: '○ A estudar' },
  { id: 'doing', label: '◐ Estudando' },
  { id: 'done', label: '✓ Estudados' },
  { id: 'discarded', label: '🗑 Descartáveis' },
  { id: 'all', label: 'Todos' },
];
// Filtros do painel "Filtros" (os chips removíveis mostram os ativos).
const ADVANCED = ['type', 'cat', 'sub', 'extra'];
// O painel de filtros fica como o usuário deixou durante a sessão.
let panelOpen = false;
const SORTS = {
  priority: 'Prioridade',
  ai: '🎯 Nota da IA',
  recent: 'Mais recentes',
  oldest: 'Mais antigos',
  opened: 'Abertos recentemente',
  short: 'Mais curtos primeiro',
  progress: 'Mais avançados',
  title: 'Título (A–Z)',
};

const searchCache = new WeakMap();
function searchText(it) {
  let text = searchCache.get(it);
  if (!text) {
    text = normalizeText(
      [it.title, it.description, it.notes, it.summary, it.subcategories.join(' '), it.source.author, it.source.siteName, it.url, it.file?.name || '', store.category(it.category).name, it.highlights.map((h) => h.text).join(' ')].join(' '),
    );
    searchCache.set(it, text);
  }
  return text;
}

function readFilters(params) {
  const extra = EXTRAS.find((e) => e.id && params.get(e.id) === '1')?.id || '';
  return {
    q: params.get('q') || '',
    status: STATUS_FILTERS.some((s) => s.id === params.get('status')) ? params.get('status') : 'active',
    type: params.get('type') || '',
    cat: params.get('cat') || '',
    sub: params.get('sub') || '',
    extra,
    sort: SORTS[params.get('sort')] ? params.get('sort') : 'priority',
    layout: params.get('layout') === 'list' ? 'list' : 'grid',
  };
}

function writeFilters(f) {
  const params = new URLSearchParams();
  if (f.q) params.set('q', f.q);
  if (f.status !== 'active') params.set('status', f.status);
  if (f.type) params.set('type', f.type);
  if (f.cat) params.set('cat', f.cat);
  if (f.sub) params.set('sub', f.sub);
  if (f.extra) params.set(f.extra, '1');
  if (f.sort !== 'priority') params.set('sort', f.sort);
  if (f.layout !== 'grid') params.set('layout', f.layout);
  const qs = params.toString();
  history.replaceState(null, '', `#/biblioteca${qs ? `?${qs}` : ''}`);
}

/** Filtra por tudo menos o status (para contar cada pílula) e depois pelo status escolhido. */
function applyFilters(f) {
  const now = Date.now();
  const words = normalizeText(f.q).split(/\s+/).filter(Boolean);
  const sub = normalizeText(f.sub).trim();
  const counts = { active: 0, todo: 0, doing: 0, done: 0, discarded: 0, all: 0 };
  const list = [];
  for (const it of store.allItems()) {
    if (f.type && it.type !== f.type) continue;
    if (f.cat && it.category !== f.cat) continue;
    if (sub && !it.subcategories.some((s) => normalizeText(s) === sub)) continue;
    if (f.extra === 'important' && !it.important) continue;
    if (f.extra === 'review' && !isReviewDue(it, now)) continue;
    if (f.extra === 'quick' && !isQuick(it)) continue;
    if (f.extra === 'tired' && !it.tired) continue;
    if (f.extra === 'materials' && !it.materials.length) continue;
    if (f.extra === 'files' && !it.file) continue;
    if (f.extra === 'forgotten' && !isForgotten(it, now)) continue;
    if (words.length) {
      const hay = searchText(it);
      if (!words.every((w) => hay.includes(w))) continue;
    }
    counts.all++;
    counts[it.status]++;
    if (it.status !== 'discarded') counts.active++;
    if (f.status === 'all' || (f.status === 'active' ? it.status !== 'discarded' : it.status === f.status)) list.push(it);
  }
  return { list: sortItems(list, f.sort, now), counts };
}

function sortItems(list, sort, now) {
  const byNum = (fn, dir = -1) => (a, b) => dir * (fn(a) - fn(b));
  switch (sort) {
    case 'recent':
      return list.sort(byNum((i) => i.createdAt));
    case 'oldest':
      return list.sort(byNum((i) => i.createdAt, 1));
    case 'opened':
      return list.sort(byNum((i) => i.openedAt || 0));
    case 'short':
      return list.sort(byNum((i) => i.estimatedMinutes || Number.MAX_SAFE_INTEGER, 1));
    case 'progress':
      return list.sort(byNum((i) => i.progress.percent));
    case 'title':
      return list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    case 'ai': {
      // Sem nota (ou nota de outro objetivo) vai para o fim; empates seguem a prioridade normal.
      const settings = store.settings();
      const ai = (x) => aiScore(x.item, settings) ?? -1;
      return sortByPriority(list, settings, now).sort((a, b) => ai(b) - ai(a)).map((x) => x.item);
    }
    default:
      return sortByPriority(list, store.settings(), now).map((x) => x.item);
  }
}

export function render(view, route) {
  const f = readFilters(route.params);
  let limit = PAGE;
  let selecting = false;
  const selected = new Set();

  const categories = store.state.meta.categories;
  const allSubs = uniqueStrings(store.allItems().flatMap((i) => i.subcategories)).sort((a, b) => a.localeCompare(b, 'pt-BR'));

  view.innerHTML = String(html`
    <div class="page page-wide">
      <header class="page-head">
        <div class="row"><h1>📚 Biblioteca</h1><span class="muted" id="lib-count"></span></div>
        <div class="row">
          <button class="icon-btn" type="button" id="lib-layout" title="${f.layout === 'grid' ? 'Ver em lista' : 'Ver em grade'}" aria-label="Alternar grade e lista">${f.layout === 'grid' ? '☰' : '⊞'}</button>
          <details class="menu menu-right">
            <summary class="icon-btn" title="Mais ações" aria-label="Mais ações">⋯</summary>
            <div class="menu-list">
              <button class="menu-item" type="button" id="lib-select" title="Selecionar vários para mudar status, área, criar projeto…">☑ Selecionar vários</button>
              <button class="menu-item" type="button" id="lib-organize" title="Descrições sem propaganda, subcategorias completas e os projetos ligados aos estudos, com prévia antes de aplicar">🪄 Organizar</button>
              <button class="menu-item" type="button" id="lib-ai" title="A IA dá uma nota de 0 a 10 a cada conteúdo segundo o seu objetivo principal">🎯 Priorizar com IA</button>
            </div>
          </details>
        </div>
      </header>
      <div class="toolbar">
        <div class="toolbar-row">
          <input type="search" id="f-q" data-slash-search placeholder="Buscar em títulos, notas, destaques, subcategorias, autores…  ( / )" value="${f.q}" />
          <select id="f-sort" title="Ordenar">${Object.entries(SORTS).map(([id, label]) => html`<option value="${id}" ${f.sort === id ? 'selected' : ''}>↕ ${label}</option>`)}</select>
          <button class="btn" type="button" id="f-toggle" aria-controls="f-panel" aria-expanded="${String(panelOpen)}" title="Tipo, área, subcategoria e filtros especiais">⚙ Filtros<span class="count-badge" id="f-toggle-count"></span></button>
        </div>
        <div class="toolbar-row">
          <div class="pills" id="f-status" role="group" aria-label="Status">
            ${STATUS_FILTERS.map((s) => html`<button type="button" class="pill${f.status === s.id ? ' is-on' : ''}" data-status="${s.id}" title="${s.title || ''}" aria-pressed="${String(f.status === s.id)}">${s.label}<em data-status-count="${s.id}"></em></button>`)}
          </div>
          <div class="active-filters" id="f-active"></div>
        </div>
        <div class="filters-panel" id="f-panel" ${panelOpen ? '' : 'hidden'}>
          <select id="f-type" title="Tipo"><option value="">Todos os tipos</option>${TYPES.map((t) => html`<option value="${t.id}" ${f.type === t.id ? 'selected' : ''}>${t.icon} ${t.label}</option>`)}</select>
          <select id="f-cat" title="Área"><option value="">Todas as áreas</option>${categories.map((c) => html`<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
          <input type="text" id="f-sub" list="dl-lib-subs" placeholder="Subcategoria" value="${f.sub}" />
          <datalist id="dl-lib-subs">${allSubs.map((s) => html`<option value="${s}"></option>`)}</datalist>
          <select id="f-extra" title="Filtro especial">${EXTRAS.map((e) => html`<option value="${e.id}" ${f.extra === e.id ? 'selected' : ''}>${e.label}</option>`)}</select>
        </div>
      </div>
      <div class="bulk-bar" id="bulk-bar" hidden></div>
      <div id="results"></div>
      <div class="center"><button class="btn" type="button" id="more" hidden></button></div>
    </div>`);

  const results = view.querySelector('#results');
  const countEl = view.querySelector('#lib-count');
  const moreBtn = view.querySelector('#more');
  const bulkBar = view.querySelector('#bulk-bar');
  const panel = view.querySelector('#f-panel');
  const toggle = view.querySelector('#f-toggle');
  const activeEl = view.querySelector('#f-active');
  const controls = { type: '#f-type', cat: '#f-cat', sub: '#f-sub', extra: '#f-extra' };

  const drawBulk = () => {
    bulkBar.hidden = !selecting;
    if (!selecting) return;
    bulkBar.innerHTML = String(html`
      <strong>${selected.size} selecionado(s)</strong>
      <button class="btn btn-sm" type="button" data-bulk="all">Selecionar todos visíveis</button>
      <span class="spacer"></span>
      <button class="btn btn-sm" type="button" data-bulk="done" ${selected.size ? '' : 'disabled'}>✓ Estudado</button>
      <button class="btn btn-sm" type="button" data-bulk="doing" ${selected.size ? '' : 'disabled'}>◐ Estudando</button>
      <button class="btn btn-sm" type="button" data-bulk="todo" ${selected.size ? '' : 'disabled'}>○ A estudar</button>
      <button class="btn btn-sm" type="button" data-bulk="reset" ${selected.size ? '' : 'disabled'} title="Zera posição, página, rolagem e aulas e volta para A estudar">↺ Reiniciar progresso</button>
      <button class="btn btn-sm" type="button" data-bulk="important" ${selected.size ? '' : 'disabled'}>★ Importante</button>
      <button class="btn btn-sm" type="button" data-bulk="tired" ${selected.size ? '' : 'disabled'} title="Associar aos dias cansados">⚡ Dias cansados</button>
      <button class="btn btn-sm" type="button" data-bulk="discarded" ${selected.size ? '' : 'disabled'}>🗑 Descartável</button>
      <select class="btn-sm" data-bulk-move ${selected.size ? '' : 'disabled'}><option value="">Mover para área…</option>${categories.map((c) => html`<option value="${c.id}">${c.icon} ${c.name}</option>`)}</select>
      <button class="btn btn-sm" type="button" data-bulk="project" ${selected.size ? '' : 'disabled'}>🚀 Criar projeto</button>
      <button class="btn btn-sm btn-danger" type="button" data-bulk="delete" ${selected.size ? '' : 'disabled'}>Excluir</button>
      <button class="icon-btn" type="button" data-bulk="exit" title="Parar de selecionar" aria-label="Parar de selecionar">✕</button>`);
  };

  const chipLabel = (key) => {
    if (key === 'type') {
      const t = TYPES.find((x) => x.id === f.type);
      return t ? `${t.icon} ${t.label}` : f.type;
    }
    if (key === 'cat') {
      const c = store.category(f.cat);
      return `${c.icon} ${c.name}`;
    }
    if (key === 'sub') return `# ${f.sub}`;
    return EXTRAS.find((e) => e.id === f.extra)?.label || f.extra;
  };
  const hasFilters = () => !!(f.q || f.status !== 'active' || ADVANCED.some((k) => f[k]));
  const drawFilters = (counts) => {
    for (const el of view.querySelectorAll('[data-status-count]')) el.textContent = counts[el.dataset.statusCount] ? String(counts[el.dataset.statusCount]) : '';
    for (const pill of view.querySelectorAll('[data-status]')) {
      const on = pill.dataset.status === f.status;
      pill.classList.toggle('is-on', on);
      pill.setAttribute('aria-pressed', String(on));
    }
    const active = ADVANCED.filter((k) => f[k]);
    view.querySelector('#f-toggle-count').textContent = active.length ? String(active.length) : '';
    activeEl.innerHTML = String(html`
      ${active.map((k) => html`<span class="chip chip-filter">${chipLabel(k)}<button type="button" data-clear="${k}" title="Tirar este filtro">×</button></span>`)}
      ${hasFilters() || f.sort !== 'priority' ? html`<button class="btn btn-ghost btn-sm" type="button" data-clear="all">Limpar tudo</button>` : ''}`);
  };

  let visible = [];
  const drawResults = () => {
    const { list, counts } = applyFilters(f);
    visible = list;
    drawFilters(counts);
    countEl.textContent = `${visible.length} ${visible.length === 1 ? 'item' : 'itens'}`;
    if (!visible.length) {
      const filtered = hasFilters();
      results.className = '';
      results.innerHTML = String(
        emptyState({
          icon: filtered ? '🔍' : '📭',
          title: filtered ? 'Nada encontrado com esses filtros' : 'Sua biblioteca está vazia',
          text: filtered ? 'Tente limpar os filtros ou buscar outra palavra.' : 'Salve páginas pelo ícone da extensão, pelo botão direito ou com Alt+Shift+S.',
          actions: filtered
            ? html`<button class="btn" type="button" data-clear="all">Limpar filtros</button>`
            : html`<button class="btn btn-primary" type="button" data-lib="add">＋ Adicionar</button>`,
        }),
      );
      moreBtn.hidden = true;
      return;
    }
    results.className = f.layout === 'list' ? 'cards cards-list' : 'cards';
    results.innerHTML = String(html`${visible.slice(0, limit).map((it) => itemCard(it, { selectable: selecting, selected: selected.has(it.id) }))}`);
    moreBtn.hidden = visible.length <= limit;
    moreBtn.textContent = `Mostrar mais (${visible.length - limit} restantes)`;
  };

  const update = () => {
    writeFilters(f);
    limit = PAGE;
    drawResults();
  };
  const updateSearch = debounce(update, 200);
  const clearFilter = (key) => {
    if (key === 'all') {
      Object.assign(f, { q: '', status: 'active', type: '', cat: '', sub: '', extra: '', sort: 'priority' });
      view.querySelector('#f-q').value = '';
      view.querySelector('#f-sort').value = 'priority';
    } else {
      f[key] = '';
    }
    for (const [key2, selector] of Object.entries(controls)) view.querySelector(selector).value = f[key2];
    update();
  };

  view.querySelector('#f-q').addEventListener('input', (e) => {
    f.q = e.target.value;
    updateSearch();
  });
  for (const [id, key] of [['#f-type', 'type'], ['#f-cat', 'cat'], ['#f-extra', 'extra'], ['#f-sort', 'sort']]) {
    view.querySelector(id).addEventListener('change', (e) => {
      f[key] = e.target.value;
      update();
    });
  }
  view.querySelector('#f-sub').addEventListener('change', (e) => {
    f.sub = e.target.value.trim();
    update();
  });
  view.querySelector('#f-status').addEventListener('click', (e) => {
    const status = e.target.closest('[data-status]')?.dataset.status;
    if (!status || status === f.status) return;
    f.status = status;
    update();
  });
  toggle.classList.toggle('is-on', panelOpen);
  toggle.addEventListener('click', () => {
    panelOpen = !panelOpen;
    panel.hidden = !panelOpen;
    toggle.setAttribute('aria-expanded', String(panelOpen));
    toggle.classList.toggle('is-on', panelOpen);
    if (panelOpen) panel.querySelector('select')?.focus();
  });
  const onClear = (e) => {
    const key = e.target.closest('[data-clear]')?.dataset.clear;
    if (key) clearFilter(key);
    else if (e.target.closest('[data-lib="add"]')) openAddDialog(f.type === 'topic' ? 'topic' : 'links');
  };
  activeEl.addEventListener('click', onClear);
  results.addEventListener('click', onClear);
  view.querySelector('#lib-layout').addEventListener('click', (e) => {
    f.layout = f.layout === 'grid' ? 'list' : 'grid';
    e.currentTarget.textContent = f.layout === 'grid' ? '☰' : '⊞';
    e.currentTarget.title = f.layout === 'grid' ? 'Ver em lista' : 'Ver em grade';
    update();
  });
  const toggleSelecting = () => {
    selecting = !selecting;
    selected.clear();
    view.querySelector('#lib-select').textContent = selecting ? '✕ Parar de selecionar' : '☑ Selecionar vários';
    drawBulk();
    drawResults();
  };
  view.querySelector('#lib-select').addEventListener('click', toggleSelecting);
  view.querySelector('#lib-ai').addEventListener('click', () => runAiPrioritization());
  view.querySelector('#lib-organize').addEventListener('click', () => openOrganizer());
  moreBtn.addEventListener('click', () => {
    limit += PAGE;
    drawResults();
  });

  results.addEventListener('change', (e) => {
    if (!e.target.matches('[data-select]')) return;
    const id = e.target.closest('[data-item-id]').dataset.itemId;
    if (e.target.checked) selected.add(id);
    else selected.delete(id);
    e.target.closest('.card').classList.toggle('is-selected', e.target.checked);
    drawBulk();
  });

  bulkBar.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-bulk-move]') || !e.target.value) return;
    const cat = store.category(e.target.value);
    for (const id of selected) await store.updateItem(id, { category: cat.id, categorySource: 'user' });
    toast(`${selected.size} item(ns) movido(s) para ${cat.name}.`, { type: 'ok' });
    e.target.value = '';
  });
  bulkBar.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-bulk]')?.dataset.bulk;
    if (!action) return;
    // Sair da seleção pela própria barra, sem voltar ao menu "⋯".
    if (action === 'exit') {
      toggleSelecting();
      return;
    }
    if (action === 'all') {
      visible.slice(0, limit).forEach((it) => selected.add(it.id));
      drawBulk();
      drawResults();
      return;
    }
    const ids = [...selected];
    if (!ids.length) return;
    if (['done', 'doing', 'todo', 'discarded'].includes(action)) {
      for (const id of ids) await store.updateItem(id, (cur) => withStatus(cur, action, store.settings()));
      toast(`${ids.length} item(ns) atualizado(s).`, { type: 'ok' });
    } else if (action === 'reset') {
      await resetProgressWithFeedback(ids);
    } else if (action === 'important') {
      for (const id of ids) await store.updateItem(id, { important: true });
      toast(`${ids.length} item(ns) marcado(s) como importante.`, { type: 'ok' });
    } else if (action === 'tired') {
      for (const id of ids) await store.updateItem(id, { tired: true }, 'tired');
      toast(`⚡ ${ids.length} item(ns) associado(s) aos dias cansados.`, { type: 'ok', action: { label: 'Ver', onClick: () => (location.hash = '#/cansado') } });
    } else if (action === 'project') {
      const name = await promptDialog({ title: 'Criar projeto', label: 'Nome do projeto', placeholder: 'Ex.: API de tarefas com Clean Architecture', okLabel: 'Criar' });
      if (name?.trim()) await createProjectFromItems(ids, name.trim());
      return;
    } else if (action === 'delete') {
      if (!(await confirmDialog(`Excluir ${ids.length} item(ns) definitivamente? Notas, destaques e conteúdo salvo serão apagados.`, { okLabel: 'Excluir', danger: true }))) return;
      await store.deleteItems(ids);
      selected.clear();
      toast(`${ids.length} item(ns) excluído(s).`);
    }
    drawBulk();
  });

  const unbind = bindItemActions(results);
  const redraw = debounce(drawResults, 120);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length || change.meta) redraw();
  });

  drawResults();
  return () => {
    unbind();
    unsubscribe();
    redraw.cancel();
    updateSearch.cancel();
  };
}
