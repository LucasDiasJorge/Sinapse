import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { itemCard, bindItemActions, emptyState } from '../components.js';
import { STATUSES, TYPES } from '../../lib/taxonomy.js';
import { sortByPriority, isReviewDue, isQuick, isForgotten, withStatus, aiScore } from '../../lib/insights.js';
import { normalizeText, debounce, uniqueStrings } from '../../lib/util.js';
import { confirmDialog, promptDialog, toast } from '../ui.js';
import { createProjectFromItems, resetProgressWithFeedback, runAiPrioritization } from '../actions.js';
import { openAddDialog } from '../add.js';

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
  { id: 'active', label: 'Ativos (sem descartáveis)' },
  ...STATUSES.map((s) => ({ id: s.id, label: `${s.icon} ${s.label}` })),
  { id: 'all', label: 'Todos' },
];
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
    status: params.get('status') || 'active',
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

function applyFilters(f) {
  const now = Date.now();
  const words = normalizeText(f.q).split(/\s+/).filter(Boolean);
  const sub = normalizeText(f.sub).trim();
  const list = store.allItems().filter((it) => {
    if (f.status === 'active' && it.status === 'discarded') return false;
    if (!['active', 'all'].includes(f.status) && it.status !== f.status) return false;
    if (f.type && it.type !== f.type) return false;
    if (f.cat && it.category !== f.cat) return false;
    if (sub && !it.subcategories.some((s) => normalizeText(s) === sub)) return false;
    if (f.extra === 'important' && !it.important) return false;
    if (f.extra === 'review' && !isReviewDue(it, now)) return false;
    if (f.extra === 'quick' && !isQuick(it)) return false;
    if (f.extra === 'tired' && !it.tired) return false;
    if (f.extra === 'materials' && !it.materials.length) return false;
    if (f.extra === 'files' && !it.file) return false;
    if (f.extra === 'forgotten' && !isForgotten(it, now)) return false;
    if (words.length) {
      const hay = searchText(it);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const byNum = (fn, dir = -1) => (a, b) => dir * (fn(a) - fn(b));
  switch (f.sort) {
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
          <button class="btn" type="button" id="lib-add">＋ Adicionar</button>
          <button class="btn btn-ai" type="button" id="lib-ai" title="A IA dá uma nota de 0 a 10 a cada conteúdo segundo o seu objetivo principal">🎯 Priorizar com IA</button>
          <button class="btn" type="button" id="lib-select">☑ Selecionar</button>
          <button class="btn" type="button" id="lib-layout" title="Alternar grade/lista">${f.layout === 'grid' ? '☰ Lista' : '⊞ Grade'}</button>
        </div>
      </header>
      <div class="toolbar">
        <input type="search" id="f-q" placeholder="Buscar em títulos, notas, destaques, subcategorias, autores…" value="${f.q}" />
        <select id="f-status" title="Status">${STATUS_FILTERS.map((s) => html`<option value="${s.id}" ${f.status === s.id ? 'selected' : ''}>${s.label}</option>`)}</select>
        <select id="f-type" title="Tipo"><option value="">Todos os tipos</option>${TYPES.map((t) => html`<option value="${t.id}" ${f.type === t.id ? 'selected' : ''}>${t.icon} ${t.label}</option>`)}</select>
        <select id="f-cat" title="Área"><option value="">Todas as áreas</option>${categories.map((c) => html`<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
        <input type="text" id="f-sub" list="dl-lib-subs" placeholder="Subcategoria" value="${f.sub}" />
        <datalist id="dl-lib-subs">${allSubs.map((s) => html`<option value="${s}"></option>`)}</datalist>
        <select id="f-extra" title="Filtro extra">${EXTRAS.map((e) => html`<option value="${e.id}" ${f.extra === e.id ? 'selected' : ''}>${e.label}</option>`)}</select>
        <select id="f-sort" title="Ordenar">${Object.entries(SORTS).map(([id, label]) => html`<option value="${id}" ${f.sort === id ? 'selected' : ''}>↕ ${label}</option>`)}</select>
        <button class="btn btn-ghost" type="button" id="f-clear">Limpar</button>
      </div>
      <div class="bulk-bar" id="bulk-bar" hidden></div>
      <div id="results"></div>
      <div class="center"><button class="btn" type="button" id="more" hidden></button></div>
    </div>`);

  const results = view.querySelector('#results');
  const countEl = view.querySelector('#lib-count');
  const moreBtn = view.querySelector('#more');
  const bulkBar = view.querySelector('#bulk-bar');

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
      <button class="btn btn-sm btn-danger" type="button" data-bulk="delete" ${selected.size ? '' : 'disabled'}>Excluir</button>`);
  };

  let visible = [];
  const drawResults = () => {
    visible = applyFilters(f);
    countEl.textContent = `${visible.length} ${visible.length === 1 ? 'item' : 'itens'}`;
    if (!visible.length) {
      const hasFilters = f.q || f.type || f.cat || f.sub || f.extra || f.status !== 'active';
      results.className = '';
      results.innerHTML = String(
        emptyState({
          icon: hasFilters ? '🔍' : '📭',
          title: hasFilters ? 'Nada encontrado com esses filtros' : 'Sua biblioteca está vazia',
          text: hasFilters ? 'Tente limpar os filtros ou buscar outra palavra.' : 'Salve páginas pelo ícone da extensão, pelo botão direito ou com Alt+Shift+S.',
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

  view.querySelector('#f-q').addEventListener('input', (e) => {
    f.q = e.target.value;
    updateSearch();
  });
  for (const [id, key] of [['#f-status', 'status'], ['#f-type', 'type'], ['#f-cat', 'cat'], ['#f-extra', 'extra'], ['#f-sort', 'sort']]) {
    view.querySelector(id).addEventListener('change', (e) => {
      f[key] = e.target.value;
      update();
    });
  }
  view.querySelector('#f-sub').addEventListener('change', (e) => {
    f.sub = e.target.value.trim();
    update();
  });
  view.querySelector('#f-clear').addEventListener('click', () => {
    Object.assign(f, { q: '', status: 'active', type: '', cat: '', sub: '', extra: '', sort: 'priority' });
    for (const [id, value] of [['#f-q', ''], ['#f-status', 'active'], ['#f-type', ''], ['#f-cat', ''], ['#f-sub', ''], ['#f-extra', ''], ['#f-sort', 'priority']]) view.querySelector(id).value = value;
    update();
  });
  view.querySelector('#lib-layout').addEventListener('click', (e) => {
    f.layout = f.layout === 'grid' ? 'list' : 'grid';
    e.currentTarget.textContent = f.layout === 'grid' ? '☰ Lista' : '⊞ Grade';
    update();
  });
  view.querySelector('#lib-select').addEventListener('click', (e) => {
    selecting = !selecting;
    selected.clear();
    e.currentTarget.classList.toggle('is-on', selecting);
    drawBulk();
    drawResults();
  });
  view.querySelector('#lib-add').addEventListener('click', () => openAddDialog(f.type === 'topic' ? 'topic' : 'links'));
  view.querySelector('#lib-ai').addEventListener('click', () => runAiPrioritization());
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
      for (const id of ids) await store.updateItem(id, { important: true, triaged: true });
      toast(`${ids.length} item(ns) marcado(s) como importante.`, { type: 'ok' });
    } else if (action === 'tired') {
      for (const id of ids) await store.updateItem(id, { tired: true, triaged: true }, 'tired');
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
