import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { dueCards, decksOf, gradeCard, SESSION_SIZE, reviewMinutes, BOX_DAYS } from '../../lib/flashcards.js';
import { MAX_BOX } from '../../lib/db.js';
import { topicById, withPendingStudies } from '../../lib/roadmap.js';
import { formatDate, formatMinutes, relativeTime } from '../../lib/util.js';
import { updateMaterial } from '../materials.js';
import { emptyState } from '../components.js';
import { attachStudy } from '../roadmap-study.js';
import { loadRoadmap } from '../sync.js';

const GRADES = [
  { id: 'again', key: '1', label: 'Errei', hint: () => 'de novo em 10 min' },
  { id: 'hard', key: '2', label: 'Difícil', hint: () => 'amanhã' },
  { id: 'good', key: '3', label: 'Acertei', hint: (card) => `em ${BOX_DAYS[Math.min(MAX_BOX, card.box + 1)]} dia(s)` },
];

function nextDueAt(items, scope) {
  const all = dueCards(items, { ...scope, all: true });
  return all.reduce((min, x) => (x.card.due && (!min || x.card.due < min) ? x.card.due : min), 0);
}

export function render(view, route) {
  const itemId = route.params.get('item') || '';
  const deckId = route.params.get('deck') || '';
  // Sem item: revisão dos dias cansados, só baralhos marcados com ⚡.
  const scope = { itemId, deckId, tiredOnly: !itemId };
  // Conhecimento do roadmap ainda fora da biblioteca: a revisão foi aberta dos dias cansados, e a volta é para lá.
  const back = itemId && store.getItem(itemId) ? `#/item/${itemId}?tab=materials` : '#/cansado';
  let loaded = null;
  // null até o roadmap carregar: os flashcards dele entram mesmo antes de o conhecimento ir para a biblioteca.
  let queue = null;
  let alive = true;
  const items = () => (loaded ? withPendingStudies(loaded.roadmap, store.allItems()) : store.allItems());
  const itemOf = (id) => items().find((it) => it.id === id) || null;
  const session = { index: 0, flipped: false, counts: { again: 0, hard: 0, good: 0 }, startedAt: Date.now(), requeued: new Set(), logged: false };

  const finish = () => {
    if (session.logged) return;
    session.logged = true;
    const seconds = Math.min(30 * 60, Math.round((Date.now() - session.startedAt) / 1000));
    if (session.index > 0) store.logStudyTime(seconds);
  };

  const draw = () => {
    if (!queue) {
      view.innerHTML = '<div class="page review"><p class="muted">Carregando os cartões…</p></div>';
      return;
    }
    const item = itemId ? itemOf(itemId) : null;
    const deck = item && deckId ? decksOf(item).find((d) => d.id === deckId) : null;
    const title = deck ? deck.title || 'Flashcards' : item ? item.title : 'Dias cansados';
    if (!queue.length) {
      const next = nextDueAt(items(), scope);
      view.innerHTML = String(html`
        <div class="page review">
          <a class="small" href="${back}">← Voltar</a>
          ${emptyState({
            icon: '🃏',
            title: 'Nenhum cartão para revisar agora 🎉',
            text: next ? `O próximo vence ${relativeTime(next)} (${formatDate(next)}).` : 'Importe flashcards do Gemini Notebook ou peça à IA na aba 🧠 Materiais de um estudo.',
            actions: dueCards(items(), { ...scope, all: true }).length
              ? html`<a class="btn" href="#/flashcards?${new URLSearchParams({ ...(itemId ? { item: itemId } : {}), ...(deckId ? { deck: deckId } : {}), all: '1' })}">Revisar mesmo assim</a>`
              : '',
          })}
        </div>`);
      return;
    }
    if (session.index >= queue.length) {
      finish();
      const { again, hard, good } = session.counts;
      const more = dueCards(items(), scope).length;
      view.innerHTML = String(html`
        <div class="page review">
          ${emptyState({
            icon: '🎉',
            title: 'Sessão concluída',
            text: `${good} acerto(s), ${hard} difícil(eis), ${again} erro(s) em ${formatMinutes(Math.max(1, Math.round((Date.now() - session.startedAt) / 60000)))}. Revisar um pouco todo dia vale mais que muito de vez em quando.`,
            actions: html`<a class="btn btn-primary" href="${back}">Voltar</a>${more ? html`<button class="btn" type="button" data-fc="restart">Revisar mais ${String(Math.min(more, SESSION_SIZE))}</button>` : ''}`,
          })}
        </div>`);
      return;
    }
    const entry = queue[session.index];
    const source = itemOf(entry.itemId);
    const sourceDeck = source && decksOf(source).find((d) => d.id === entry.deckId);
    const percent = Math.round((session.index / queue.length) * 100);
    view.innerHTML = String(html`
      <div class="page review">
        <header class="page-head">
          <div>
            <a class="small" href="${back}">← Voltar</a>
            <h1>🃏 ${title}</h1>
            <p class="muted">${String(session.index + 1)} de ${String(queue.length)} · cerca de ${formatMinutes(reviewMinutes(queue.length - session.index))} restantes</p>
          </div>
        </header>
        <div class="progress progress-lg"><span style="width:${String(percent)}%"></span></div>
        <div class="fc-card${session.flipped ? ' is-flipped' : ''}" data-fc="flip" tabindex="0">
          <div class="fc-source small muted">${source ? html`<a href="${source.href || `#/item/${source.id}`}">${source.title}</a>` : ''}${sourceDeck?.title ? ` · ${sourceDeck.title}` : ''}</div>
          <div class="fc-q">${entry.card.q}</div>
          ${session.flipped ? html`<hr /><div class="fc-a">${entry.card.a}</div>` : html`<p class="faint small">Pense na resposta e clique no cartão (ou Espaço).</p>`}
        </div>
        <div class="fc-actions">
          ${session.flipped
            ? GRADES.map((g) => html`<button class="btn fc-grade fc-${g.id}" type="button" data-grade="${g.id}"><b>${g.label}</b><span class="small">${g.hint(entry.card)} · tecla ${g.key}</span></button>`)
            : html`<button class="btn btn-primary" type="button" data-fc="flip">Mostrar resposta <span class="small">(Espaço)</span></button>`}
        </div>
      </div>`);
  };

  const grade = async (gradeId) => {
    const entry = queue?.[session.index];
    if (!entry || !session.flipped) return;
    const graded = gradeCard(entry.card, gradeId);
    session.counts[gradeId]++;
    // Errou: o cartão volta uma vez no fim desta sessão.
    if (gradeId === 'again' && !session.requeued.has(entry.card.id)) {
      session.requeued.add(entry.card.id);
      queue.push({ ...entry, card: graded });
    }
    session.index++;
    session.flipped = false;
    draw();
    // Cartão do roadmap ainda fora da biblioteca: o conhecimento vai para lá, onde o progresso fica guardado.
    const source = itemOf(entry.itemId);
    if (source?.pending) await attachStudy(loaded, topicById(loaded.roadmap, source.topicId));
    // Cada cartão tem o próprio reviewedAt para a mesclagem; revisar não conta como editar o item.
    await updateMaterial(entry.itemId, entry.deckId, (m) => ({ cards: m.cards.map((c) => (c.id === entry.card.id ? graded : c)) }), 'flashcards', { touch: false });
  };

  const onClick = (event) => {
    const gradeButton = event.target.closest('[data-grade]');
    if (gradeButton) {
      grade(gradeButton.dataset.grade);
      return;
    }
    if (event.target.closest('a')) return;
    const fc = event.target.closest('[data-fc]')?.dataset.fc;
    if (fc === 'flip' && !session.flipped) {
      session.flipped = true;
      draw();
    } else if (fc === 'restart') {
      location.hash = `#/flashcards?${new URLSearchParams({ ...(itemId ? { item: itemId } : {}), ...(deckId ? { deck: deckId } : {}), t: String(Date.now()) })}`;
    }
  };
  const onKey = (event) => {
    if (!queue || document.getElementById('dialog').open || event.target.closest('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.key === ' ' || event.key === 'Enter') && !session.flipped && session.index < queue.length) {
      event.preventDefault();
      session.flipped = true;
      draw();
    } else if (session.flipped) {
      const g = GRADES.find((x) => x.key === event.key);
      if (g) {
        event.preventDefault();
        grade(g.id);
      }
    }
  };
  draw();
  loadRoadmap()
    .catch(() => null)
    .then((result) => {
      if (!alive) return;
      loaded = result;
      queue = dueCards(items(), { ...scope, all: route.params.get('all') === '1' }).slice(0, SESSION_SIZE);
      draw();
    });
  view.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  return () => {
    alive = false;
    finish();
    view.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
}
