import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions, progressBar, itemThumb } from '../components.js';
import { sortByPriority, isReviewDue, tiredMaterials, isForgotten, stalledDays, studySecondsLastDays, STALLED_DAYS, FORGOTTEN_DAYS } from '../../lib/insights.js';
import { dueCards, reviewMinutes, SESSION_SIZE } from '../../lib/flashcards.js';
import { typeById } from '../../lib/taxonomy.js';
import { formatMinutes, hostOf, DAY_MS } from '../../lib/util.js';
import { currentPriorities, reviewDue, weekLabel } from '../../lib/weekly.js';
import { toast } from '../ui.js';
import { openAddDialog } from '../add.js';
import { runAiPrioritization } from '../actions.js';
import { startFocus } from '../focus.js';
import { mountGithubBoard } from '../github-board.js';

const MAX_FOCUS = 3;
// O painel mostra pouco de propósito: o destaque, até 5 itens para hoje e uma linha de pendências.
const TODAY_MAX = 5;
const TODAY_REVIEWS = 2;
const PANELS_KEY = 'estudoteca.dash.panels';
let openPanels = null;

// Seções recolhíveis (Prioridades, Mapa por área) lembram se ficaram abertas: o painel se redesenha a cada mudança.
function panels() {
  if (!openPanels) {
    try {
      const saved = JSON.parse(localStorage.getItem(PANELS_KEY) || '[]');
      openPanels = new Set(Array.isArray(saved) ? saved : []);
    } catch {
      openPanels = new Set();
    }
  }
  return openPanels;
}

function rememberPanel(id, open) {
  const set = panels();
  if (open) set.add(id);
  else set.delete(id);
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify([...set]));
  } catch {
    // sem localStorage: a seção só não lembra se estava aberta
  }
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

function welcome() {
  return html`
    <div class="page welcome">
      <h1>Bem-vindo à Sinapse 📚</h1>
      <p class="lead">Vídeos, cursos, artigos e documentação de computação num lugar só, organizados por área, para estudar sem se perder.</p>
      <div class="welcome-grid">
        <div class="step"><b>1. Salve</b><span>Clique no ícone da extensão em qualquer página: o painel abre à direita, com o que dá para salvar. Ou use <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> ou o botão direito → <em>Salvar página</em>. Muitas abas abertas? No painel, <em>Salvar todas</em> (e feche as abas). PDFs de livros, vídeos e tópicos para pesquisar depois entram pelo <em>＋ Adicionar</em>.</span></div>
        <div class="step"><b>2. Organize</b><span>A categoria principal e as subcategorias são sugeridas pelo conteúdo. Na <a href="#/biblioteca">Biblioteca</a> você marca o que é importante, filtra por área e descarta o que não interessa.</span></div>
        <div class="step"><b>3. Estude aqui</b><span>Vídeo com transcrição clicável, leitura limpa de artigos, notas em Markdown, destaques e TL;DR com Claude ou ChatGPT.</span></div>
        <div class="step"><b>4. Vire projeto</b><span>Junte estudos em um <a href="#/projetos">projeto</a>, planeje com IA e gere o README para o GitHub.</span></div>
      </div>
      <div class="row row-wrap">
        <button class="btn btn-primary" type="button" data-dash="add">＋ Adicionar</button>
        <button class="btn" type="button" data-dash="add-topic">💡 Anotar um tópico</button>
        <a class="btn" href="#/config">⬆ Importar backup</a>
      </div>
    </div>`;
}

/** O próximo passo em destaque: abrir e estudar (ou começar um foco) num clique. */
function hero(it, { kicker, cta }) {
  const type = typeById(it.type);
  const cat = store.category(it.category);
  const meta = [`${cat.icon} ${cat.name}`, `${type.icon} ${type.label}`, it.estimatedMinutes ? formatMinutes(it.estimatedMinutes) : '', it.source.author || it.source.siteName || hostOf(it.url)]
    .filter(Boolean)
    .join(' · ');
  // Sem miniatura de verdade, o destaque fica só com o texto: um quadro cinza com ícone só distrairia.
  const media = it.thumbnail ? html`<a class="hero-media" href="#/item/${it.id}" tabindex="-1">${itemThumb(it, 'hero-thumb')}</a>` : '';
  return html`
    <section class="hero${media ? '' : ' no-media'}" data-item-id="${it.id}">
      ${media}
      <div class="hero-body">
        <span class="hero-kicker">${kicker}</span>
        <a class="hero-title" href="#/item/${it.id}" title="${it.title}">${it.important ? html`<span class="star">★</span> ` : ''}${it.title}</a>
        <div class="small muted ellipsis">${meta}</div>
        ${progressBar(it.progress.percent)}
        <div class="row row-wrap hero-actions">
          <a class="btn btn-primary" href="#/item/${it.id}">${cta}</a>
          <button class="btn" type="button" data-dash="focus" title="Abre o estudo e começa uma sessão de foco com pausa">⏱ Foco de ${String(store.settings().focusMinutes)} min</button>
        </div>
      </div>
    </section>`;
}

/** Seção recolhível: o resumo fica no título, os controles só aparecem ao abrir. */
function collapsible(id, title, summary, body) {
  return html`
    <details class="panel dash-more" data-panel="${id}" ${panels().has(id) ? 'open' : ''}>
      <summary><span class="dash-more-title">${title}</span><span class="small muted ellipsis">${summary}</span></summary>
      ${body}
    </details>`;
}

function template() {
  const items = store.allItems();
  if (!items.length) return welcome();
  const settings = store.settings();
  const now = Date.now();
  const active = items.filter((i) => i.status !== 'discarded');
  const doing = items.filter((i) => i.status === 'doing').sort((a, b) => (b.openedAt || b.updatedAt) - (a.openedAt || a.updatedAt));
  const reviews = items.filter((i) => isReviewDue(i, now)).sort((a, b) => a.review.nextAt - b.review.nextAt);
  const next = sortByPriority(active.filter((i) => i.status === 'todo' && i.type !== 'topic'), settings, now).slice(0, TODAY_MAX + 1);
  const due = dueCards(items, { tiredOnly: true, now });
  const freshMaterials = tiredMaterials(items).filter((x) => !x.material.seenAt).length;
  const topics = active.filter((i) => i.type === 'topic' && i.status !== 'done').length;
  const forgotten = items.filter((i) => isForgotten(i, now)).length;
  const counts = { todo: 0, doing: 0, done: 0, discarded: 0 };
  for (const i of items) counts[i.status]++;
  const doneWeek = items.filter((i) => i.status === 'done' && i.studiedAt && now - i.studiedAt < 7 * DAY_MS).length;
  const minutesWeek = Math.round(studySecondsLastDays(store.state.meta.studyLog, 7) / 60);
  // Semana zerada vira um convite, não um placar de zeros.
  const weekLine =
    doneWeek || minutesWeek
      ? `Nesta semana: ${doneWeek} ${doneWeek === 1 ? 'estudo concluído' : 'estudos concluídos'} · ${formatMinutes(minutesWeek) || '0 min'} de foco`
      : `Semana ainda em branco: um foco de ${settings.focusMinutes} min hoje já conta.`;

  // Destaque: o que está em andamento (aberto por último) ou, sem nada em andamento, a melhor sugestão.
  const heroItem = doing[0] || next[0]?.item || null;
  let heroHtml = '';
  if (doing[0]) {
    const stalled = stalledDays(doing[0], now);
    heroHtml = hero(doing[0], { kicker: `▶ Continue de onde parou${stalled >= STALLED_DAYS ? ` · parado há ${stalled} dias` : ''}`, cta: '▶ Continuar' });
  } else if (next[0]) {
    const why = next[0].reasons.slice(0, 2).join(' · ');
    heroHtml = hero(next[0].item, { kicker: `★ Sugestão para agora${why ? ` · ${why}` : ''}`, cta: '▶ Começar' });
  }

  // "Para hoje": uma lista só, na ordem do que mais rende (revisões, o que já começou, as melhores sugestões).
  const shown = new Set(heroItem ? [heroItem.id] : []);
  const rows = [];
  const add = (item, note, extraActions = '') => {
    if (rows.length >= TODAY_MAX || shown.has(item.id)) return false;
    shown.add(item.id);
    rows.push(miniRow(item, { note, extraActions, compact: true }));
    return true;
  };
  const reviewed = html`<button class="btn btn-sm" type="button" data-action="reviewed" title="Agenda a próxima revisão">Revisado</button>`;
  let reviewsShown = 0;
  for (const i of reviews.slice(0, TODAY_REVIEWS)) if (add(i, 'revisar hoje', reviewed)) reviewsShown++;
  for (const i of doing) {
    const stalled = stalledDays(i, now);
    const pct = Math.round(i.progress.percent);
    add(i, stalled >= STALLED_DAYS ? `parado há ${stalled} dias` : pct > 0 ? `em andamento · ${pct}%` : 'em andamento');
  }
  for (const x of next) add(x.item, x.reasons.slice(0, 2).join(' · ') || 'sugestão');

  // Pendências numa linha só, discreta: cada uma leva à tela que resolve.
  const cards = Math.min(due.length, SESSION_SIZE);
  const pending = [
    reviews.length > reviewsShown && { href: '#/biblioteca?review=1', text: `🔁 ${reviews.length} ${reviews.length === 1 ? 'revisão' : 'revisões'}` },
    doing.length > settings.wipLimit && {
      href: '#/biblioteca?status=doing',
      text: `◐ ${doing.length} em andamento (limite ${settings.wipLimit})`,
      title: 'Muitos estudos em paralelo: termine ou descarte um antes de começar outro',
      warn: true,
    },
    cards && { href: '#/flashcards', text: `🃏 ${cards} ${cards === 1 ? 'cartão' : 'cartões'} (~${formatMinutes(reviewMinutes(cards))})`, title: 'Flashcards vencidos dos dias cansados' },
    freshMaterials && { href: '#/cansado', text: `🧠 ${freshMaterials} ${freshMaterials === 1 ? 'material curto' : 'materiais curtos'}`, title: 'Vídeos, áudios e resumos curtos ainda não vistos' },
    topics && { href: '#/biblioteca?type=topic', text: `💡 ${topics} ${topics === 1 ? 'tópico' : 'tópicos'} para pesquisar` },
    forgotten && { href: '#/biblioteca?forgotten=1', text: `🕸️ ${forgotten} ${forgotten === 1 ? 'esquecido' : 'esquecidos'}`, title: `Salvos há mais de ${FORGOTTEN_DAYS} dias e nunca abertos: revise ou descarte` },
  ].filter(Boolean);

  const categories = store.state.meta.categories;
  const usedCats = categories.filter((c) => active.some((i) => i.category === c.id));
  const catStats = usedCats
    .map((c) => {
      const list = active.filter((i) => i.category === c.id);
      return { c, total: list.length, done: list.filter((i) => i.status === 'done').length, doing: list.filter((i) => i.status === 'doing').length };
    })
    .sort((a, b) => b.total - a.total);
  const maxTotal = Math.max(1, ...catStats.map((x) => x.total));
  const focusNames = settings.focusCategories.filter((id) => categories.some((c) => c.id === id)).map((id) => store.category(id).name);
  const prioritySummary = [settings.mainGoal ? `Objetivo: ${settings.mainGoal}` : 'Sem objetivo definido', focusNames.length ? `Foco: ${focusNames.join(', ')}` : ''].filter(Boolean).join(' · ');
  // A revisão semanal: o lembrete (de sexta a segunda, enquanto a semana não foi revisada) e as prioridades em vigor.
  const weekly = store.state.meta.weeklyReviews || [];
  const weekDue = reviewDue(weekly);
  const inForce = currentPriorities(weekly);
  const weekPriorities = inForce ? inForce.priorities.map(store.getItem).filter(Boolean) : [];
  const weekHtml =
    weekDue || weekPriorities.length
      ? html`<section class="panel dash-week">
          <header class="panel-head"><h2>📅 Semana</h2><a class="small" href="#/semana">revisão semanal</a></header>
          ${weekDue ? html`<a class="dash-week-due" href="#/semana?semana=${weekDue}"><b>Feche a semana de ${weekLabel(weekDue)}</b><span class="small muted">5 minutos: o que foi bem, o que travou e as 3 prioridades da próxima.</span></a>` : ''}
          ${weekPriorities.length
            ? html`<p class="small muted">Prioridades desta semana</p><ol class="dash-week-list">${weekPriorities.map((it) => html`<li class="${it.status === 'done' ? 'is-done' : ''}"><a href="#/item/${it.id}">${it.title}</a></li>`)}</ol>`
            : ''}
        </section>`
      : '';

  return html`
    <div class="page dash">
      <header class="page-head">
        <div>
          <h1>${greeting()}! O que vamos estudar hoje?</h1>
          <p class="muted small">${weekLine}</p>
        </div>
      </header>

      ${heroHtml}

      <section id="dash-github"></section>

      <div class="dash-cols">
      <div class="dash-main">
      ${rows.length
        ? html`<section class="panel today">
            <header class="panel-head"><h2>Para hoje</h2><a class="small" href="#/biblioteca?sort=priority">ver tudo</a></header>
            <div class="mini-list">${rows}</div>
          </section>`
        : heroHtml
          ? ''
          : html`<section class="panel">
              <h2>✨ Tudo em dia</h2>
              <p class="muted small">Nada em andamento, nada para revisar. Salve algo novo ou anote um tópico que quer estudar.</p>
              <div class="row row-wrap">
                <button class="btn btn-primary" type="button" data-dash="add">＋ Adicionar</button>
                <button class="btn" type="button" data-dash="add-topic">💡 Anotar um tópico</button>
              </div>
            </section>`}
      </div>
      <div class="dash-aside">

      ${pending.length
        ? html`<nav class="pending" aria-label="Pendências">${pending.map((p) => html`<a class="pending-item${p.warn ? ' is-warn' : ''}" href="${p.href}" title="${p.title || ''}">${p.text}</a>`)}</nav>`
        : ''}

      ${weekHtml}

      ${collapsible(
        'priorities',
        '🎯 Prioridades',
        prioritySummary,
        html`
          <div class="goal-bar">
            <span class="small muted">Objetivo principal:</span>
            <span class="grow ellipsis${settings.mainGoal ? '' : ' faint'}" title="${settings.mainGoal}">${settings.mainGoal || 'ainda não definido: a IA usa ele para dar nota de 0 a 10 a cada conteúdo'}</span>
            <button class="btn btn-sm btn-ai" type="button" data-dash="prioritize" title="Envia a lista de conteúdos para a IA dar uma nota de prioridade segundo o objetivo">🎯 Priorizar com IA</button>
          </div>
          <div class="focus-cats">
            <span class="small muted">Foco do momento (até ${MAX_FOCUS} áreas sobem na prioridade):</span>
            <div class="chips">
              ${usedCats.map((c) => {
                const on = settings.focusCategories.includes(c.id);
                return html`<button type="button" class="chip chip-toggle${on ? ' chip-cat is-on' : ''}" style="--cat:${c.color}" data-focus-cat="${c.id}" aria-pressed="${String(on)}">${c.icon} ${c.name}</button>`;
              })}
            </div>
          </div>`,
      )}

      ${collapsible(
        'map',
        '📊 Mapa por área',
        `${active.length} na biblioteca · ${counts.todo} a estudar · ${counts.doing} estudando · ${counts.done} estudados`,
        html`
          <div class="catbars">
            ${catStats.map(
              (x) => html`
                <a class="catbar" href="#/biblioteca?cat=${x.c.id}">
                  <span class="catbar-label ellipsis">${x.c.icon} ${x.c.name}</span>
                  <span class="catbar-track">
                    <span class="cb-seg cb-done" style="width:${(x.done / maxTotal) * 100}%;background:${x.c.color}"></span>
                    <span class="cb-seg cb-doing" style="width:${(x.doing / maxTotal) * 100}%;background:${x.c.color}"></span>
                    <span class="cb-seg cb-todo" style="width:${((x.total - x.done - x.doing) / maxTotal) * 100}%;background:${x.c.color}"></span>
                  </span>
                  <span class="catbar-count">${x.done}/${x.total}</span>
                </a>`,
            )}
          </div>`,
      )}
      </div>
      </div>
    </div>`;
}

export function render(view) {
  // O quadro do GitHub é montado uma vez e volta para o lugar a cada redesenho do Painel (não lê tudo de novo).
  const board = document.createElement('section');
  const unmountBoard = mountGithubBoard(board);
  const draw = () => {
    view.innerHTML = String(template());
    view.querySelector('#dash-github')?.replaceWith(board);
  };
  draw();
  const unbind = bindItemActions(view);
  const onClick = async (event) => {
    const focusChip = event.target.closest('[data-focus-cat]');
    if (focusChip) {
      const id = focusChip.dataset.focusCat;
      const current = store.settings().focusCategories;
      if (!current.includes(id) && current.length >= MAX_FOCUS) {
        toast(`Escolha no máximo ${MAX_FOCUS} áreas de foco: foco demais é foco nenhum.`);
        return;
      }
      await store.updateSettings({ focusCategories: current.includes(id) ? current.filter((c) => c !== id) : [...current, id] });
      return;
    }
    if (event.target.closest('[data-dash="focus"]')) {
      const id = event.target.closest('[data-item-id]')?.dataset.itemId;
      if (!id) return;
      startFocus(id);
      location.hash = `#/item/${id}`;
      return;
    }
    if (event.target.closest('[data-dash="add"]')) await openAddDialog('links');
    else if (event.target.closest('[data-dash="add-topic"]')) await openAddDialog('topic');
    else if (event.target.closest('[data-dash="prioritize"]')) await runAiPrioritization();
  };
  // "toggle" não sobe pela árvore: só na fase de captura dá para ouvir todos os <details> da tela.
  const onToggle = (event) => {
    const panel = event.target;
    if (panel instanceof HTMLDetailsElement && panel.dataset.panel) rememberPanel(panel.dataset.panel, panel.open);
  };
  view.addEventListener('click', onClick);
  view.addEventListener('toggle', onToggle, true);
  const unsubscribe = store.subscribe(draw);
  return () => {
    unbind();
    unmountBoard();
    view.removeEventListener('click', onClick);
    view.removeEventListener('toggle', onToggle, true);
    unsubscribe();
  };
}
