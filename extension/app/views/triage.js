import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { categoryChip, emptyState } from '../components.js';
import { needsTriage, withStatus } from '../../lib/insights.js';
import { typeById } from '../../lib/taxonomy.js';
import { faviconUrl, formatMinutes, hostOf, relativeTime, truncate, isHttpUrl } from '../../lib/util.js';
import { toast } from '../ui.js';

const KEYS = { i: 'important', l: 'later', enter: 'now', d: 'discard', arrowright: 'skip' };

export function render(view) {
  const queue = store
    .allItems()
    .filter(needsTriage)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((it) => it.id);
  let position = 0;
  let organized = 0;

  const current = () => {
    while (position < queue.length) {
      const it = store.getItem(queue[position]);
      if (it && needsTriage(it)) return it;
      position++;
    }
    return null;
  };

  const draw = () => {
    const it = current();
    if (!it) {
      view.innerHTML = String(html`
        <div class="page triage">
          ${emptyState({
            icon: '🎉',
            title: organized ? `Triagem concluída: ${organized} item(ns) organizado(s)` : 'Nada para triar',
            text: organized ? 'Agora escolha um item importante e comece um foco curto.' : 'Tudo o que você salvou já foi organizado.',
            actions: html`<a class="btn btn-primary" href="#/painel">Ir para o painel</a><a class="btn" href="#/biblioteca?important=1">Ver importantes</a>`,
          })}
        </div>`);
      return;
    }
    const type = typeById(it.type);
    const pct = Math.round((position / Math.max(1, queue.length)) * 100);
    view.innerHTML = String(html`
      <div class="page triage">
        <header class="page-head">
          <div>
            <h1>🧹 Triagem</h1>
            <p class="muted">Decida rápido. O que não te empolga agora pode ir para "descartável" e continua salvo se mudar de ideia.</p>
          </div>
          <span class="muted">${String(position + 1)} de ${String(queue.length)}</span>
        </header>
        <div class="progress progress-lg"><span style="width:${String(pct)}%"></span></div>
        <article class="triage-card" data-item-id="${it.id}">
          <div class="triage-media">
            ${it.thumbnail
              ? html`<img src="${it.thumbnail}" data-fallback="${faviconUrl(it.url, 64)}" alt="" referrerpolicy="no-referrer" />`
              : isHttpUrl(it.url)
                ? html`<img class="triage-favicon" src="${faviconUrl(it.url, 64)}" alt="" />`
                : html`<span class="triage-type-icon">${type.icon}</span>`}
          </div>
          <div class="triage-body">
            <div class="row row-wrap small">
              ${categoryChip(it.category)}
              ${it.subcategories.map((s) => html`<span class="chip">${s}</span>`)}
            </div>
            <h2>${it.title}</h2>
            <p class="small muted">${type.icon} ${type.label}${it.estimatedMinutes ? ` · ${formatMinutes(it.estimatedMinutes)}` : ''} · ${it.source.author || it.source.siteName || hostOf(it.url)} · salvo ${relativeTime(it.createdAt)}</p>
            ${it.description ? html`<p class="triage-desc">${truncate(it.description, 420)}</p>` : ''}
            <div class="row small">
              <label for="t-cat">Área:</label>
              <select id="t-cat" class="select-sm">${store.state.meta.categories.map((c) => html`<option value="${c.id}" ${c.id === it.category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}</select>
              <span class="spacer"></span>
              ${isHttpUrl(it.url) ? html`<a href="${it.url}" target="_blank" rel="noopener noreferrer">↗ Espiar o original</a>` : ''}
            </div>
          </div>
        </article>
        <div class="triage-actions">
          <button class="btn triage-btn" type="button" data-t="important"><b>★ Importante</b><kbd>I</kbd></button>
          <button class="btn triage-btn" type="button" data-t="later"><b>⏳ Estudar depois</b><kbd>L</kbd></button>
          <button class="btn btn-primary triage-btn" type="button" data-t="now"><b>▶ Estudar agora</b><kbd>Enter</kbd></button>
          <button class="btn triage-btn" type="button" data-t="discard"><b>🗑 Descartável</b><kbd>D</kbd></button>
          <button class="btn btn-ghost triage-btn" type="button" data-t="skip"><b>→ Pular</b><kbd>→</kbd></button>
        </div>
      </div>`);
  };

  const act = async (action) => {
    const it = current();
    if (!it) return;
    if (action === 'skip') {
      position++;
      draw();
      return;
    }
    if (action === 'important') await store.updateItem(it.id, { important: true, triaged: true }, 'triage');
    else if (action === 'later') await store.updateItem(it.id, { triaged: true }, 'triage');
    else if (action === 'discard') await store.updateItem(it.id, (cur) => withStatus(cur, 'discarded', store.settings()), 'triage');
    else if (action === 'now') {
      await store.updateItem(it.id, (cur) => withStatus(cur, 'doing', store.settings()), 'triage');
      location.hash = `#/item/${it.id}`;
      return;
    }
    organized++;
    position++;
    draw();
  };

  const onClick = (e) => {
    const action = e.target.closest('[data-t]')?.dataset.t;
    if (action) act(action);
  };
  const onChange = async (e) => {
    if (e.target.id !== 't-cat') return;
    const it = current();
    if (it) {
      await store.setCategory(it.id, e.target.value, 'triage');
      toast(`Área alterada para ${store.category(e.target.value).name}.`);
    }
  };
  const onKey = (e) => {
    if (e.target.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dialog').open) return;
    const action = KEYS[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      act(action);
    }
  };
  draw();
  view.addEventListener('click', onClick);
  view.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  return () => {
    view.removeEventListener('click', onClick);
    view.removeEventListener('change', onChange);
    document.removeEventListener('keydown', onKey);
  };
}
