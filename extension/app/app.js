import * as store from './store.js';
import { applyAppearance, applyTheme, html, installImageFallback, sendMessage } from '../lib/dom.js';
import { watchAccent } from '../lib/accent.js';
import { debounce } from '../lib/util.js';
import { initSelectionBar } from './highlight.js';
import { initFocusWidget, startFocus } from './focus.js';
import { addFiles, filesFromDrop } from './actions.js';
import { openAddDialog } from './add.js';
import { initSyncButton, runSync } from './workspace-panel.js';
import { openBookLink } from './sync.js';
import { toast } from './ui.js';
import { initShell, toggleSidebar } from './shell.js';
import { initPalette, openPalette, PAGES, registerActions } from './palette.js';
import { initProjectRequests } from './project-jobs.js';
import { initWindowFrame } from './window-frame.js';
import { canGoBack, canGoForward, initTitleBar } from './titlebar.js';
import { dock, initDock } from './web-dock.js';
import { initWakeButton, setWakePaused, wakeEnabled, wakeStatus } from './wake.js';
import { askRating } from './rating-ai.js';
import { askCommitToday } from './commit-check.js';
import { saveFullBackup } from './full-backup.js';
import { openOrganizer } from './organize.js';
import { initAmbient, toggleAmbientMenu } from './ambient.js';
import { initDoubts } from './doubt.js';
import * as dashboard from './views/dashboard.js';
import * as study from './views/study.js';
import * as course from './views/course.js';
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
import * as notes from './views/notes.js';
import * as connect from './views/connect.js';
import * as weekly from './views/weekly.js';
import * as knowledge from './views/knowledge.js';
import { reviewDue } from '../lib/weekly.js';

const ROUTES = {
  painel: { render: dashboard.render, title: 'Painel' },
  estudar: { render: study.render, title: 'Estudar' },
  trilha: { render: course.renderTrail, title: 'Trilha', nav: 'estudar' },
  aula: { render: course.render, title: 'Aula', nav: 'estudar' },
  biblioteca: { render: library.render, title: 'Biblioteca' },
  anotacoes: { render: notes.render, title: 'Anotações' },
  item: { render: itemView.render, title: 'Estudo', nav: 'biblioteca' },
  importar: { render: importView.render, title: 'Salvar arquivo', nav: 'biblioteca' },
  cansado: { render: tired.render, title: 'Dias cansados' },
  flashcards: { render: flashcards.render, title: 'Flashcards', nav: 'cansado' },
  grafo: { render: graph.render, title: 'Grafo' },
  roadmap: { render: roadmap.render, title: 'Roadmap' },
  semana: { render: weekly.render, title: 'Revisão semanal' },
  saber: { render: knowledge.render, title: 'O que eu sei' },
  projetos: { render: projects.renderList, title: 'Projetos' },
  projeto: { render: projects.renderDetail, title: 'Projeto', nav: 'projetos' },
  github: { render: github.render, title: 'Importar do GitHub', nav: 'projetos' },
  conectar: { render: connect.render, title: 'Conectar' },
  config: { render: settings.render, title: 'Configurações' },
};

const viewEl = document.getElementById('view');
let cleanup = null;
let currentHash = '';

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
    console.error('Sinapse: erro ao sair da tela', e);
  }
  cleanup = null;
  // De onde se veio: a leitura da aba Estudar volta para lá ao sair.
  if (location.hash !== currentHash) {
    sessionStorage.setItem('estudoteca:back', currentHash);
    currentHash = location.hash;
  }
  const current = parseRoute();
  const config = ROUTES[current.name];
  viewEl.scrollTop = 0;
  viewEl.className = `view view-${current.name}`;
  try {
    cleanup = config.render(viewEl, current) || null;
  } catch (e) {
    console.error('Sinapse: erro ao abrir a tela', e);
    viewEl.innerHTML = String(html`<div class="page"><div class="callout">Algo deu errado ao abrir esta tela: ${e.message}</div></div>`);
  }
  const nav = config.nav || current.name;
  for (const a of document.querySelectorAll('.sidebar [data-route]')) a.classList.toggle('is-on', a.dataset.route === nav);
  // Uma tela guardada em "Mais" abre o grupo, para a marca do item atual ficar à vista.
  const more = document.getElementById('nav-more');
  if (more?.querySelector('[data-route].is-on')) more.open = true;
  const item = ['item', 'estudar'].includes(current.name) && current.id ? store.getItem(current.id) : null;
  document.title = item ? `${item.title} · Sinapse` : `${config.title} · Sinapse`;
}

function setCount(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ? String(value) : '';
}

function renderSidebar() {
  // A barra lateral não mostra contagens (os números ficam em cada tela). Só um ponto na "Semana", e em "Mais" quando o
  // grupo está fechado, enquanto a revisão da semana está para fazer (de sexta a segunda).
  const due = reviewDue(store.state.meta.weeklyReviews || []) ? '•' : '';
  setCount('nav-week-due', due);
  setCount('nav-more-dot', due);
}

/** O grupo "Mais" da barra lateral lembra se ficou aberto. */
function initNavMore() {
  const more = document.getElementById('nav-more');
  if (!more) return;
  const KEY = 'sinapse:nav-more';
  if (localStorage.getItem(KEY) === '1') more.open = true;
  more.addEventListener('toggle', () => localStorage.setItem(KEY, more.open ? '1' : '0'));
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

/** Arrastar arquivos (ou uma pasta) para qualquer lugar do app adiciona PDFs, vídeos, áudios e documentos .md com as imagens. */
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
    if (!handled && !dialog.open) filesFromDrop(e.dataTransfer).then((files) => addFiles(files));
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

/**
 * O que foi salvo pelo menu do botão direito dentro do navegador ao lado: o service worker salva e avisa esta aba (o
 * ícone da extensão, que mostraria o ✓, não aparece no app), que mostra o resultado com um atalho para o estudo.
 */
function initSavedFromBrowser() {
  const LABELS = { page: '☆ Página salva', link: '🔗 Link salvo', selection: '🖍 Destaque salvo em', topic: '💡 Tópico anotado' };
  let self = null;
  chrome.tabs.getCurrent().then((tab) => (self = tab?.id ?? null), () => {});
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== 'saved-in-frame' || msg.tabId !== self) return;
    if (msg.error) {
      toast(`Não deu para salvar: ${msg.error}`, { type: 'error', timeout: 9000 });
      return;
    }
    const item = store.getItem(msg.id);
    const title = (item?.title || msg.title || '').slice(0, 80);
    const open = item ? [{ label: 'Abrir', onClick: () => (location.hash = `#/item/${item.id}`) }] : [];
    toast(msg.duplicate && msg.kind !== 'selection' ? `Já estava na biblioteca: “${title}”.` : `${LABELS[msg.kind] || 'Salvo'}: “${title}”.`, { type: 'ok', timeout: 8000, actions: open });
  });
}

/** Um link para o estudo com "?foco=1" abre o app já com o foco começando. */
function startFocusFromLink() {
  const { id, params } = parseRoute();
  if (params.get('foco') !== '1') return;
  history.replaceState(null, '', location.hash.replace(/([?&])foco=1(&?)/, (_, separator, more) => (more ? separator : '')));
  if (id && store.getItem(id)) startFocus(id);
}

// ---------- ações (da busca rápida e dos menus da barra de título) ----------

const quickNote = () => sendMessage({ type: 'quick-note' });
const toggleWeb = () => dock().toggle();
const openSettings = (section = '') => (location.hash = section ? `#/config?secao=${section}` : '#/config');

async function toggleWake() {
  if (!(await wakeEnabled())) openSettings('voz');
  else {
    const status = await wakeStatus();
    await setWakePaused(!(status?.state === 'paused' && status.reason === 'paused'));
  }
}

/** Uma opção de configuração no menu: marcada quando a configuração tem esse valor; escolher grava o valor. */
const settingItem = (label, key, value) => ({ label, checked: () => store.settings()[key] === value, run: () => store.updateSettings({ [key]: value }) });
/** Uma configuração de dois valores, como liga e desliga: on é o valor que a deixa marcada. */
const switchItem = (label, key, on, off) => ({ label, checked: () => store.settings()[key] === on, run: () => store.updateSettings({ [key]: store.settings()[key] === on ? off : on }) });

/** Os menus da barra de título (titlebar.js), no jeito dos do VS Code. */
const titleBarMenus = () => [
  {
    label: 'Arquivo',
    items: [
      { label: 'Adicionar links…', run: () => openAddDialog('links') },
      { label: 'Adicionar arquivos: PDF, .md, vídeo ou áudio…', run: () => openAddDialog('files') },
      { label: 'Anotar um tópico para pesquisar…', run: () => openAddDialog('topic') },
      '-',
      { label: 'Nova anotação por voz', keys: 'Ctrl+Shift+9', run: quickNote },
      { label: 'Escuta “oi jorge”: pausar ou retomar', run: toggleWake },
      '-',
      { label: 'Sincronizar com o workspace', run: () => runSync('both') },
      { label: 'Backup geral (salvar tudo)', run: saveFullBackup },
      { label: 'Restaurar um backup…', run: () => openSettings('backup') },
      '-',
      { label: 'Configurações', keys: 'Ctrl+,', run: () => openSettings() },
    ],
  },
  {
    label: 'Exibir',
    items: [
      { label: 'Barra lateral', keys: 'Ctrl+\\', checked: () => !document.getElementById('layout').classList.contains('is-collapsed'), run: toggleSidebar },
      { label: 'Navegador ao lado', checked: () => dock().isOpen(), run: toggleWeb },
      '-',
      settingItem('Tema escuro', 'theme', 'dark'),
      settingItem('Tema claro', 'theme', 'light'),
      settingItem('Tema sépia', 'theme', 'sepia'),
      settingItem('Tema do sistema', 'theme', 'system'),
      '-',
      switchItem('Fonte para dislexia (OpenDyslexic)', 'font', 'opendyslexic', 'system'),
      settingItem('Fundo aurora', 'backdrop', 'mica'),
      settingItem('Fundo com o papel de parede', 'backdrop', 'wallpaper'),
      settingItem('Fundo sólido', 'backdrop', 'solid'),
      '-',
      { label: 'Desempenho (PC forte, mediano ou fraco)…', run: () => openSettings('desempenho') },
    ],
  },
  {
    label: 'Ir',
    items: [
      { label: 'Voltar', keys: 'Alt+←', disabled: () => !canGoBack(), run: () => history.back() },
      { label: 'Avançar', keys: 'Alt+→', disabled: () => !canGoForward(), run: () => history.forward() },
      '-',
      { label: 'Ir para um estudo, tela ou ação…', keys: 'Ctrl+K', run: openPalette },
      '-',
      ...PAGES.filter(([route]) => route !== 'config').map(([route, label]) => ({ label, run: () => (location.hash = `#/${route}`) })),
    ],
  },
  {
    label: 'Ajuda',
    items: [
      { label: 'Atalhos do teclado', run: () => openSettings('atalhos') },
      { label: 'Mudar os atalhos no Chrome…', run: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) },
      '-',
      { label: 'Sobre a Sinapse', run: () => toast(`Sinapse ${chrome.runtime.getManifest().version}: estudos de computação numa tela só.`, { timeout: 6000 }) },
    ],
  },
];

async function init() {
  installImageFallback();
  await store.init();
  applyAppearance(store.settings(), { backdrop: true });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(store.settings().theme));
  watchAccent();
  initSelectionBar();
  initFocusWidget();
  initFileDrop();
  initMenus();
  initSyncButton();
  initBookLinks();
  initShell();
  initNavMore();
  initPalette();
  initTitleBar({ menus: titleBarMenus() });
  // Pedidos dos projetos feitos no celular (reanalisar, puxar, análise do Claude Code): este PC executa.
  initProjectRequests();
  initWindowFrame();
  initDock();
  initSavedFromBrowser();
  initWakeButton();
  initAmbient();
  initDoubts();
  registerActions([
    { label: 'Adicionar links, arquivos ou um tópico', icon: '＋', keywords: 'novo salvar importar md pdf video', run: () => openAddDialog() },
    { label: 'Abrir ou fechar o navegador ao lado', icon: '🌐', hint: 'pesquisar e perguntar às IAs', keywords: 'browser web google chatgpt claude gemini pesquisar salvar pagina', run: toggleWeb },
    { label: 'Escuta “oi jorge”: pausar ou retomar', icon: '🎙', hint: 'a frase que abre a anotação por voz', keywords: 'voz ouvir microfone frase ativacao jorge pausar escuta', run: toggleWake },
    { label: 'Nova anotação por voz', icon: '🎙', keywords: 'ditado microfone nota falar', run: quickNote },
    { label: 'Som de fundo: fogueira, mar, natureza, chuva ou lofi', icon: '🎧', hint: 'para estudar', keywords: 'som musica fundo lofi chuva mar fogueira natureza ruido foco concentrar', run: () => toggleAmbientMenu(document.getElementById('ambient-button')) },
    { label: 'O que eu sei sobre…', icon: '🧠', hint: 'seus trechos e o tempo por área', keywords: 'saber sei perguntar dados busca semantica conhecimento tempo area objetivo', run: () => (location.hash = '#/saber') },
    { label: 'Revisão da semana', icon: '📅', hint: 'números, reflexão e 3 prioridades', keywords: 'semana semanal revisao retrospectiva prioridades reflexao balanco', run: () => (location.hash = '#/semana') },
    { label: 'Organizar a biblioteca e ligar os projetos', icon: '🪄', hint: 'descrições, subcategorias e projetos', keywords: 'organizar arrumar limpar descricao categoria subcategoria propaganda projetos ligar vincular estudos', run: () => openOrganizer() },
    { label: 'Desempenho: perfil do computador', icon: '⚡', hint: 'PC forte, mediano ou fraco', keywords: 'desempenho performance lento leve fraco rapido pc perfil', run: () => openSettings('desempenho') },
    { label: 'Backup geral (salvar tudo)', icon: '💾', hint: 'um .zip com todos os dados', keywords: 'backup exportar salvar tudo copia seguranca zip', run: () => saveFullBackup() },
    { label: 'Fiz commit hoje?', icon: '🟩', hint: 'as contribuições de hoje no GitHub', keywords: 'commit github contribuicao sequencia streak hoje push', run: () => askCommitToday() },
    {
      label: 'Avaliar o meu código com IA',
      icon: '📈',
      hint: 'a nota de 0 a 100 dos projetos escolhidos',
      keywords: 'overall rating nota avaliar avaliacao tecnica codigo projetos evolucao backend dashboard',
      run: () => {
        location.hash = '#/projetos';
        askRating();
      },
    },
    { label: 'Sincronizar com o workspace', icon: '🔄', hint: 'git pull, commit e push', keywords: 'git enviar', run: () => runSync('both') },
    { label: 'Recolher ou mostrar a barra lateral', icon: '◧', hint: 'Ctrl+\\', keywords: 'menu esconder', run: toggleSidebar },
  ]);
  document.getElementById('quick-add').addEventListener('click', () => openAddDialog());
  // Ctrl+, abre as configurações, como no VS Code.
  document.addEventListener('keydown', (e) => {
    if (e.key !== ',' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    openSettings();
  });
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
    if (change.items.length || change.projects.length || change.notes.length || change.meta) refreshSidebar();
    if (change.meta) applyAppearance(store.settings(), { backdrop: true });
  });
  window.addEventListener('hashchange', route);
  startFocusFromLink();
  route();
}

init().catch((e) => {
  console.error(e);
  viewEl.textContent = `Não foi possível iniciar a Sinapse: ${e.message}`;
});
