// A barra de título da tela principal, no jeito da do VS Code: o ícone e os menus (Arquivo, Exibir, Ir e Ajuda) à
// esquerda; no meio, voltar, avançar e a busca, que faz as vezes da central de comandos do VS Code (abre o Ctrl+K); à
// direita, os botões que mostram e escondem a barra lateral e o navegador ao lado. Com a janela do app encaixada na
// tela, window-frame.js põe minimizar, restaurar e fechar no fim da barra e cuida de arrastá-la. Os menus funcionam
// como os do VS Code: um clique abre; com um aberto, passar o mouse sobre outro troca; ↑↓ escolhem a opção, ←→ trocam
// de menu, Enter escolhe e Esc fecha. Na leitura da aba Estudar (modo imersivo), a barra some.
import { html } from '../lib/dom.js';
import { toggleSidebar } from './shell.js';
import { dock } from './web-dock.js';

const CHECK = '\uE73E';

let menus = [];
// O menu aberto: { index, el }.
let current = null;

const menubar = () => document.getElementById('menubar');
const menuButtons = () => [...menubar().querySelectorAll('[data-menu]')];

// O histórico da própria Sinapse (a Navigation API só conta as páginas da extensão nesta janela).
export const canGoBack = () => globalThis.navigation?.canGoBack ?? true;
export const canGoForward = () => globalThis.navigation?.canGoForward ?? true;

function itemHtml(item, index) {
  if (item === '-') return html`<div class="tb-sep" role="separator"></div>`;
  const checkable = typeof item.checked === 'function';
  const on = checkable && item.checked();
  const off = typeof item.disabled === 'function' && item.disabled();
  return html`<button class="menu-item" type="button" role="${checkable ? 'menuitemcheckbox' : 'menuitem'}" ${checkable ? html`aria-checked="${String(on)}"` : ''} tabindex="-1" data-item="${String(index)}" ${off ? 'disabled' : ''}><span class="tb-check" aria-hidden="true">${on ? CHECK : ''}</span><span class="tb-label">${item.label}</span>${item.keys ? html`<span class="tb-keys">${item.keys}</span>` : ''}</button>`;
}

function close({ focusButton = false } = {}) {
  if (!current) return;
  const { index, el } = current;
  current = null;
  el.remove();
  const button = menuButtons()[index];
  button?.setAttribute('aria-expanded', 'false');
  if (focusButton) button?.focus();
}

const enabledItems = () => [...(current?.el.querySelectorAll('.menu-item:not(:disabled)') || [])];

/** Leva o foco à opção seguinte (step 1) ou anterior (-1), dando a volta; fora das opções, à primeira ou à última. */
function moveFocus(step) {
  const items = enabledItems();
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
}

function run(item) {
  close();
  Promise.resolve()
    .then(() => item.run())
    .catch((error) => console.error('Sinapse: opção do menu', error));
}

/** Abre o menu index embaixo do nome dele; focus: 1 leva o foco à primeira opção, -1 à última (pelo teclado). */
function open(index, { focus = 0 } = {}) {
  if (current?.index !== index) {
    close();
    const menu = menus[index];
    const button = menuButtons()[index];
    const el = document.createElement('div');
    el.className = 'menu-list tb-menu';
    el.tabIndex = -1;
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', menu.label);
    el.innerHTML = String(html`${menu.items.map(itemHtml)}`);
    const top = Math.round(document.getElementById('titlebar').getBoundingClientRect().bottom);
    const left = Math.round(button.getBoundingClientRect().left);
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, maxHeight: `${innerHeight - top - 8}px` });
    document.body.append(el);
    // Não passa da borda direita da janela.
    const overflow = el.getBoundingClientRect().right - (innerWidth - 8);
    if (overflow > 0) el.style.left = `${Math.max(8, left - overflow)}px`;
    el.addEventListener('click', (event) => {
      const target = event.target.closest('[data-item]');
      if (target && !target.disabled) run(menu.items[Number(target.dataset.item)]);
    });
    // A opção sob o mouse fica marcada (e o teclado continua dela); fora do menu, nenhuma.
    el.addEventListener('mousemove', (event) => {
      const target = event.target.closest('.menu-item:not(:disabled)');
      if (target && target !== document.activeElement) target.focus({ preventScroll: true });
    });
    el.addEventListener('mouseleave', () => el.focus({ preventScroll: true }));
    el.addEventListener('keydown', (event) => {
      const { key } = event;
      if (key === 'ArrowDown' || key === 'ArrowUp') moveFocus(key === 'ArrowDown' ? 1 : -1);
      else if (key === 'Home' || key === 'End') enabledItems().at(key === 'Home' ? 0 : -1)?.focus();
      else if (key === 'ArrowLeft' || key === 'ArrowRight') open((index + (key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length, { focus: 1 });
      else if (key === 'Escape') close({ focusButton: true });
      else if (key === 'Tab') close({ focusButton: true });
      else {
        // Um atalho (Ctrl+K, Ctrl+,…) fecha o menu e segue para quem o trata.
        if (event.ctrlKey || event.metaKey || event.altKey) close();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    });
    button.setAttribute('aria-expanded', 'true');
    current = { index, el };
    el.focus({ preventScroll: true });
  }
  if (focus) moveFocus(focus);
}

function initMenubar() {
  const bar = menubar();
  bar.innerHTML = String(html`${menus.map((menu, i) => html`<button class="menubar-item" type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-menu="${String(i)}">${menu.label}</button>`)}`);
  bar.addEventListener('click', (event) => {
    const button = event.target.closest('[data-menu]');
    if (!button) return;
    const index = Number(button.dataset.menu);
    // Pelo teclado (Enter ou espaço), o foco já vai para a primeira opção.
    if (current?.index === index) close();
    else open(index, { focus: event.detail === 0 ? 1 : 0 });
  });
  // Com um menu aberto, passar o mouse sobre outro nome troca de menu.
  bar.addEventListener('mouseover', (event) => {
    const button = event.target.closest('[data-menu]');
    if (button && current && current.index !== Number(button.dataset.menu)) open(Number(button.dataset.menu));
  });
  bar.addEventListener('keydown', (event) => {
    const button = event.target.closest('[data-menu]');
    if (!button) return;
    const index = Number(button.dataset.menu);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') open(index, { focus: event.key === 'ArrowDown' ? 1 : -1 });
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') menuButtons()[(index + (event.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length].focus();
    else return;
    event.preventDefault();
  });
  // Fecha ao clicar fora, ao trocar de programa (ou clicar no navegador ao lado), ao mudar o tamanho e ao trocar de tela.
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (current && !current.el.contains(event.target) && !bar.contains(event.target)) close();
    },
    true,
  );
  for (const name of ['blur', 'resize', 'hashchange']) addEventListener(name, () => close());
}

function initHistoryButtons() {
  const back = document.getElementById('nav-back');
  const forward = document.getElementById('nav-forward');
  const draw = () => {
    back.disabled = !canGoBack();
    forward.disabled = !canGoForward();
  };
  back.addEventListener('click', () => history.back());
  forward.addEventListener('click', () => history.forward());
  globalThis.navigation?.addEventListener('currententrychange', draw);
  addEventListener('hashchange', draw);
  draw();
}

/** Os botões de layout acompanham a barra lateral e o navegador ao lado, mudados daqui, do teclado ou de outra tela. */
function initLayoutButtons() {
  const layout = document.getElementById('layout');
  const sidebar = document.getElementById('toggle-sidebar');
  const web = document.getElementById('toggle-web');
  sidebar.addEventListener('click', () => toggleSidebar());
  web.addEventListener('click', () => dock().toggle());
  const draw = () => {
    for (const [button, on] of [
      [sidebar, !layout.classList.contains('is-collapsed')],
      [web, layout.classList.contains('has-web')],
    ]) {
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
    }
  };
  new MutationObserver(draw).observe(layout, { attributes: true, attributeFilter: ['class'] });
  draw();
}

/**
 * Liga a barra de título. list: os menus, [{ label, items }]; cada opção é '-' (separador) ou { label, keys?, run,
 * checked?, disabled? }, com keys o atalho mostrado à direita e checked/disabled funções lidas ao abrir o menu.
 */
export function initTitleBar({ menus: list }) {
  menus = list;
  initMenubar();
  initHistoryButtons();
  initLayoutButtons();
}
