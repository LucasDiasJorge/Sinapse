// 📅 Revisão semanal: os números da semana (foco por dia, estudos concluídos e salvos, anotações, cartões revisados,
// projetos que andaram, commits), a reflexão em três perguntas e as 3 prioridades da semana seguinte, que aparecem no
// Painel. Navega entre as semanas; as revisões anteriores ficam na lista. O texto se salva sozinho; "Concluir a revisão"
// marca a semana como revisada. As regras ficam em lib/weekly.js.
import { html } from '../../lib/dom.js';
import { debounce, formatDate, todayKey } from '../../lib/util.js';
import { MAX_PRIORITIES, hoursText, normalizeWeeklyReview, shiftWeek, weekLabel, weekStart, weekSummary } from '../../lib/weekly.js';
import { allDays, readContributions } from '../../lib/contribution-cache.js';
import * as store from '../store.js';
import { pickItems, toast } from '../ui.js';

const QUESTIONS = [
  ['wentWell', 'O que foi bem?', 'Ex.: terminei o capítulo de replicação, fiz 4 focos seguidos na terça.'],
  ['blocked', 'O que travou?', 'Ex.: perdi a quinta inteira no celular; não entendi isolamento de transações.'],
  ['change', 'O que muda na próxima semana?', 'Ex.: estudar de manhã, antes do trabalho; fazer o kata de testes.'],
];
const DAY_NAMES = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

const reviewOf = (week, meta = store.state.meta) => (meta.weeklyReviews || []).find((r) => r.week === week) || normalizeWeeklyReview({ week });

/** Grava a revisão da semana (patch sobre a atual); a mais nova vale na sincronização. */
const saveReview = (week, patch) =>
  store.updateMeta((meta) => {
    const others = (meta.weeklyReviews || []).filter((r) => r.week !== week);
    meta.weeklyReviews = [normalizeWeeklyReview({ ...reviewOf(week, meta), ...patch, week, updatedAt: Date.now() }), ...others];
  }, 'weekly');

function kpi(label, value, sub = '', tone = '') {
  return html`<div class="wk-kpi ${tone}"><span class="wk-kpi-label">${label}</span><b class="wk-kpi-value">${value}</b>${sub ? html`<span class="wk-kpi-sub">${sub}</span>` : ''}</div>`;
}

function chart(days) {
  const max = Math.max(1500, ...days.map((d) => d.seconds));
  const today = todayKey();
  return html`<div class="wk-chart" role="img" aria-label="Foco por dia: ${days.map((d, i) => `${DAY_NAMES[i]} ${hoursText(d.seconds)}`).join(', ')}">
    ${days.map(
      (d, i) => html`<div class="wk-day${d.key === today ? ' is-today' : ''}" title="${DAY_NAMES[i]}, ${d.key.slice(8)}/${d.key.slice(5, 7)}: ${hoursText(d.seconds)} de foco${d.commits != null ? `, ${d.commits} contribuição(ões) no GitHub` : ''}">
        <span class="wk-bar"><i style="height:${String(Math.round((d.seconds / max) * 100))}%"></i></span>
        <span class="wk-day-name">${DAY_NAMES[i]}</span>
        ${d.commits != null ? html`<span class="wk-commit${d.commits ? ' is-on' : ''}" aria-hidden="true"></span>` : ''}
      </div>`,
    )}
  </div>`;
}

export function render(view, route) {
  let week = /^\d{4}-\d{2}-\d{2}$/.test(route?.params?.get('semana') || '') ? weekStart(new Date(`${route.params.get('semana')}T12:00:00`)) : weekStart();
  let contributions = null;
  let alive = true;

  const draw = () => {
    const thisWeek = weekStart();
    const summary = weekSummary(week, { items: store.allItems(), notes: store.allNotes(), projects: store.allProjects(), studyLog: store.state.meta.studyLog, contributions });
    const previous = weekSummary(shiftWeek(week, -1), { studyLog: store.state.meta.studyLog });
    const delta = summary.focusSeconds - previous.focusSeconds;
    const review = reviewOf(week);
    const priorities = review.priorities.map(store.getItem).filter(Boolean);
    const past = (store.state.meta.weeklyReviews || []).filter((r) => r.doneAt && r.week !== week).slice(0, 12);
    view.innerHTML = String(html`
      <div class="page wk">
        <header class="page-head">
          <div>
            <h1>📅 Revisão da semana</h1>
            <p class="muted small">${weekLabel(week)}${week === thisWeek ? ' · esta semana' : week === shiftWeek(thisWeek, -1) ? ' · semana passada' : ''}${review.doneAt ? ` · revisada em ${formatDate(review.doneAt)}` : ''}</p>
          </div>
          <div class="row">
            <button class="btn btn-sm" type="button" data-wk="prev" title="Semana anterior">‹</button>
            ${week !== thisWeek ? html`<button class="btn btn-sm" type="button" data-wk="today">Esta semana</button>` : ''}
            <button class="btn btn-sm" type="button" data-wk="next" title="Semana seguinte" ${week >= thisWeek ? 'disabled' : ''}>›</button>
          </div>
        </header>

        <section class="wk-kpis">
          ${kpi('Foco', hoursText(summary.focusSeconds), previous.focusSeconds || summary.focusSeconds ? `${delta >= 0 ? '▲' : '▼'} ${hoursText(Math.abs(delta))} que a anterior` : '', delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : '')}
          ${kpi('Dias com foco', `${summary.activeDays} de 7`)}
          ${kpi('Estudos concluídos', String(summary.studied.length), `${summary.added} salvo(s)`)}
          ${kpi('Anotações', String(summary.notes))}
          ${kpi('Cartões revisados', String(summary.cards))}
          ${kpi('Commits', summary.commits == null ? '—' : String(summary.commits), summary.commits == null ? 'abra o quadro do GitHub no Painel' : 'contribuições no GitHub')}
        </section>

        <div class="wk-cols">
          <section class="panel">
            <header class="panel-head"><h2>Foco por dia</h2>${contributions ? html`<span class="small muted"><span class="wk-commit is-on"></span> dia com commit</span>` : ''}</header>
            ${chart(summary.days)}
            ${summary.studied.length ? html`<h3 class="section-title">✓ Concluídos</h3><ul class="wk-list">${summary.studied.map((it) => html`<li><a href="#/item/${it.id}">${it.title}</a></li>`)}</ul>` : ''}
            ${summary.projects.length ? html`<h3 class="section-title">🚀 Projetos que andaram</h3><ul class="wk-list">${summary.projects.slice(0, 8).map((p) => html`<li><a href="#/projeto/${p.id}">${p.name}</a></li>`)}</ul>` : ''}
          </section>

          <section class="panel">
            <header class="panel-head"><h2>Reflexão</h2><span class="small faint" id="wk-saved">salva sozinha</span></header>
            ${QUESTIONS.map(([key, label, hint]) => html`<div class="field"><label class="field-label" for="wk-${key}">${label}</label><textarea id="wk-${key}" data-wk-text="${key}" rows="3" placeholder="${hint}">${review[key]}</textarea></div>`)}
            <h3 class="section-title">🎯 Prioridades da próxima semana</h3>
            <p class="small muted">Até ${String(MAX_PRIORITIES)} estudos. Eles aparecem no Painel durante a semana seguinte.</p>
            <ol class="wk-priorities">
              ${priorities.map((it) => html`<li><a href="#/item/${it.id}">${it.title}</a><button class="icon-btn" type="button" data-wk-remove="${it.id}" title="Tirar das prioridades" aria-label="Tirar ${it.title} das prioridades">×</button></li>`)}
            </ol>
            ${priorities.length < MAX_PRIORITIES ? html`<button class="btn btn-sm" type="button" data-wk="pick">＋ Escolher ${priorities.length ? 'mais' : 'as prioridades'}</button>` : ''}
            <div class="row wk-done">
              <button class="btn ${review.doneAt ? '' : 'btn-primary'}" type="button" data-wk="done">${review.doneAt ? '✓ Revisada (atualizar)' : '✓ Concluir a revisão'}</button>
            </div>
          </section>
        </div>

        ${past.length
          ? html`<section class="panel"><h2>Revisões anteriores</h2><ul class="wk-list wk-past">${past.map((r) => html`<li><a href="#/semana?semana=${r.week}">${weekLabel(r.week)}</a><span class="small muted">${[r.wentWell, r.blocked, r.change].filter(Boolean).map((t) => t.split('\n')[0]).join(' · ').slice(0, 140)}</span></li>`)}</ul></section>`
          : ''}
      </div>`);
  };

  const flagSaved = () => {
    const el = view.querySelector('#wk-saved');
    if (el) el.textContent = 'salva';
  };
  // Os campos editados desde a última gravação: vão todos juntos (o debounce só guarda a última chamada).
  let pending = {};
  let pendingWeek = week;
  const saveText = debounce(async () => {
    const patch = pending;
    pending = {};
    if (!Object.keys(patch).length) return;
    await saveReview(pendingWeek, patch);
    flagSaved();
  }, 500);

  const onInput = (e) => {
    const key = e.target.dataset.wkText;
    if (!key) return;
    pendingWeek = week;
    pending[key] = e.target.value;
    saveText();
  };
  const go = (next) => {
    saveText.flush();
    week = next;
    history.replaceState(null, '', `#/semana?semana=${week}`);
    draw();
  };
  const onClick = async (e) => {
    const remove = e.target.closest('[data-wk-remove]')?.dataset.wkRemove;
    if (remove) {
      await saveReview(week, { priorities: reviewOf(week).priorities.filter((id) => id !== remove) });
      draw();
      return;
    }
    const action = e.target.closest('[data-wk]')?.dataset.wk;
    if (action === 'prev') go(shiftWeek(week, -1));
    else if (action === 'next') go(shiftWeek(week, 1));
    else if (action === 'today') go(weekStart());
    else if (action === 'pick') {
      const current = reviewOf(week).priorities;
      const ids = await pickItems({ title: 'Prioridades da próxima semana', exclude: new Set(current), okLabel: 'Escolher' });
      if (!ids?.length) return;
      await saveReview(week, { priorities: [...current, ...ids].slice(0, MAX_PRIORITIES) });
      if (current.length + ids.length > MAX_PRIORITIES) toast(`Ficaram as ${MAX_PRIORITIES} primeiras: menos prioridades, mais foco.`);
      draw();
    } else if (action === 'done') {
      saveText.flush();
      await saveReview(week, { doneAt: Date.now() });
      toast('📅 Semana revisada. As prioridades aparecem no Painel.', { type: 'ok' });
      draw();
    }
  };

  draw();
  // Os commits da semana vêm do cache do quadro do GitHub (sem ir à rede); sem ele, o card mostra "—".
  readContributions()
    .then((cache) => {
      const days = allDays(cache);
      if (!alive || !Object.keys(days).length) return;
      contributions = days;
      draw();
    })
    .catch(() => {});
  view.addEventListener('input', onInput);
  view.addEventListener('click', onClick);
  const unsubscribe = store.subscribe((change) => {
    // O texto sendo escrito não é redesenhado (a gravação dele também dispara esta mudança).
    if (change.origin !== 'weekly' && (change.meta || change.items.length || change.notes?.length)) draw();
  });
  return () => {
    alive = false;
    saveText.flush();
    view.removeEventListener('input', onInput);
    view.removeEventListener('click', onClick);
    unsubscribe();
  };
}
