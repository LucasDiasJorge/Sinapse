import { html } from '../lib/dom.js';
import { typeById, statusById } from '../lib/taxonomy.js';
import { faviconUrl, formatMinutes, hostOf, relativeTime, isHttpUrl } from '../lib/util.js';
import { isReviewDue, aiScore } from '../lib/insights.js';
import * as store from './store.js';
import { runTldr, changeStatusWithFeedback, openOriginal } from './actions.js';
import { toggleTiredItem } from './materials.js';

export function categoryChip(categoryId) {
  const cat = store.category(categoryId);
  return html`<span class="chip chip-cat" style="--cat:${cat.color}" title="${cat.name}">${cat.icon} ${cat.name}</span>`;
}

export function statusBadge(status) {
  const s = statusById(status);
  return html`<span class="badge badge-${s.id}">${s.icon} ${s.label}</span>`;
}

export const progressBar = (percent) =>
  percent > 0 ? html`<div class="progress" title="${Math.round(percent)}% concluído"><span style="width:${Math.min(100, Math.round(percent))}%"></span></div>` : '';

/** Selo 🎯 com a nota da IA (ou a do roadmap, nos tópicos que vieram dele); apagado quando a nota foi dada para outro objetivo. */
export function aiBadge(item) {
  const ai = item.aiPriority;
  if (!ai) return '';
  const current = aiScore(item, store.settings()) != null;
  const origin = ai.source === 'roadmap' ? `Importância no ${ai.goal}` : 'Prioridade da IA';
  const title = `${origin}: ${ai.score}/10${ai.reason ? ` · ${ai.reason}` : ''}${current ? '' : ' (dada para outro objetivo: priorize de novo)'}`;
  return html`<span class="badge badge-ai${current ? '' : ' is-stale'}" title="${title}">🎯 ${String(ai.score)}</span>`;
}

function thumb(item, cls) {
  if (item.thumbnail) return html`<img class="${cls}" src="${item.thumbnail}" data-fallback="${faviconUrl(item.url, 32)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
  // Tópicos e arquivos locais não têm site: mostram o ícone do tipo.
  if (!isHttpUrl(item.url)) return html`<span class="${cls} ${cls}-icon ${cls}-type">${typeById(item.type).icon}</span>`;
  return html`<span class="${cls} ${cls}-icon"><img src="${faviconUrl(item.url, 32)}" alt="" width="24" height="24" /></span>`;
}

export const itemThumb = thumb;

export function quickActions(item) {
  return html`
    <button class="icon-btn is-done${item.status === 'done' ? ' is-on' : ''}" type="button" data-action="done" title="${item.status === 'done' ? 'Estudado (clique para desfazer)' : 'Marcar como estudado'}">✓</button>
    <button class="icon-btn is-star${item.important ? ' is-on' : ''}" type="button" data-action="important" title="Importante">★</button>
    <button class="icon-btn is-discard${item.status === 'discarded' ? ' is-on' : ''}" type="button" data-action="discard" title="${item.status === 'discarded' ? 'Descartável (clique para restaurar)' : 'Marcar como descartável'}">🗑</button>
    <button class="icon-btn is-tired${item.tired ? ' is-on' : ''}" type="button" data-action="tired" title="${item.tired ? 'Associado aos dias cansados (clique para tirar)' : 'Associar aos dias cansados'}">⚡</button>
    <button class="icon-btn" type="button" data-action="tldr" title="TL;DR com IA (${store.settings().aiProvider === 'chatgpt' ? 'ChatGPT' : 'Claude'})">✨</button>`;
}

function metaLine(item) {
  const type = typeById(item.type);
  const parts = [item.source.author || item.source.siteName || hostOf(item.url)].filter(Boolean);
  if (item.estimatedMinutes) parts.push(formatMinutes(item.estimatedMinutes));
  if (item.materials?.length) parts.push(`🧠 ${item.materials.length}`);
  parts.push(`salvo ${relativeTime(item.createdAt)}`);
  return html`<span title="${type.label}">${type.icon}</span> ${parts.join(' · ')}`;
}

export function itemCard(item, { reasons = [], selectable = false, selected = false } = {}) {
  const classes = ['card', `is-${item.status}`, item.important ? 'is-important' : '', selected ? 'is-selected' : ''].filter(Boolean).join(' ');
  return html`
    <article class="${classes}" data-item-id="${item.id}">
      ${selectable ? html`<label class="card-select" title="Selecionar"><input type="checkbox" data-select ${selected ? 'checked' : ''} /></label>` : ''}
      <a class="card-media" href="#/item/${item.id}" tabindex="-1">${thumb(item, 'card-thumb')}</a>
      <div class="card-body">
        <div class="card-top">
          ${categoryChip(item.category)} ${item.status !== 'todo' ? statusBadge(item.status) : ''} ${aiBadge(item)}
          ${isReviewDue(item) ? html`<span class="badge badge-doing">🔁 Revisar</span>` : ''}
          ${item.tired ? html`<span class="badge badge-tired" title="Aparece em Dias cansados">⚡</span>` : ''}
        </div>
        <a class="card-title" href="#/item/${item.id}" title="${item.title}">${item.important ? html`<span class="star">★</span> ` : ''}${item.title}</a>
        <div class="card-meta">${metaLine(item)}</div>
        ${item.subcategories.length ? html`<div class="chips">${item.subcategories.slice(0, 4).map((s) => html`<span class="chip">${s}</span>`)}</div>` : ''}
        ${progressBar(item.progress.percent)}
        ${reasons.length ? html`<div class="card-reasons">${reasons.join(' · ')}</div>` : ''}
      </div>
      <div class="card-actions">${quickActions(item)}</div>
    </article>`;
}

export function miniRow(item, { note = '', extraActions = '', compact = false } = {}) {
  if (compact) {
    // Versão calma do painel: ícone do tipo, título e o motivo; as ações rápidas ficam na biblioteca e no estudo.
    const cat = store.category(item.category);
    const type = typeById(item.type);
    const meta = [`${cat.icon} ${cat.name}`, item.estimatedMinutes ? formatMinutes(item.estimatedMinutes) : ''].filter(Boolean).join(' · ');
    return html`
      <div class="mini is-compact is-${item.status}" data-item-id="${item.id}">
        <span class="mini-type" title="${type.label}">${type.icon}</span>
        <div class="grow">
          <a class="mini-title" href="#/item/${item.id}" title="${item.title}">${item.important ? html`<span class="star">★</span> ` : ''}${item.title}</a>
          <div class="mini-meta">${meta}${note ? html` · <strong>${note}</strong>` : ''}</div>
        </div>
        ${extraActions ? html`<div class="mini-actions">${extraActions}</div>` : ''}
      </div>`;
  }
  return html`
    <div class="mini is-${item.status}" data-item-id="${item.id}">
      <a href="#/item/${item.id}" tabindex="-1">${thumb(item, 'mini-thumb')}</a>
      <div class="grow">
        <a class="mini-title" href="#/item/${item.id}" title="${item.title}">${item.important ? html`<span class="star">★</span> ` : ''}${item.title}</a>
        <div class="mini-meta">${metaLine(item)}${note ? html` · <strong>${note}</strong>` : ''}</div>
        ${progressBar(item.progress.percent)}
      </div>
      <div class="mini-actions">${extraActions}${quickActions(item)}</div>
    </div>`;
}

/** Delegação de eventos para os botões data-action dentro de [data-item-id]. */
export function bindItemActions(root) {
  const handler = async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || !root.contains(button)) return;
    const holder = button.closest('[data-item-id]');
    if (!holder) return;
    const id = holder.dataset.itemId;
    const action = button.dataset.action;
    event.preventDefault();
    if (action === 'done') await changeStatusWithFeedback(id, 'done');
    else if (action === 'discard') await changeStatusWithFeedback(id, 'discarded');
    else if (action === 'important') await store.toggleImportant(id);
    else if (action === 'tired') await toggleTiredItem(id);
    else if (action === 'tldr') await runTldr(id);
    else if (action === 'reviewed') await store.markReviewed(id);
    else if (action === 'original') await openOriginal(id);
  };
  root.addEventListener('click', handler);
  return () => root.removeEventListener('click', handler);
}

export function emptyState({ icon = '📭', title, text = '', actions = '' }) {
  return html`<div class="empty"><div class="empty-icon">${icon}</div><h3>${title}</h3>${text ? html`<p class="muted">${text}</p>` : ''}${actions ? html`<div class="row row-wrap center">${actions}</div>` : ''}</div>`;
}
