import * as store from './store.js';
import { applyTheme, html, installImageFallback } from '../lib/dom.js';
import { needsTriage, isReviewDue } from '../lib/insights.js';
import { debounce } from '../lib/util.js';
import { initSelectionBar } from './highlight.js';
import { initFocusWidget } from './focus.js';
import { promptDialog } from './ui.js';
import { addLinks } from './actions.js';
import * as dashboard from './views/dashboard.js';
import * as library from './views/library.js';
import * as itemView from './views/item.js';
import * as graph from './views/graph.js';
import * as projects from './views/projects.js';
import * as triage from './views/triage.js';
import * as settings from './views/settings.js';

const ROUTES = {
  painel: { render: dashboard.render, title: 'Painel' },
  biblioteca: { render: library.render, title: 'Biblioteca' },
  item: { render: itemView.render, title: 'Estudo', nav: 'biblioteca' },
  grafo: { render: graph.render, title: 'Grafo' },
  projetos: { render: projects.renderList, title: 'Projetos' },
  projeto: { render: projects.renderDetail, title: 'Projeto', nav: 'projetos' },
  triagem: { render: triage.render, title: 'Triagem' },
  config: { render: settings.render, title: 'Configurações' },
};

const viewEl = document.getElementById('view');
let cleanup = null;

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const name = ROUTES[parts[0]] ? parts[0] : 'painel';
  return { name, id: parts[1] ? decodeURIComponent(parts[1]) : null, params: new URLSearchParams(query) };
}

function route() {
  try {
    cleanup?.();
  } catch (e) {
    console.error('Estudoteca: erro ao sair da tela', e);
  }
  cleanup = null;
  const current = parseRoute();
  const config = ROUTES[current.name];
  viewEl.scrollTop = 0;
  viewEl.className = `view view-${current.name}`;
  try {
    cleanup = config.render(viewEl, current) || null;
  } catch (e) {
    console.error('Estudoteca: erro ao abrir a tela', e);
    viewEl.innerHTML = String(html`<div class="page"><div class="callout">Algo deu errado ao abrir esta tela: ${e.message}</div></div>`);
  }
  const nav = config.nav || current.name;
  for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('is-on', a.dataset.route === nav);
  const item = current.name === 'item' ? store.getItem(current.id) : null;
  document.title = item ? `${item.title} · Estudoteca` : `${config.title} · Estudoteca`;
}

function setCount(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ? String(value) : '';
}

function renderSidebar() {
  const items = store.allItems();
  const active = items.filter((i) => i.status !== 'discarded');
  const now = Date.now();
  setCount('nav-count-all', active.length);
  setCount('nav-count-triage', items.filter(needsTriage).length);
  setCount('nav-count-projects', store.allProjects().length);
  setCount('nav-count-important', active.filter((i) => i.important && i.status !== 'done').length);
  setCount('nav-count-doing', items.filter((i) => i.status === 'doing').length);
  setCount('nav-count-review', items.filter((i) => isReviewDue(i, now)).length);
  const counts = new Map();
  for (const it of active) counts.set(it.category, (counts.get(it.category) || 0) + 1);
  const cats = store.state.meta.categories.filter((c) => counts.get(c.id)).sort((a, b) => counts.get(b.id) - counts.get(a.id));
  document.getElementById('side-categories').innerHTML = cats.length
    ? String(html`${cats.map((c) => html`<a class="side-cat" href="#/biblioteca?cat=${c.id}" title="${c.name}"><span class="dot" style="background:${c.color}"></span><span class="grow ellipsis">${c.icon} ${c.name}</span><em>${String(counts.get(c.id))}</em></a>`)}`)
    : '<p class="small faint">As áreas aparecem aqui conforme você salva conteúdos.</p>';
}

async function quickAdd() {
  const text = await promptDialog({
    title: 'Adicionar links',
    label: 'Cole um ou mais links (um por linha). Vídeos do YouTube ganham transcrição; artigos ganham o texto para leitura.',
    multiline: true,
    placeholder: 'https://www.youtube.com/watch?v=...\nhttps://martinfowler.com/articles/...',
    okLabel: 'Salvar links',
  });
  if (text) await addLinks(text);
}

async function init() {
  installImageFallback();
  await store.init();
  applyTheme(store.settings().theme);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(store.settings().theme));
  initSelectionBar();
  initFocusWidget();
  document.getElementById('quick-add').addEventListener('click', quickAdd);
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]') || document.getElementById('dialog').open) return;
    e.preventDefault();
    if (parseRoute().name !== 'biblioteca') location.hash = '#/biblioteca';
    setTimeout(() => document.getElementById('f-q')?.focus(), 50);
  });
  renderSidebar();
  const refreshSidebar = debounce(renderSidebar, 200);
  store.subscribe((change) => {
    if (change.items.length || change.projects.length || change.meta) refreshSidebar();
    if (change.meta) applyTheme(store.settings().theme);
  });
  window.addEventListener('hashchange', route);
  route();
}

init().catch((e) => {
  console.error(e);
  viewEl.textContent = `Não foi possível iniciar a Estudoteca: ${e.message}`;
});
