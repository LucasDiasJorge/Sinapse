import { html } from '../lib/dom.js';
import { normalizeText } from '../lib/util.js';
import { typeById } from '../lib/taxonomy.js';
import * as store from './store.js';

export function toast(message, { type = 'info', action = null, actions = null, timeout = 4500 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const text = document.createElement('span');
  text.className = 'grow';
  text.textContent = message;
  el.append(text);
  for (const each of [...(actions || []), ...(action ? [action] : [])]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm';
    button.textContent = each.label;
    button.addEventListener('click', () => {
      el.remove();
      each.onClick();
    });
    el.append(button);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-btn';
  close.textContent = '×';
  close.title = 'Fechar';
  close.addEventListener('click', () => el.remove());
  el.append(close);
  box.append(el);
  if (timeout) setTimeout(() => el.remove(), timeout);
  return el;
}

/**
 * Abre o <dialog> compartilhado. actions: [{ label, value, primary, danger, collect(dialog) }].
 * Resolve com o value (ou o retorno de collect) da ação clicada; null ao fechar/cancelar.
 */
let activeDialog = null;

export function openDialog({ title, body = '', actions = [{ label: 'Fechar', value: null }], wide = false, onOpen } = {}) {
  const dialog = document.getElementById('dialog');
  // Um diálogo novo substitui o aberto: o anterior resolve como cancelado.
  if (activeDialog) {
    dialog.removeEventListener('close', activeDialog.onClose);
    activeDialog.resolve(null);
    activeDialog = null;
  }
  if (dialog.open) dialog.close('__close');
  return new Promise((resolve) => {
    dialog.className = `dialog${wide ? ' dialog-wide' : ''}`;
    dialog.innerHTML = String(html`
      <form method="dialog" class="dialog-form">
        <header class="dialog-head">
          <h2>${title}</h2>
          <button class="icon-btn" type="button" data-close title="Fechar">×</button>
        </header>
        <div class="dialog-body">${body}</div>
        <footer class="dialog-foot">
          ${actions.map((a, i) => html`<button class="btn${a.primary ? ' btn-primary' : ''}${a.danger ? ' btn-danger' : ''}" type="submit" value="${String(i)}">${a.label}</button>`)}
        </footer>
      </form>`);
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close('__close'));
    dialog.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
        e.preventDefault();
        dialog.querySelector('.dialog-foot .btn-primary')?.click();
      }
    };
    const onClose = () => {
      // O "close" do diálogo substituído chega depois, com este já aberto: não é para nós.
      if (dialog.open) return;
      dialog.removeEventListener('close', onClose);
      activeDialog = null;
      const index = dialog.returnValue;
      const action = /^\d+$/.test(index) ? actions[Number(index)] : null;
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
    actions: [
      { label: 'Cancelar', value: false },
      { label: okLabel, value: true, primary: !danger, danger },
    ],
  });
  return result === true;
}

export function promptDialog({ title, label = '', value = '', placeholder = '', multiline = false, okLabel = 'OK', hint = '' }) {
  return openDialog({
    title,
    body: html`
      ${label ? html`<label class="field-label" for="dlg-input">${label}</label>` : ''}
      ${multiline
        ? html`<textarea id="dlg-input" rows="8" placeholder="${placeholder}">${value}</textarea>`
        : html`<input id="dlg-input" type="text" value="${value}" placeholder="${placeholder}" />`}
      ${hint ? html`<p class="small muted">${hint}</p>` : ''}`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: okLabel, primary: true, collect: (d) => d.querySelector('#dlg-input').value },
    ],
    onOpen: (d) => {
      const input = d.querySelector('#dlg-input');
      input.focus();
      if (!multiline) input.select();
    },
  });
}

/** Escolhe estudos da biblioteca (busca + múltipla seleção). Resolve com a lista de ids. */
export function pickItems({ title = 'Escolher estudos', exclude = new Set(), okLabel = 'Adicionar' } = {}) {
  const selected = new Set();
  const renderList = (dialog, query) => {
    const words = normalizeText(query).split(/\s+/).filter(Boolean);
    const items = store
      .allItems()
      .filter((it) => !exclude.has(it.id))
      .filter((it) => {
        const hay = normalizeText(`${it.title} ${it.subcategories.join(' ')} ${it.source.author} ${store.category(it.category).name}`);
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 150);
    dialog.querySelector('#pick-list').innerHTML = items.length
      ? String(html`${items.map((it) => {
          const cat = store.category(it.category);
          return html`<label class="pick-row">
            <input type="checkbox" value="${it.id}" ${selected.has(it.id) ? 'checked' : ''} />
            <span>${typeById(it.type).icon}</span>
            <span class="grow ellipsis" title="${it.title}">${it.title}</span>
            <span class="chip chip-cat" style="--cat:${cat.color}">${cat.icon} ${cat.name}</span>
          </label>`;
        })}`)
      : '<p class="muted">Nenhum estudo encontrado.</p>';
  };
  return openDialog({
    title,
    wide: true,
    body: html`<input type="search" id="pick-q" placeholder="Buscar por título, subcategoria, autor ou categoria" /><div class="pick-list" id="pick-list"></div>`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: okLabel, primary: true, collect: () => [...selected] },
    ],
    onOpen: (dialog) => {
      const input = dialog.querySelector('#pick-q');
      input.addEventListener('input', () => renderList(dialog, input.value));
      dialog.querySelector('#pick-list').addEventListener('change', (e) => {
        if (e.target.type !== 'checkbox') return;
        if (e.target.checked) selected.add(e.target.value);
        else selected.delete(e.target.value);
      });
      renderList(dialog, '');
      input.focus();
    },
  });
}

/** Editor de chips (subcategorias). Chama onChange(lista) a cada alteração. */
export function chipsEditor(container, { values = [], suggestions = [], placeholder = 'Adicionar e Enter', onChange }) {
  let current = [...values];
  const listId = `dl-${Math.random().toString(36).slice(2)}`;
  const render = (focus = false) => {
    container.innerHTML = String(html`
      <div class="chip-input">
        ${current.map((v, i) => html`<span class="chip">${v}<button type="button" data-rm="${String(i)}" title="Remover">×</button></span>`)}
        <input type="text" list="${listId}" placeholder="${placeholder}" />
      </div>
      <datalist id="${listId}">${suggestions.map((s) => html`<option value="${s}"></option>`)}</datalist>`);
    const input = container.querySelector('input');
    if (focus) input.focus();
    const commit = () => {
      const value = input.value.trim().replace(/,$/, '');
      if (!value) return;
      if (!current.some((v) => normalizeText(v) === normalizeText(value))) {
        current = [...current, value];
        onChange?.(current);
      }
      render(true);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Backspace' && !input.value && current.length) {
        current = current.slice(0, -1);
        onChange?.(current);
        render(true);
      }
    });
    input.addEventListener('change', () => {
      if (suggestions.includes(input.value.trim())) commit();
    });
    for (const button of container.querySelectorAll('[data-rm]')) {
      button.addEventListener('click', () => {
        current = current.filter((_, i) => i !== Number(button.dataset.rm));
        onChange?.(current);
        render(true);
      });
    }
  };
  render();
  return { set: (values2) => ((current = [...values2]), render()) };
}
