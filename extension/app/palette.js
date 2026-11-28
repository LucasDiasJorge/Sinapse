// Busca rápida (Ctrl+K), como a do Notion: telas, ações, estudos e projetos numa lista só, toda pelo teclado.
// ↑↓ escolhe, Enter abre, Shift+Enter abre um estudo direto na aba Estudar, Esc fecha.
import * as store from './store.js';
import { html } from '../lib/dom.js';
import { normalizeText } from '../lib/util.js';
import { typeById } from '../lib/taxonomy.js';

// As telas, na ordem da barra lateral: [rota, nome, ícone]. Também são as opções do menu Ir da barra de título.
export const PAGES = [
  ['painel', 'Painel', '⌂'],
  ['estudar', 'Estudar', '📖'],
  ['biblioteca', 'Biblioteca', '📚'],
  ['anotacoes', 'Anotações', '🗒'],
  ['cansado', 'Dias cansados', '⚡'],
  ['grafo', 'Grafo', '🕸'],
  ['roadmap', 'Roadmap', '🧭'],
  ['projetos', 'Projetos', '🚀'],
  ['config', 'Configurações', '⚙'],
];
const MAX_RESULTS = 40;
const RECENT = 8;

let actions = [];
let overlay = null;
let results = [];
let selected = 0;

/** As ações que aparecem na busca: [{ label, icon, hint, run }]. Quem registra é o app.js. */
export const registerActions = (list) => {
  actions = list;
};

// Dá para ler na aba Estudar: tem texto (artigo, .md, PDF extraído, transcrição) ou é um PDF guardado (abre nas páginas,
// mesmo escaneado, sem texto).
export const isReadable = (item) => item.hasArticle || item.hasPdfText || item.hasTranscript || (!!item.file && /pdf/i.test(item.file.mime));

/** Quanto o texto combina com a busca (0: não combina): começo do texto, começo de palavra, qualquer lugar, palavras soltas. */
function score(text, query) {
  if (!query) return 1;
  const value = normalizeText(text);
  const at = value.indexOf(query);
  if (at === 0) return 10;
  if (at > 0) return /[\s\-/(:._]/.test(value[at - 1]) ? 6 : 3;
  return query.split(/\s+/).every((word) => value.includes(word)) ? 2 : 0;
}

const recency = (item) => item.openedAt || item.updatedAt || 0;

function search(raw) {
  const query = normalizeText(raw.trim());
  const found = [];
  for (const [route, label, icon] of PAGES) {
    const s = score(label, query);
    if (s) found.push({ group: 'Telas', label, icon, hint: 'tela', s: s + 1, open: () => (location.hash = `#/${route}`) });
  }
  for (const action of actions) {
    const s = score(`${action.label} ${action.keywords || ''}`, query);
    if (s) found.push({ group: 'Ações', label: action.label, icon: action.icon, hint: action.hint || 'ação', s: s + 1, open: action.run });
  }
  const items = store.allItems().filter((item) => item.status !== 'discarded');
  const pool = query ? items : [...items].sort((a, b) => recency(b) - recency(a)).slice(0, RECENT);
  for (const item of pool) {
    const s = query ? Math.max(score(item.title, query) * 1.2, score(`${item.title} ${item.subcategories.join(' ')} ${store.category(item.category).name}`, query)) : 1;
    if (!s) continue;
    const type = typeById(item.type);
    found.push({
      group: query ? 'Estudos' : 'Recentes',
      label: item.title,
      icon: type.icon,
      hint: [store.category(item.category).name, isReadable(item) ? '⇧↵ estudar' : ''].filter(Boolean).join(' · '),
      s,
      at: recency(item),
      open: (study) => (location.hash = study && isReadable(item) ? `#/estudar/${item.id}` : `#/item/${item.id}`),
    });
  }
  if (query) {
    for (const project of store.allProjects()) {
      const s = score(project.name, query);
      if (s) found.push({ group: 'Projetos', label: project.name, icon: '🚀', hint: 'projeto', s, at: project.updatedAt, open: () => (location.hash = `#/projeto/${project.id}`) });
    }
  }
  // Sem busca: recentes primeiro; com busca, o que mais combina, e entre empates, o mais recente.
  const order = query ? (a, b) => b.s - a.s || (b.at || 0) - (a.at || 0) : (a, b) => (a.group === 'Recentes' ? 0 : 1) - (b.group === 'Recentes' ? 0 : 1);
  return found.sort(order).slice(0, MAX_RESULTS);
}

function draw() {
  const list = overlay.querySelector('.palette-list');
  let group = '';
  list.innerHTML = String(
    results.length
      ? html`${results.map((r, i) => {
          const head = r.group !== group ? html`<div class="palette-group">${(group = r.group)}</div>` : '';
          return html`${head}<button class="palette-item${i === selected ? ' is-on' : ''}" type="button" role="option" aria-selected="${String(i === selected)}" data-index="${String(i)}"><span class="palette-icon">${r.icon}</span><span class="palette-label">${r.label}</span><span class="palette-hint">${r.hint}</span></button>`;
        })}`
      : html`<p class="palette-empty">Nada encontrado.</p>`,
  );
  list.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
}

function close() {
  overlay?.remove();
  overlay = null;
}

function choose(index, study = false) {
  const result = results[index];
  close();
  result?.open(study);
}

export function openPalette() {
  if (overlay) {
    overlay.querySelector('input').select();
    return;
  }
  overlay = document.createElement('div');
  overlay.className = 'palette';
  overlay.innerHTML = String(html`
    <div class="palette-box" role="dialog" aria-label="Buscar">
      <div class="palette-search">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
        <input type="search" placeholder="Buscar estudos, projetos, telas e ações…" aria-label="Buscar" autocomplete="off" spellcheck="false" />
      </div>
      <div class="palette-list" role="listbox"></div>
      <footer class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> escolher</span><span><kbd>↵</kbd> abrir</span><span><kbd>⇧</kbd><kbd>↵</kbd> estudar</span><span><kbd>Esc</kbd> fechar</span></footer>
    </div>`);
  document.body.append(overlay);
  const input = overlay.querySelector('input');
  const update = () => {
    results = search(input.value);
    selected = 0;
    draw();
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      draw();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(selected, event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener('click', (event) => {
    const item = event.target.closest('[data-index]');
    if (item) choose(Number(item.dataset.index), event.shiftKey);
  });
  overlay.addEventListener('mousemove', (event) => {
    const item = event.target.closest('[data-index]');
    if (item && Number(item.dataset.index) !== selected) {
      selected = Number(item.dataset.index);
      for (const el of overlay.querySelectorAll('.palette-item')) el.classList.toggle('is-on', el === item);
    }
  });
  update();
  input.focus();
}

export function initPalette() {
  document.getElementById('open-palette').addEventListener('click', openPalette);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (overlay) close();
      else openPalette();
    }
  });
}
