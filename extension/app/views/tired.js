import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { isTiredItem, tiredMaterials, sortByPriority, QUICK_MINUTES } from '../../lib/insights.js';
import { dueCards, decksOf, reviewMinutes, SESSION_SIZE } from '../../lib/flashcards.js';
import { topicById, withPendingStudies } from '../../lib/roadmap.js';
import { wordCount } from '../../lib/util.js';
import { openMaterial } from '../materials.js';
import { attachStudy } from '../roadmap-study.js';
import { loadRoadmap } from '../sync.js';

// Dias cansados: uma sugestão em destaque e uma lista curta, no mesmo formato. Escolher entre cem coisas cansa.

// Linhas da lista antes do "Mostrar mais".
const SHOWN = 8;
// Leitura de um resumo: palavras por minuto.
const WORDS_PER_MINUTE = 200;

const FILTERS = [
  { id: 'all', label: 'Tudo' },
  { id: 'cards', label: '🃏 Revisar' },
  { id: 'media', label: '🎧 Ver e ouvir' },
  { id: 'read', label: '📖 Ler' },
  { id: 'quick', label: '⚡ Rápidos' },
];

const KIND_LABEL = { cards: 'Flashcards', media: 'Vídeo ou áudio', read: 'Resumo', quick: 'Conteúdo rápido' };

const itemHref = (item) => item.href || `#/item/${item.id}`;
const minutesLabel = (minutes) => (minutes ? `~${minutes} min` : '');

/**
 * Tudo o que dá para fazer, num formato só: { key, kind, icon, title, sub, minutes, fresh, weight, run }.
 * `run` recebe as ações da página (abrir material, ir para uma rota).
 */
function collect(loaded) {
  const library = store.allItems();
  const items = loaded ? withPendingStudies(loaded.roadmap, library) : library;
  const byId = new Map(items.map((item) => [item.id, item]));

  const due = dueCards(items, { tiredOnly: true });
  const session = [];
  if (due.length) {
    const count = Math.min(due.length, SESSION_SIZE);
    session.push({
      key: 'cards:session',
      kind: 'cards',
      icon: '🃏',
      title: `Revisar ${count} cartões`,
      sub: due.length > count ? `${due.length} vencidos, uma sessão por vez` : 'os cartões vencidos de todos os estudos',
      minutes: Math.max(1, Math.round(reviewMinutes(count))),
      fresh: true,
      weight: 2,
      run: (go) => go.route('#/flashcards'),
    });
  }

  const decks = new Map();
  for (const entry of due) {
    const key = `${entry.itemId}\u0000${entry.deckId}`;
    if (!decks.has(key)) decks.set(key, { item: byId.get(entry.itemId), deckId: entry.deckId, count: 0 });
    decks.get(key).count++;
  }
  const deckOptions = [...decks.values()]
    .filter((d) => d.item)
    .sort((a, b) => b.count - a.count)
    .map((d) => {
      const deck = decksOf(d.item).find((x) => x.id === d.deckId);
      return {
        key: `deck:${d.item.id}:${d.deckId}`,
        kind: 'cards',
        icon: '🃏',
        title: (deck?.title || d.item.title).replace(/^Flashcards:\s*/i, ''),
        sub: `${d.count} para revisar`,
        minutes: Math.max(1, Math.round(reviewMinutes(Math.min(d.count, SESSION_SIZE)))),
        fresh: true,
        weight: 0,
        run: (go) => go.route(`#/flashcards?item=${d.item.id}&deck=${d.deckId}`),
      };
    });

  const materials = tiredMaterials(items).map(({ item, material: m }) => {
    const media = m.kind === 'video' || m.kind === 'audio';
    const minutes = media ? Math.max(1, Math.round((m.durationSec || 0) / 60)) || 0 : Math.max(1, Math.round(wordCount(m.text || '') / WORDS_PER_MINUTE));
    // "Resumo IA" ou "Resumo de 5 minutos: <estudo>" repetem o estudo: aí o título é o estudo e o tipo vai embaixo.
    const title = (m.title || '').trim();
    const generic = !title || /^resumo( ia)?$/i.test(title) || title.toLowerCase().includes(item.title.trim().toLowerCase());
    const kindLabel = generic ? title.split(':')[0].trim() || (media ? 'Vídeo' : 'Resumo') : item.title;
    return {
      key: `mat:${item.id}:${m.id}`,
      kind: media ? 'media' : 'read',
      icon: m.kind === 'video' ? '🎬' : m.kind === 'audio' ? '🎧' : '📖',
      title: generic ? item.title : title,
      sub: [kindLabel, m.seenAt ? 'já visto' : ''].filter(Boolean).join(' · '),
      minutes,
      fresh: !m.seenAt,
      weight: 1,
      run: (go) => go.material(item, m.id),
    };
  });
  const byFreshThenShort = (a, b) => Number(b.fresh) - Number(a.fresh) || (a.minutes || 99) - (b.minutes || 99);
  const media = materials.filter((x) => x.kind === 'media').sort(byFreshThenShort);
  const read = materials.filter((x) => x.kind === 'read').sort(byFreshThenShort);

  const quick = sortByPriority(library.filter(isTiredItem), store.settings())
    .sort((a, b) => Number(b.item.tired) - Number(a.item.tired) || b.score - a.score)
    .map(({ item }) => ({
      key: `item:${item.id}`,
      kind: 'quick',
      icon: '⚡',
      title: item.title,
      sub: store.category(item.category).name || '',
      minutes: item.estimatedMinutes || 0,
      fresh: item.status !== 'done',
      weight: 1,
      run: (go) => go.route(itemHref(item)),
    }));

  // "Tudo": a sessão de cartões, depois o que ainda não foi visto, alternando os tipos; os já vistos no fim.
  const interleave = (lists) => {
    const out = [];
    for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
    return out;
  };
  const fresh = (list) => list.filter((x) => x.fresh);
  const stale = (list) => list.filter((x) => !x.fresh);
  const all = [...session, ...interleave([fresh(media), fresh(read), fresh(quick)]), ...stale(media), ...stale(read), ...stale(quick)];

  return {
    lists: { all, cards: [...session, ...deckOptions], media, read, quick },
    pool: all.filter((x) => x.fresh).length ? all.filter((x) => x.fresh) : all,
  };
}

/** Sorteio com peso (a revisão de cartões vale o dobro), sem repetir a sugestão atual quando há outra. */
function draw(pool, currentKey) {
  const options = pool.length > 1 ? pool.filter((x) => x.key !== currentKey) : pool;
  const total = options.reduce((sum, x) => sum + (x.weight || 1), 0);
  let r = Math.random() * total;
  for (const x of options) if ((r -= x.weight || 1) < 0) return x;
  return options[0] || null;
}

const hero = (s) => html`
  <section class="tired-hero">
    <div class="tired-hero-icon" aria-hidden="true">${s.icon}</div>
    <div class="tired-hero-text">
      <div class="tired-eyebrow">Que tal agora · ${KIND_LABEL[s.kind]}${s.minutes ? ` · ${minutesLabel(s.minutes)}` : ''}</div>
      <h2 class="tired-hero-title">${s.title}</h2>
      ${s.sub ? html`<p class="muted small ellipsis">${s.sub}</p>` : ''}
    </div>
    <div class="tired-hero-actions">
      <button class="btn btn-primary" type="button" data-tired-run="${s.key}">▶ Começar</button>
      <button class="btn btn-ghost" type="button" data-tired="another" title="Sortear outra sugestão">↻ Outra</button>
    </div>
  </section>`;

const row = (x) => html`
  <button class="tired-row${x.fresh ? '' : ' is-seen'}" type="button" data-tired-run="${x.key}">
    <span class="tired-row-icon" aria-hidden="true">${x.icon}</span>
    <span class="tired-row-text">
      <span class="tired-row-title ellipsis">${x.title}</span>
      ${x.sub ? html`<span class="tired-row-sub ellipsis">${x.sub}</span>` : ''}
    </span>
    <span class="tired-row-min">${minutesLabel(x.minutes)}</span>
  </button>`;

const EMPTY_HINT = {
  all: `Nada aqui ainda. Marque ⚡ num estudo ou num material; conteúdos de até ${QUICK_MINUTES} min aparecem sozinhos.`,
  cards: 'Nenhum cartão vencido. Gere flashcards na aba 🧠 Materiais de um estudo.',
  media: 'Nenhum vídeo ou áudio curto. Importe um resumo em vídeo ou áudio na aba 🧠 Materiais e marque ⚡.',
  read: 'Nenhum resumo. Peça um "Resumo de 5 min" à IA na aba 🧠 Materiais, ou marque ⚡ no seu Resumo IA.',
  quick: `Nenhum conteúdo rápido. Marque ⚡ num estudo, ou salve algo de até ${QUICK_MINUTES} min.`,
};

function template({ lists, pool }, state) {
  const suggestion = pool.find((x) => x.key === state.suggestion);
  const list = lists[state.filter] || lists.all;
  const shown = state.expanded ? list : list.slice(0, SHOWN);
  return html`
    <div class="page tired">
      <header class="page-head">
        <div>
          <h1>⚡ Dias cansados</h1>
          <p class="muted">Pouca energia? Uma coisa de até ${QUICK_MINUTES} minutos já conta.</p>
        </div>
      </header>

      ${suggestion ? hero(suggestion) : ''}

      ${lists.all.length
        ? html`
          <nav class="tired-filters" aria-label="Tipo">
            ${FILTERS.map((f) => {
              const count = (lists[f.id] || []).length;
              return f.id !== 'all' && !count
                ? ''
                : html`<button class="tab${state.filter === f.id ? ' is-on' : ''}" type="button" data-tired-filter="${f.id}">${f.label}${f.id === 'all' ? '' : html` <span class="muted">${String(count)}</span>`}</button>`;
            })}
          </nav>`
        : ''}

      ${list.length
        ? html`<div class="tired-list">${shown.map(row)}</div>
          ${list.length > shown.length ? html`<button class="btn btn-ghost btn-sm tired-more-btn" type="button" data-tired="more">Mostrar mais ${String(list.length - shown.length)}</button>` : ''}`
        : html`<p class="muted small tired-empty">${EMPTY_HINT[state.filter] || EMPTY_HINT.all}</p>`}
    </div>`;
}

export function render(view) {
  let loaded = null;
  let data = null;
  let alive = true;
  const state = { filter: 'all', expanded: false, suggestion: null };

  const paint = () => {
    data = collect(loaded);
    // A sugestão continua a mesma entre atualizações; só muda se sumiu (feita, desmarcada) ou com "Outra".
    if (!data.pool.some((x) => x.key === state.suggestion)) state.suggestion = draw(data.pool, null)?.key || null;
    if (!(data.lists[state.filter] || []).length) state.filter = 'all';
    view.innerHTML = String(template(data, state));
  };

  /** O resumo ou vídeo de um estudo do roadmap ainda fora da biblioteca: o estudo entra antes, para o "visto" ficar guardado. */
  const go = {
    route: (hash) => (location.hash = hash),
    material: async (item, materialId) => {
      if (item.pending) await attachStudy(loaded, topicById(loaded.roadmap, item.topicId));
      await openMaterial(item.id, materialId);
    },
  };

  // O roadmap vem do cache do workspace; sem ele (host nunca instalado), a página mostra só a biblioteca.
  const load = async () => {
    const result = await loadRoadmap().catch(() => null);
    if (!alive) return;
    loaded = result;
    paint();
  };
  view.innerHTML = '<div class="page tired"><p class="muted">Carregando…</p></div>';
  load();

  const onClick = async (event) => {
    if (!data) return;
    const target = event.target.closest('[data-tired-run], [data-tired], [data-tired-filter]');
    if (!target) return;
    if (target.dataset.tiredFilter) {
      state.filter = target.dataset.tiredFilter;
      state.expanded = false;
      paint();
    } else if (target.dataset.tired === 'more') {
      state.expanded = true;
      paint();
    } else if (target.dataset.tired === 'another') {
      state.suggestion = draw(data.pool, state.suggestion)?.key || null;
      paint();
    } else {
      const key = target.dataset.tiredRun;
      const option = Object.values(data.lists).flat().find((x) => x.key === key);
      await option?.run(go);
    }
  };
  view.addEventListener('click', onClick);
  window.addEventListener('estudoteca:roadmap', load);
  const unsubscribe = store.subscribe((change) => {
    if (data && (change.items.length || change.meta)) paint();
  });
  return () => {
    alive = false;
    view.removeEventListener('click', onClick);
    window.removeEventListener('estudoteca:roadmap', load);
    unsubscribe();
  };
}
