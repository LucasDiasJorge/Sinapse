import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions } from '../components.js';
import { isTiredItem, tiredMaterials, sortByPriority, QUICK_MINUTES } from '../../lib/insights.js';
import { dueCards, decksOf, reviewMinutes, SESSION_SIZE } from '../../lib/flashcards.js';
import { topicById, withPendingStudies } from '../../lib/roadmap.js';
import { formatMinutes } from '../../lib/util.js';
import { toast } from '../ui.js';
import { materialRow, handleMaterialClick, openMaterial } from '../materials.js';
import { attachStudy } from '../roadmap-study.js';
import { loadRoadmap } from '../sync.js';

// Linhas que cada lista mostra antes de recolher o resto em "Mais N".
const SHOWN = 6;

// Não vistos primeiro; entre eles, os mais curtos.
const byFreshness = (a, b) => Number(!!a.material.seenAt) - Number(!!b.material.seenAt) || (a.material.durationSec || 0) - (b.material.durationSec || 0);

/** loaded: o roadmap do workspace. O resumo e os flashcards dele entram mesmo antes de o conhecimento ir para a biblioteca. */
function collect(loaded) {
  const library = store.allItems();
  const items = loaded ? withPendingStudies(loaded.roadmap, library) : library;
  const byId = new Map(items.map((item) => [item.id, item]));
  const due = dueCards(items, { tiredOnly: true });
  const decks = new Map();
  for (const entry of due) {
    const key = `${entry.itemId}\u0000${entry.deckId}`;
    if (!decks.has(key)) {
      const item = byId.get(entry.itemId);
      decks.set(key, { item, deck: decksOf(item).find((d) => d.id === entry.deckId), count: 0 });
    }
    decks.get(key).count++;
  }
  const materials = tiredMaterials(items);
  const media = materials.filter((x) => x.material.kind === 'video' || x.material.kind === 'audio').sort(byFreshness);
  const summaries = materials.filter((x) => x.material.kind === 'summary').sort(byFreshness);
  const quick = sortByPriority(library.filter(isTiredItem), store.settings())
    .sort((a, b) => Number(b.item.tired) - Number(a.item.tired) || b.score - a.score)
    .map((x) => x.item);
  return { due, decks: [...decks.values()], media, summaries, quick, byId };
}

function panel(title, body, empty, extra = '') {
  return html`
    <section class="panel">
      <header class="panel-head"><h2>${title}</h2>${extra}</header>
      ${body || html`<p class="muted small">${empty}</p>`}
    </section>`;
}

/** As primeiras linhas e o resto recolhido em "Mais N": a página não vira uma lista sem fim. */
function rowsList(rows) {
  if (!rows.length) return '';
  const more = rows.slice(SHOWN);
  return html`<div class="mat-list">${rows.slice(0, SHOWN)}${more.length ? html`<details class="tired-more"><summary class="small">Mais ${String(more.length)}</summary><div class="mat-list">${more}</div></details>` : ''}</div>`;
}

const deckRow = (d) => html`<div class="mat">
  <span class="mat-icon">🃏</span>
  <div class="grow mat-text">
    <div class="mat-title ellipsis">${d.deck?.title || 'Flashcards'}</div>
    <div class="small muted ellipsis"><a href="${d.item.href || `#/item/${d.item.id}`}">${d.item.title}</a> · ${String(d.count)} para revisar</div>
  </div>
  <a class="btn btn-sm" href="#/flashcards?item=${d.item.id}&deck=${d.deck?.id || ''}">Revisar</a>
</div>`;

function template({ due, decks, media, summaries, quick }) {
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
        rowsList(decks.map(deckRow)),
        'Nenhum cartão vencido. Importe flashcards do Gemini Notebook (CSV) ou peça à IA na aba 🧠 Materiais de um estudo.',
        due.length ? html`<a class="btn btn-sm btn-primary" href="#/flashcards">Revisar ${String(Math.min(due.length, SESSION_SIZE))} cartões (~${formatMinutes(reviewMinutes(Math.min(due.length, SESSION_SIZE)))})</a>` : '',
      )}

      <div class="dash-grid">
        ${panel(
          '🎬 Vídeos e áudios curtos',
          rowsList(media.map((x) => materialRow(x.item, x.material, { compact: true }))),
          'Baixe o resumo em vídeo (formato curto) ou em áudio do Gemini Notebook e importe na aba 🧠 Materiais, ou anexe um vídeo curto seu.',
        )}
        ${panel(
          '📝 Resumos rápidos',
          rowsList(summaries.map((x) => materialRow(x.item, x.material, { compact: true }))),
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

export function render(view) {
  let loaded = null;
  let data = null;
  let alive = true;
  const draw = () => {
    data = collect(loaded);
    view.innerHTML = String(template(data));
  };

  /** Abre um resumo ou vídeo. O do roadmap ainda fora da biblioteca vai para lá antes, para o "visto" ficar guardado. */
  const open = async (item, materialId) => {
    if (item.pending) await attachStudy(loaded, topicById(loaded.roadmap, item.topicId));
    await openMaterial(item.id, materialId);
  };

  const pick = () => {
    const { due, media, summaries, quick } = collect(loaded);
    const options = [];
    if (due.length) {
      // Revisar flashcards tem peso dobrado no sorteio.
      const review = { label: `revisar ${Math.min(due.length, SESSION_SIZE)} flashcards`, go: () => (location.hash = '#/flashcards') };
      options.push(review, review);
    }
    for (const x of [...media, ...summaries].filter((m) => !m.material.seenAt).slice(0, 6)) {
      options.push({ label: `"${x.material.title || x.item.title}"`, go: () => open(x.item, x.material.id) });
    }
    for (const it of quick.slice(0, 5)) options.push({ label: `"${it.title}"`, go: () => (location.hash = `#/item/${it.id}`) });
    if (!options.length) {
      for (const x of [...media, ...summaries]) options.push({ label: `"${x.material.title || x.item.title}"`, go: () => open(x.item, x.material.id) });
    }
    if (!options.length) return;
    const choice = options[Math.floor(Math.random() * options.length)];
    toast(`🎲 Que tal ${choice.label}?`, { type: 'ok' });
    choice.go();
  };

  // O roadmap vem do cache do workspace; sem ele (host nunca instalado), a página mostra só a biblioteca.
  const load = async () => {
    const result = await loadRoadmap().catch(() => null);
    if (!alive) return;
    loaded = result;
    draw();
  };
  view.innerHTML = '<div class="page tired"><p class="muted">Carregando…</p></div>';
  load();
  const unbind = bindItemActions(view);
  const onClick = async (event) => {
    if (event.target.closest('[data-tired="pick"]')) {
      pick();
      return;
    }
    const row = event.target.closest('[data-mat-act="open"]')?.closest('[data-mat]');
    const item = row && data?.byId.get(row.dataset.matItem);
    if (item?.pending) await open(item, row.dataset.mat);
    else await handleMaterialClick(event);
  };
  view.addEventListener('click', onClick);
  window.addEventListener('estudoteca:roadmap', load);
  const unsubscribe = store.subscribe((change) => {
    if (data && (change.items.length || change.meta)) draw();
  });
  return () => {
    alive = false;
    unbind();
    view.removeEventListener('click', onClick);
    window.removeEventListener('estudoteca:roadmap', load);
    unsubscribe();
  };
}
