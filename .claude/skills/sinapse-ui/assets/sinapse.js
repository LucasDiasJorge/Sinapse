// Sinapse UI — runtime mínimo, sem dependências (ES module).
// Entrega o que as telas da Sinapse usam: template HTML seguro, ícones, tema/fonte/cor de destaque, avisos (toast),
// diálogos, paleta Ctrl+K, roteador por hash, casca do app (barra lateral recolhível) e a cena animada das aulas.
//
//   <script src="assets/theme-boot.js"></script>      ← no <head>, antes do CSS pintar (evita piscar no tema errado)
//   <script type="module"> import { html, toast, … } from './assets/sinapse.js'; </script>

/* ---------- html seguro ---------- */
export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class SafeHtml {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
export const raw = (value) => new SafeHtml(String(value ?? ''));

function toHtml(value) {
  if (value == null || value === false || value === true) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(toHtml).join('');
  return escapeHtml(value);
}
/** Template que ESCAPA toda interpolação, exceto raw() e outro html``. Use sempre que montar HTML com dados. */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((chunk, i) => { out += chunk; if (i < values.length) out += toHtml(values[i]); });
  return new SafeHtml(out);
}
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const normalizeText = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/* ---------- ícones (linha, 24×24, herdam a cor do texto) ---------- */
export const ICONS = {
  home: '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
  library: '<path d="M4 4v16M9 4v16M14 6l4 14M4 4h5"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  graph: '<circle cx="12" cy="5" r="2"/><circle cx="5.5" cy="18" r="2"/><circle cx="18.5" cy="18" r="2"/><path d="M12 7v4.5m0 0-5.5 4.5m5.5-4.5 5.5 4.5"/>',
  map: '<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 7z"/><path d="M9 4v13M15 7v12.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2H10l2 2.5h6.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14-4.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.5L20 15M20 20v-5h-5"/>',
  sound: '<path d="M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  forward: '<path d="m9 5 7 7-7 7"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  star: '<path d="m12 3.5 2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.8l6-.8z"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 13h9.4l.8-13M10 11v6M14 11v6"/>',
  sparkle: '<path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9z"/><path d="M19 4v3M17.5 5.5h3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/>',
  upload: '<path d="M12 16V5m0 0-4 4m4-4 4 4M5 19h14"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 4 3 19.5h18z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
};
/** SVG pronto: icon('home') → <svg class="icon">…</svg>. Devolve SafeHtml (pode ir direto em html``). */
export const icon = (name, cls = '') => raw(`<svg class="icon${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`);

/* ---------- tema, fonte, cor de destaque, fundo ---------- */
// As chaves são as mesmas do assets/theme-boot.js (que pinta tudo no primeiro quadro, antes do CSS).
const KEY = { theme: 'sinapse:theme', font: 'sinapse:font', accent: 'sinapse:accent', backdrop: 'sinapse:backdrop' };
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem localStorage: vale só até recarregar */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* idem */ } },
};

/** 'dark' | 'light' | 'sepia' | 'system'. save: false aplica só nesta abertura (sem lembrar). A sépia é o claro com data-tone="sepia". */
export function applyTheme(theme = 'dark', { save = true } = {}) {
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  const root = document.documentElement;
  root.dataset.theme = resolved === 'light' || resolved === 'sepia' ? 'light' : 'dark';
  if (resolved === 'sepia') root.dataset.tone = 'sepia';
  else delete root.dataset.tone;
  if (save) store.set(KEY.theme, theme);
  const accent = store.get(KEY.accent);
  if (accent) applyAccent(JSON.parse(accent).base, { save: false });
}
/** As fontes do kit: 'opendyslexic' (padrão), 'atkinson' (Atkinson Hyperlegible), 'lexend', 'literata' (serifada) e 'system'. */
export const FONTS = ['opendyslexic', 'atkinson', 'lexend', 'literata', 'system'];
export const fontOf = (font) => (FONTS.includes(font) ? font : 'opendyslexic');
export function applyFont(font = 'opendyslexic') {
  document.documentElement.dataset.font = fontOf(font);
  store.set(KEY.font, fontOf(font));
}
/** true liga o fundo translúcido (degradê da cor de destaque sob uma camada do tema). */
export function applyBackdrop(on = true) {
  if (on) document.documentElement.dataset.backdrop = 'mica';
  else delete document.documentElement.dataset.backdrop;
  store.set(KEY.backdrop, on ? 'mica' : 'solid');
}

const hexOk = (v) => /^#[0-9a-f]{6}$/i.test(String(v));
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contraste WCAG entre duas cores #rrggbb (1 a 21). */
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const mix = (a, b, t) => toHex(channels(a).map((c, i) => c + (channels(b)[i] - c) * t));
/** Paleta de 7 tons (do mais claro ao mais escuro) a partir de uma cor: a escolhida fica no meio (índice 3). */
export const paletteFrom = (accent) => [0.6, 0.4, 0.2].map((t) => mix(accent, '#ffffff', t)).concat(accent, [0.15, 0.4, 0.65].map((t) => mix(accent, '#000000', t)));

/** Variáveis CSS do destaque para um tema: --accent preenche, --accent-ink é o tom legível como TEXTO (4,5:1 com o fundo). */
export function accentVars(base, mode) {
  const palette = paletteFrom(base);
  const dark = mode === 'dark';
  const bg = dark ? '#1c1c1e' : mode === 'sepia' ? '#f2e8d0' : '#ffffff';
  const toward = dark ? -1 : 1;
  let fill = 3;
  while (dark && fill > 0 && contrast(palette[fill], bg) < 2.5) fill--;
  let ink = 3;
  while (contrast(palette[ink], bg) < 4.5 && palette[ink + toward]) ink += toward;
  const white = contrast('#ffffff', palette[fill]);
  return {
    '--accent': palette[fill],
    '--accent-strong': palette[fill + toward] ?? palette[fill],
    '--accent-ink': palette[ink],
    '--accent-2': dark ? palette[1] : palette[5],
    '--on-accent': white >= 4.5 || white >= contrast('#000000', palette[fill]) ? '#ffffff' : '#000000',
  };
}
/** Troca a cor de destaque (#rrggbb); null volta ao azul padrão. Recalcula os tons para os dois temas. */
export function applyAccent(base, { save = true } = {}) {
  const root = document.documentElement;
  const names = ['--accent', '--accent-strong', '--accent-ink', '--accent-2', '--on-accent'];
  if (!hexOk(base)) {
    names.forEach((n) => root.style.removeProperty(n));
    if (save) store.del(KEY.accent);
    return;
  }
  const mode = root.dataset.tone === 'sepia' ? 'sepia' : root.dataset.theme === 'light' ? 'light' : 'dark';
  for (const [name, value] of Object.entries(accentVars(base.toLowerCase(), mode))) root.style.setProperty(name, value);
  if (save) store.set(KEY.accent, JSON.stringify({ base: base.toLowerCase(), vars: { dark: accentVars(base.toLowerCase(), 'dark'), light: accentVars(base.toLowerCase(), 'light'), sepia: accentVars(base.toLowerCase(), 'sepia') } }));
}
/** Aplica o que ficou guardado (ou os padrões). Chame uma vez ao abrir. ?theme=light|sepia e ?font=atkinson|lexend|literata|system valem só para a abertura. */
export function initAppearance({ theme = 'dark' } = {}) {
  const query = new URLSearchParams(location.search);
  if (query.get('theme')) applyTheme(query.get('theme'), { save: false });
  else applyTheme(store.get(KEY.theme) || theme);
  if (query.get('font')) document.documentElement.dataset.font = fontOf(query.get('font'));
  else applyFont(store.get(KEY.font) || 'opendyslexic');
  if (store.get(KEY.backdrop) === 'mica') applyBackdrop(true);
}

/* ---------- avisos (toast) ---------- */
function ensure(id, tag = 'div', className = '') {
  let node = document.getElementById(id);
  if (!node) { node = document.createElement(tag); node.id = id; if (className) node.className = className; document.body.append(node); }
  return node;
}
/** toast('Salvo', { type: 'ok' | 'error' | 'info', action: { label, onClick }, timeout: 4500 }). */
export function toast(message, { type = 'info', action = null, actions = null, timeout = 4500 } = {}) {
  const box = ensure('toasts', 'div', 'toasts');
  box.setAttribute('aria-live', 'polite');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const text = document.createElement('span');
  text.className = 'grow';
  text.textContent = message;
  el.append(text);
  for (const each of [...(actions || []), ...(action ? [action] : [])]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-sm'; b.textContent = each.label;
    b.addEventListener('click', () => { el.remove(); each.onClick?.(); });
    el.append(b);
  }
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'icon-btn'; close.textContent = '×'; close.title = 'Fechar';
  close.addEventListener('click', () => el.remove());
  el.append(close);
  box.append(el);
  if (timeout) setTimeout(() => el.remove(), timeout);
  return el;
}

/* ---------- diálogos ---------- */
let activeDialog = null;
/**
 * openDialog({ title, body, actions: [{ label, value, primary, danger, collect(dialog) }], wide, onOpen }) → Promise.
 * Resolve com o value (ou o retorno de collect) da ação clicada; null ao fechar/cancelar. Um diálogo novo cancela o aberto.
 */
export function openDialog({ title, body = '', actions = [{ label: 'Fechar', value: null }], wide = false, onOpen } = {}) {
  const dialog = ensure('dialog', 'dialog', 'dialog');
  if (activeDialog) { dialog.removeEventListener('close', activeDialog.onClose); activeDialog.resolve(null); activeDialog = null; }
  if (dialog.open) dialog.close('__close');
  return new Promise((resolve) => {
    dialog.className = `dialog${wide ? ' dialog-wide' : ''}`;
    dialog.innerHTML = String(html`
      <form method="dialog" class="dialog-form">
        <header class="dialog-head"><h2>${title}</h2><button class="icon-btn" type="button" data-close title="Fechar">×</button></header>
        <div class="dialog-body">${body}</div>
        <footer class="dialog-foot">
          ${actions.map((a, i) => html`<button class="btn${a.primary ? ' btn-primary' : ''}${a.danger ? ' btn-danger' : ''}" type="submit" value="${String(i)}">${a.label}</button>`)}
        </footer>
      </form>`);
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close('__close'));
    dialog.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); dialog.querySelector('.dialog-foot .btn-primary')?.click(); }
    };
    const onClose = () => {
      if (dialog.open) return;
      dialog.removeEventListener('close', onClose);
      activeDialog = null;
      const action = /^\d+$/.test(dialog.returnValue) ? actions[Number(dialog.returnValue)] : null;
      resolve(action ? (action.collect ? action.collect(dialog) : action.value) : null);
    };
    activeDialog = { resolve, onClose };
    dialog.addEventListener('close', onClose);
    dialog.returnValue = '';
    dialog.showModal();
    onOpen?.(dialog);
  });
}
export async function confirmDialog(message, { title = 'Confirmar', okLabel = 'Confirmar', danger = false } = {}) {
  const result = await openDialog({
    title,
    body: html`<p class="dialog-text">${message}</p>`,
    actions: [{ label: 'Cancelar', value: false }, { label: okLabel, value: true, primary: !danger, danger }],
  });
  return result === true;
}
export function promptDialog({ title, label = '', value = '', placeholder = '', multiline = false, okLabel = 'OK', hint = '' }) {
  return openDialog({
    title,
    body: html`
      ${label ? html`<label class="field-label" for="dlg-input">${label}</label>` : ''}
      ${multiline ? html`<textarea id="dlg-input" rows="8" placeholder="${placeholder}">${value}</textarea>` : html`<input id="dlg-input" type="text" value="${value}" placeholder="${placeholder}" />`}
      ${hint ? html`<p class="small muted">${hint}</p>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: okLabel, primary: true, collect: (d) => d.querySelector('#dlg-input').value }],
    onOpen: (d) => { const i = d.querySelector('#dlg-input'); i.focus(); if (!multiline) i.select(); },
  });
}

/* ---------- paleta de comandos (Ctrl+K) ---------- */
/**
 * openPalette({ commands: [{ label, icon?: 'home' | '📌', hint?, group?, run() }], placeholder }).
 * ↑ ↓ navegam, Enter executa, Esc fecha. Filtra sem acento e sem diferenciar maiúsculas.
 */
export function openPalette({ commands = [], placeholder = 'Buscar telas e ações…' } = {}) {
  if (document.querySelector('.palette')) return;
  const root = document.createElement('div');
  root.className = 'palette';
  root.innerHTML = String(html`
    <div class="palette-box" role="dialog" aria-label="Busca rápida">
      <div class="palette-search">${icon('search')}<input type="text" placeholder="${placeholder}" aria-label="Buscar" autocomplete="off" /></div>
      <div class="palette-list" role="listbox"></div>
      <div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> navegar</span><span><kbd>Enter</kbd> abrir</span><span><kbd>Esc</kbd> fechar</span></div>
    </div>`);
  document.body.append(root);
  const input = root.querySelector('input');
  const list = root.querySelector('.palette-list');
  let shown = [];
  let index = 0;
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); };
  const run = (command) => { close(); command?.run?.(); };
  const draw = () => {
    const words = normalizeText(input.value).split(/\s+/).filter(Boolean);
    shown = commands.filter((c) => words.every((w) => normalizeText(`${c.label} ${c.hint || ''} ${c.group || ''}`).includes(w)));
    index = Math.min(index, Math.max(0, shown.length - 1));
    let lastGroup = null;
    list.innerHTML = shown.length
      ? String(html`${shown.map((c, i) => {
          const header = c.group && c.group !== lastGroup ? html`<div class="palette-group">${c.group}</div>` : '';
          lastGroup = c.group || lastGroup;
          const glyph = c.icon && ICONS[c.icon] ? icon(c.icon) : c.icon || '';
          return html`${header}<button type="button" class="palette-item${i === index ? ' is-on' : ''}" role="option" data-i="${String(i)}"><span class="palette-icon">${glyph}</span><span class="palette-label">${c.label}</span>${c.hint ? html`<span class="palette-hint">${c.hint}</span>` : ''}</button>`;
        })}`)
      : '<p class="palette-empty">Nada encontrado.</p>';
    list.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(shown.length - 1, index + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[index]); }
  };
  document.addEventListener('keydown', onKey, true);
  input.addEventListener('input', () => { index = 0; draw(); });
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) run(shown[Number(b.dataset.i)]); });
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  draw();
  input.focus();
}

/* ---------- roteador por hash ---------- */
/**
 * createRouter(view, { '/painel': (view, params) => …, '/aula/:id': … }, { notFound, onRoute }) → { start(), go(path) }.
 * Marca .is-on no item da barra lateral cujo data-route é o primeiro segmento do caminho.
 */
export function createRouter(view, routes, { notFound = () => {}, onRoute } = {}) {
  const compiled = Object.entries(routes).map(([pattern, render]) => ({
    keys: [...pattern.matchAll(/:(\w+)/g)].map((m) => m[1]),
    regex: new RegExp(`^${pattern.replace(/:(\w+)/g, '([^/]+)')}$`),
    render,
  }));
  const resolve = () => {
    const path = decodeURIComponent((location.hash || '#/').slice(1)) || '/';
    for (const route of compiled) {
      const match = route.regex.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, match[i + 1]]));
      for (const a of $$('[data-route]')) a.classList.toggle('is-on', a.dataset.route === path.split('/')[1]);
      view.scrollTop = 0;
      route.render(view, params);
      onRoute?.(path);
      return;
    }
    notFound(view, path);
  };
  return { start() { addEventListener('hashchange', resolve); resolve(); }, go(path) { location.hash = `#${path}`; } };
}

/* ---------- casca do app ---------- */
/**
 * Liga a barra de título e a barra lateral: Ctrl+\ recolhe a barra (ela aparece por cima ao encostar na borda esquerda),
 * Ctrl+K abre a paleta, Alt+← / Alt+→ voltam e avançam. Espera os ids do templates/app-shell.html.
 */
export function initShell({ commands = [], placeholder } = {}) {
  document.documentElement.classList.add('is-app');
  const layout = $('#layout');
  const sidebarButton = $('#toggle-sidebar');
  const setCollapsed = (collapsed) => {
    layout.classList.toggle('is-collapsed', collapsed);
    layout.classList.remove('is-peek');
    sidebarButton?.classList.toggle('is-on', !collapsed);
    sidebarButton?.setAttribute('aria-pressed', String(!collapsed));
  };
  const palette = () => openPalette({ commands, placeholder });
  // Janela estreita (< 760 px): a barra é sempre uma gaveta; o botão abre e fecha (is-peek) em vez de recolher.
  const narrow = matchMedia('(max-width: 760px)');
  const toggleSidebar = () => (narrow.matches ? layout.classList.toggle('is-peek') : setCollapsed(!layout.classList.contains('is-collapsed')));
  sidebarButton?.addEventListener('click', toggleSidebar);
  $('#sidebar')?.addEventListener('click', (e) => { if (narrow.matches && e.target.closest('a')) layout.classList.remove('is-peek'); });
  $('#open-palette')?.addEventListener('click', palette);
  $('#nav-back')?.addEventListener('click', () => history.back());
  $('#nav-forward')?.addEventListener('click', () => history.forward());
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSidebar(); }
  });
  layout.addEventListener('mousemove', (e) => {
    if (!layout.classList.contains('is-collapsed')) return;
    if (e.clientX < 6) layout.classList.add('is-peek');
    else if (e.clientX > 260) layout.classList.remove('is-peek');
  });
  return { setCollapsed, palette };
}

/* ==========================================================================
   Cena animada das aulas (diagrama SVG): nós, ligações e pedidos (pontinhos) que mudam de passo em passo.
   createScene(host, { motion }) → { update(scene, { instant }), destroy() }. Formato da cena: ver reference/scene-and-lessons.md
   ========================================================================== */
const NS = 'http://www.w3.org/2000/svg';
export const STAGE = { w: 760, h: 400 };       // as cenas são escritas neste palco…
const VIEW = { w: 900, h: 420 };               // …e desenhadas num mais largo, para sobrar espaço entre os nós
const toView = (x, y) => ({ x: (x * VIEW.w) / STAGE.w, y: y + (VIEW.h - STAGE.h) / 2 });
const NODE = { w: 132, h: 54 };
const MAX_NODE_W = 224;
const TEXT_X = 44;
const TWEEN_MS = 520;
const FADE_MS = 320;

const SCENE_ICONS = {
  user: ICONS.user,
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17.5h2"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="1.6"/><rect x="4" y="13" width="16" height="7" rx="1.6"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>',
  cache: ICONS.bolt,
  queue: '<rect x="3" y="7" width="4.2" height="10" rx="1"/><rect x="9.9" y="7" width="4.2" height="10" rx="1"/><rect x="16.8" y="7" width="4.2" height="10" rx="1"/>',
  lb: '<circle cx="5" cy="12" r="2.2"/><path d="M7.2 12H11m0 0 7-6m-7 6h8m-8 0 7 6"/><path d="M16 5.5h2.5V8M17 12h2M16 18.5h2.5V16"/>',
  worker: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  service: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>',
  cdn: ICONS.globe,
  table: '<rect x="3.5" y="5" width="17" height="14" rx="1.6"/><path d="M3.5 10h17M3.5 14.5h17M9.5 10v9"/>',
  index: ICONS.graph,
  box: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/>',
  mail: '<rect x="3.5" y="6" width="17" height="12" rx="1.6"/><path d="m4 7 8 6 8-6"/>',
  disk: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M7 14h.01M10.5 14h6"/>',
};
const DOWN = '<path class="cs-x" d="M5 5l14 14M19 5 5 19"/>';
const svgEl = (name, attrs = {}) => { const n = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
let sceneCount = 0;

function edgePoint(node, dx, dy, gap = 5) {
  const hw = node.w / 2 + gap, hh = node.h / 2 + gap;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: node.x + dx * t, y: node.y + dy * t };
}
function linkGeometry(a, b, bend = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const control = { x: (a.x + b.x) / 2 + (dy / len) * bend, y: (a.y + b.y) / 2 - (dx / len) * bend };
  const s = edgePoint(a, control.x - a.x, control.y - a.y);
  const e = edgePoint(b, control.x - b.x, control.y - b.y);
  if (!bend) return { d: `M${s.x.toFixed(1)} ${s.y.toFixed(1)}L${e.x.toFixed(1)} ${e.y.toFixed(1)}`, mid: { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 } };
  const mid = { x: 0.25 * s.x + 0.5 * control.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * control.y + 0.25 * e.y };
  return { d: `M${s.x.toFixed(1)} ${s.y.toFixed(1)}Q${control.x.toFixed(1)} ${control.y.toFixed(1)} ${e.x.toFixed(1)} ${e.y.toFixed(1)}`, mid };
}
const nodeClass = (n) => ['cs-node', `kind-${n.kind}`, n.tone && `tone-${n.tone}`, n.down && 'is-down', n.dim && 'is-dim', n.hot && 'is-hot'].filter(Boolean).join(' ');
function nodeInner(node, w, h) {
  const load = Math.max(0, Math.min(1, Number(node.load) || 0));
  const labelY = node.sub ? h / 2 - 3 : h / 2 + 4;
  const loadTone = load >= 0.9 ? 'danger' : load >= 0.7 ? 'warn' : 'ok';
  return `
    ${node.hot ? `<rect class="cs-hot-ring" x="-4" y="-4" width="${w + 8}" height="${h + 8}" rx="15"/>` : ''}
    <rect class="cs-box" width="${w}" height="${h}" rx="12"/>
    <g class="cs-icon" transform="translate(12 ${h / 2 - 12})">${SCENE_ICONS[node.kind] || SCENE_ICONS.box}${node.down ? DOWN : ''}</g>
    <text class="cs-label" x="${TEXT_X}" y="${labelY}">${escapeHtml(node.label || '')}</text>
    ${node.sub ? `<text class="cs-sub" x="${TEXT_X}" y="${h / 2 + 13}">${escapeHtml(node.sub)}</text>` : ''}
    ${'load' in node ? `<rect class="cs-load-bg" x="12" y="${h - 7}" width="${w - 24}" height="3" rx="1.5"/><rect class="cs-load tone-${loadTone}" x="12" y="${h - 7}" width="${((w - 24) * load).toFixed(1)}" height="3" rx="1.5"/>` : ''}
    ${node.badge ? `<g class="cs-badge" transform="translate(${w - 6} -9)"><rect height="18" rx="9"/><text y="12.5">${escapeHtml(node.badge)}</text></g>` : ''}`;
}
function fitNode(state) {
  const measure = () => [...state.group.querySelectorAll('.cs-label, .cs-sub')].map((text) => ({ text, width: text.getComputedTextLength() }));
  const need = Math.ceil(Math.max(0, ...measure().map((m) => m.width))) + TEXT_X + 14;
  const w = Math.max(state.baseW, Math.min(MAX_NODE_W, need));
  if (w !== state.w) { state.w = w; state.group.innerHTML = nodeInner(state.data, w, state.h); }
  const room = w - TEXT_X - 12;
  for (const { text, width } of measure()) if (width > room) { text.setAttribute('textLength', String(room)); text.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
  const badge = state.group.querySelector('.cs-badge');
  if (badge) {
    const t = badge.querySelector('text');
    const bw = Math.ceil(t.getComputedTextLength()) + 16;
    badge.querySelector('rect').setAttribute('x', String(-bw));
    badge.querySelector('rect').setAttribute('width', String(bw));
    t.setAttribute('x', String(-bw + 8));
  }
}

export function createScene(host, { motion = true, label = '' } = {}) {
  const prefix = `cs${++sceneCount}`;
  const svg = svgEl('svg', { class: 'cs-svg', viewBox: `0 0 ${VIEW.w} ${VIEW.h}`, role: 'img', 'aria-label': label });
  svg.innerHTML = `<defs><marker id="${prefix}-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 9 5 0 9z" class="cs-arrow"/></marker></defs>`;
  const linksLayer = svgEl('g', { class: 'cs-links' });
  const flowsLayer = svgEl('g', { class: 'cs-flows' });
  const nodesLayer = svgEl('g', { class: 'cs-nodes' });
  const labelsLayer = svgEl('g', { class: 'cs-link-labels' });
  svg.append(linksLayer, flowsLayer, nodesLayer, labelsLayer);
  host.replaceChildren(svg);

  const nodes = new Map();
  const links = new Map();
  let frame = 0;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  const place = (s) => s.group.setAttribute('transform', `translate(${(s.x - s.w / 2).toFixed(1)} ${(s.y - s.h / 2).toFixed(1)})`);
  const drawLinks = () => {
    for (const s of links.values()) {
      const a = nodes.get(s.data.from), b = nodes.get(s.data.to);
      if (!a || !b) continue;
      const g = linkGeometry(a, b, s.data.bend || 0);
      s.path.setAttribute('d', g.d);
      if (s.label) { s.label.setAttribute('x', g.mid.x.toFixed(1)); s.label.setAttribute('y', (g.mid.y - 7).toFixed(1)); }
    }
  };
  const fadeOut = (n) => { n.classList.add('is-leaving'); later(() => n.remove(), FADE_MS); };
  const fadeIn = (n) => { n.classList.add('is-entering'); requestAnimationFrame(() => requestAnimationFrame(() => n.classList.remove('is-entering'))); };

  function update(scene, { instant = false } = {}) {
    const animate = motion && !instant;
    cancelAnimationFrame(frame);
    const wanted = scene.nodes || {};
    for (const [id, s] of nodes) if (!wanted[id]) { nodes.delete(id); fadeOut(s.group); }
    for (const [id, data] of Object.entries(wanted)) {
      const w = data.w || NODE.w, h = data.h || NODE.h, at = toView(data.x, data.y);
      let s = nodes.get(id);
      if (!s) {
        const group = svgEl('g', { 'data-id': id });
        nodesLayer.append(group);
        s = { group, x: at.x, y: at.y, w, h };
        nodes.set(id, s);
        if (animate) fadeIn(group);
      }
      s.from = { x: s.x, y: s.y }; s.to = at; s.data = data; s.baseW = w; s.w = w; s.h = h;
      s.group.setAttribute('class', nodeClass(data));
      s.group.innerHTML = nodeInner(data, w, h);
      fitNode(s);
      place(s);
    }
    const wantedLinks = scene.links || {};
    const flowing = new Map();
    for (const f of scene.flows || []) flowing.set(f.link, { ...(flowing.get(f.link) || {}), [f.back ? 'back' : 'ahead']: true });
    for (const [id, s] of links) {
      const next = wantedLinks[id];
      if (next && next.from === s.data.from && next.to === s.data.to) continue;
      links.delete(id); fadeOut(s.path); if (s.label) fadeOut(s.label);
    }
    for (const [id, data] of Object.entries(wantedLinks)) {
      let s = links.get(id);
      if (!s) {
        const path = svgEl('path', { id: `${prefix}-l-${id}` });
        linksLayer.append(path);
        s = { path, label: null, data };
        links.set(id, s);
        if (animate) fadeIn(path);
      }
      s.data = data;
      s.path.setAttribute('class', ['cs-link', data.style && `is-${data.style}`].filter(Boolean).join(' '));
      const arrows = !motion ? flowing.get(id) : null;
      if (arrows?.ahead) s.path.setAttribute('marker-end', `url(#${prefix}-arrow)`); else s.path.removeAttribute('marker-end');
      if (arrows?.back) s.path.setAttribute('marker-start', `url(#${prefix}-arrow)`); else s.path.removeAttribute('marker-start');
      if (data.label) {
        if (!s.label) { s.label = svgEl('text', { class: 'cs-link-label' }); labelsLayer.append(s.label); }
        s.label.textContent = data.label;
      } else if (s.label) { s.label.remove(); s.label = null; }
    }
    flowsLayer.replaceChildren();
    if (motion) {
      for (const flow of scene.flows || []) {
        if (!wantedLinks[flow.link]) continue;
        const count = Math.max(1, Math.min(12, flow.n || 2));
        const dur = flow.dur || 1.8;
        for (let i = 0; i < count; i++) {
          const dot = svgEl('circle', { r: '4', class: `cs-dot tone-${flow.tone || 'accent'}` });
          const move = svgEl('animateMotion', { dur: `${dur}s`, repeatCount: 'indefinite', begin: `${(-(i * dur) / count).toFixed(2)}s`, calcMode: 'linear', ...(flow.back ? { keyPoints: '1;0', keyTimes: '0;1' } : {}) });
          move.append(svgEl('mpath', { href: `#${prefix}-l-${flow.link}` }));
          dot.append(move);
          flowsLayer.append(dot);
        }
      }
    }
    const moving = [...nodes.values()].filter((s) => s.from.x !== s.to.x || s.from.y !== s.to.y);
    if (!animate || !moving.length) {
      for (const s of nodes.values()) Object.assign(s, s.to);
      for (const s of nodes.values()) place(s);
      drawLinks();
      return;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = ease(Math.min(1, (now - start) / TWEEN_MS));
      for (const s of moving) { s.x = lerp(s.from.x, s.to.x, t); s.y = lerp(s.from.y, s.to.y, t); place(s); }
      drawLinks();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    drawLinks();
    frame = requestAnimationFrame(tick);
  }

  // A fonte (OpenDyslexic é larga) pode terminar de carregar depois do primeiro desenho: mede tudo de novo.
  const refit = () => { for (const s of nodes.values()) { s.w = s.baseW; s.group.innerHTML = nodeInner(s.data, s.w, s.h); fitNode(s); place(s); } drawLinks(); };
  document.fonts?.ready.then(() => svg.isConnected && refit());
  document.fonts?.addEventListener('loadingdone', refit);

  return {
    update,
    destroy() { cancelAnimationFrame(frame); for (const t of timers) clearTimeout(t); document.fonts?.removeEventListener('loadingdone', refit); svg.remove(); },
  };
}
