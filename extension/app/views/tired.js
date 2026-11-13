import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions } from '../components.js';
import { isTiredItem, tiredMaterials, sortByPriority, QUICK_MINUTES } from '../../lib/insights.js';
import { dueCards, decksOf, reviewMinutes, SESSION_SIZE } from '../../lib/flashcards.js';
import { formatMinutes } from '../../lib/util.js';
import { toast } from '../ui.js';
import { materialRow, handleMaterialClick, openMaterial } from '../materials.js';

// Não vistos primeiro; entre eles, os mais curtos.
const byFreshness = (a, b) => Number(!!a.material.seenAt) - Number(!!b.material.seenAt) || (a.material.durationSec || 0) - (b.material.durationSec || 0);

function collect() {
  const items = store.allItems();
  const due = dueCards(items, { tiredOnly: true });
  const decks = new Map();
  for (const entry of due) {
    const key = `${entry.itemId}\u0000${entry.deckId}`;
    if (!decks.has(key)) {
      const item = store.getItem(entry.itemId);
      decks.set(key, { item, deck: decksOf(item).find((d) => d.id === entry.deckId), count: 0 });
    }
    decks.get(key).count++;
  }
  const materials = tiredMaterials(items);
  const media = materials.filter((x) => x.material.kind === 'video' || x.material.kind === 'audio').sort(byFreshness);
  const summaries = materials.filter((x) => x.material.kind === 'summary').sort(byFreshness);
  const quick = sortByPriority(items.filter(isTiredItem), store.settings())
    .sort((a, b) => Number(b.item.tired) - Number(a.item.tired) || b.score - a.score)
    .map((x) => x.item);
  return { due, decks: [...decks.values()], media, summaries, quick };
}

function panel(title, body, empty, extra = '') {
  return html`
    <section class="panel">
      <header class="panel-head"><h2>${title}</h2>${extra}</header>
      ${body || html`<p class="muted small">${empty}</p>`}
    </section>`;
}

function template() {
  const { due, decks, media, summaries, quick } = collect();
  const nothing = !due.length && !media.length && !summaries.length && !quick.length;
  return html`
    <div class="page tired">
      <header class="page-head">
        <div>
          <h1>⚡ Para dias cansados</h1>
          <p class="muted">Pouca energia? Escolha algo de até ${QUICK_MINUTES} minutos. Revisar cartões, ver um vídeo curto ou ler um resumo também é estudar.</p>
        </div>
        <div class="row">${nothing ? '' : html`<button class="btn btn-primary" type="button" data-tired="pick">🎲 Escolher por mim</button>`}</div>
      </header>

      ${panel(
        '🃏 Flashcards',
        decks.length
          ? html`<div class="mat-list">${decks.map(
              (d) => html`<div class="mat">
                <span class="mat-icon">🃏</span>
                <div class="grow mat-text">
                  <div class="mat-title ellipsis">${d.deck?.title || 'Flashcards'}</div>
                  <div class="small muted ellipsis"><a href="#/item/${d.item.id}">${d.item.title}</a> · ${String(d.count)} para revisar</div>
                </div>
                <a class="btn btn-sm" href="#/flashcards?item=${d.item.id}&deck=${d.deck?.id || ''}">Revisar</a>
              </div>`,
            )}</div>`
          : '',
        'Nenhum cartão vencido. Importe flashcards do Gemini Notebook (CSV) ou peça à IA na aba 🧠 Materiais de um estudo.',
        due.length ? html`<a class="btn btn-sm btn-primary" href="#/flashcards">Revisar ${String(Math.min(due.length, SESSION_SIZE))} cartões (~${formatMinutes(reviewMinutes(Math.min(due.length, SESSION_SIZE)))})</a>` : '',
      )}

      <div class="dash-grid">
        ${panel(
          '🎬 Vídeos e áudios curtos',
          media.length ? html`<div class="mat-list">${media.map((x) => materialRow(x.item, x.material, { compact: true }))}</div>` : '',
          'Baixe o resumo em vídeo (formato curto) ou em áudio do Gemini Notebook e importe na aba 🧠 Materiais, ou anexe um vídeo curto seu.',
        )}
        ${panel(
          '📝 Resumos rápidos',
          summaries.length ? html`<div class="mat-list">${summaries.map((x) => materialRow(x.item, x.material, { compact: true }))}</div>` : '',
          'Cole um resumo do Gemini Notebook na aba 🧠 Materiais, peça um "Resumo de 5 min" à IA, ou marque ⚡ no seu Resumo IA.',
        )}
      </div>

      ${panel(
        '⚡ Conteúdos rápidos',
        quick.length ? html`<div class="mini-list">${quick.slice(0, 12).map((it) => miniRow(it, { note: it.tired ? '⚡ associado' : '' }))}</div>` : '',
        `Associe qualquer conteúdo com o botão ⚡ (nos cartões da biblioteca ou no topo de um estudo). Itens de até ${QUICK_MINUTES} min aparecem aqui sozinhos.`,
        quick.length > 12 ? html`<a class="small" href="#/biblioteca?tired=1">ver todos (${String(quick.length)})</a>` : '',
      )}
    </div>`;
}

function pick() {
  const { due, media, summaries, quick } = collect();
  const options = [];
  if (due.length) {
    // Revisar flashcards tem peso dobrado no sorteio.
    const review = { label: `revisar ${Math.min(due.length, SESSION_SIZE)} flashcards`, go: () => (location.hash = '#/flashcards') };
    options.push(review, review);
  }
  for (const x of [...media, ...summaries].filter((m) => !m.material.seenAt).slice(0, 6)) {
    options.push({ label: `"${x.material.title || x.item.title}"`, go: () => openMaterial(x.item.id, x.material.id) });
  }
  for (const it of quick.slice(0, 5)) options.push({ label: `"${it.title}"`, go: () => (location.hash = `#/item/${it.id}`) });
  if (!options.length) {
    for (const x of [...media, ...summaries]) options.push({ label: `"${x.material.title || x.item.title}"`, go: () => openMaterial(x.item.id, x.material.id) });
  }
  if (!options.length) return;
  const choice = options[Math.floor(Math.random() * options.length)];
  toast(`🎲 Que tal ${choice.label}?`, { type: 'ok' });
  choice.go();
}

export function render(view) {
  const draw = () => {
    view.innerHTML = String(template());
  };
  draw();
  const unbind = bindItemActions(view);
  const onClick = async (event) => {
    if (event.target.closest('[data-tired="pick"]')) pick();
    else await handleMaterialClick(event);
  };
  view.addEventListener('click', onClick);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length || change.meta) draw();
  });
  return () => {
    unbind();
    view.removeEventListener('click', onClick);
    unsubscribe();
  };
}
