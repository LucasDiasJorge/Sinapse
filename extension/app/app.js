import * as store from './store.js';
import { applyTheme, html, installImageFallback } from '../lib/dom.js';
import { dueCards } from '../lib/flashcards.js';
import { debounce } from '../lib/util.js';
import { initSelectionBar } from './highlight.js';
import { initFocusWidget } from './focus.js';
import { addFiles } from './actions.js';
import { openAddDialog } from './add.js';
import { initSyncButton } from './workspace-panel.js';
import { openBookLink } from './sync.js';
import { toast } from './ui.js';
import * as dashboard from './views/dashboard.js';
import * as library from './views/library.js';
import * as itemView from './views/item.js';
import * as graph from './views/graph.js';
import * as roadmap from './views/roadmap.js';
import * as projects from './views/projects.js';
import * as settings from './views/settings.js';
import * as tired from './views/tired.js';
import * as flashcards from './views/flashcards.js';
import * as importView from './views/import.js';
import * as github from './views/github.js';

const ROUTES = {
  painel: { render: dashboard.render, title: 'Painel' },
  biblioteca: { render: library.render, title: 'Biblioteca' },
  item: { render: itemView.render, title: 'Estudo', nav: 'biblioteca' },
  importar: { render: importView.render, title: 'Salvar arquivo', nav: 'biblioteca' },
  cansado: { render: tired.render, title: 'Dias cansados' },
  flashcards: { render: flashcards.render, title: 'Flashcards', nav: 'cansado' },
  grafo: { render: graph.render, title: 'Grafo' },
  roadmap: { render: roadmap.render, title: 'Roadmap' },
  projetos: { render: projects.renderList, title: 'Projetos' },
  projeto: { render: projects.renderDetail, title: 'Projeto', nav: 'projetos' },
  github: { render: github.render, title: 'Importar do GitHub', nav: 'projetos' },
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
  for (const a of document.querySelectorAll('.sidebar [data-route]')) a.classList.toggle('is-on', a.dataset.route === nav);
  const item = current.name === 'item' ? store.getItem(current.id) : null;
  document.title = item ? `${item.title} · Estudoteca` : `${config.title} · Estudoteca`;
}

function setCount(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ? String(value) : '';
}

function renderSidebar() {
  const items = store.allItems();
  setCount('nav-count-all', items.filter((i) => i.status !== 'discarded').length);
  setCount('nav-count-projects', store.allProjects().length);
  setCount('nav-count-tired', dueCards(items, { tiredOnly: true }).length);
}

/** Menus suspensos (<details class="menu">): fecham ao escolher uma opção, ao clicar fora e com Esc. */
function initMenus() {
  document.addEventListener('click', (e) => {
    for (const menu of document.querySelectorAll('details.menu[open]')) {
      if (!menu.contains(e.target) || e.target.closest('.menu-item')) menu.open = false;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('details.menu[open]')];
    if (!open.length) return;
    e.preventDefault();
    for (const menu of open) {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    }
  });
}

/** Arrastar arquivos para qualquer lugar do app adiciona PDFs, vídeos, áudios e documentos .md. */
function initFileDrop() {
  const overlay = document.getElementById('drop-overlay');
  const dialog = document.getElementById('dialog');
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const hide = () => {
    depth = 0;
    overlay.hidden = true;
  };
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || dialog.open) return;
    depth++;
    overlay.hidden = false;
  });
  document.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) overlay.hidden = true;
  });
  document.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    // Quem já tratou o drop (a área do diálogo "＋ Adicionar") marcou defaultPrevented antes de chegar aqui.
    const handled = e.defaultPrevented;
    e.preventDefault();
    hide();
    if (!handled && !dialog.open) addFiles(e.dataTransfer.files);
  });
}

/** Citações de livro ([...](#/livro/<id>/<página>)) em artigos, materiais e notas abrem o PDF do workspace na página. */
function initBookLinks() {
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.('a[href^="#/livro/"]');
    if (!link) return;
    e.preventDefault();
    openBookLink(link.getAttribute('href')).catch((error) => toast(`Não deu para abrir o livro: ${error.message}`, { type: 'error', timeout: 9000 }));
  });
}

async function init() {
  installImageFallback();
  await store.init();
  applyTheme(store.settings().theme);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(store.settings().theme));
  initSelectionBar();
  initFocusWidget();
  initFileDrop();
  initMenus();
  initSyncButton();
  initBookLinks();
  document.getElementById('quick-add').addEventListener('click', () => openAddDialog());
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]') || document.getElementById('dialog').open) return;
    e.preventDefault();
    // A tela com busca própria (biblioteca, grafo) foca a dela; nas outras, "/" leva à busca da biblioteca.
    const local = viewEl.querySelector('[data-slash-search]');
    if (local) {
      local.focus();
      local.select();
      return;
    }
    location.hash = '#/biblioteca';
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
