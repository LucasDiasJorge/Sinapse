import { html } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions } from '../components.js';
import { sortByPriority, isReviewDue, isTiredItem, tiredMaterials, isForgotten, needsTriage, stalledDays, studySecondsLastDays, STALLED_DAYS, FORGOTTEN_DAYS } from '../../lib/insights.js';
import { dueCards, reviewMinutes, SESSION_SIZE } from '../../lib/flashcards.js';
import { formatMinutes, relativeTime, DAY_MS } from '../../lib/util.js';
import { toast } from '../ui.js';
import { openAddDialog } from '../add.js';
import { runAiPrioritization } from '../actions.js';

const MAX_FOCUS = 3;

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

function welcome() {
  return html`
    <div class="page welcome">
      <h1>Bem-vindo à Estudoteca 📚</h1>
      <p class="lead">Vídeos, cursos, artigos e documentação de computação num lugar só, organizados por área, para estudar sem se perder.</p>
      <div class="welcome-grid">
        <div class="step"><b>1. Salve</b><span>Clique no ícone da extensão em qualquer página, use <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> ou o botão direito → <em>Salvar página</em>. Muitas abas abertas? No popup, <em>Salvar todas</em> (e feche as abas). PDFs de livros, vídeos e tópicos para pesquisar depois entram pelo <em>＋ Adicionar</em>.</span></div>
        <div class="step"><b>2. Organize</b><span>A categoria principal e as subcategorias são sugeridas pelo conteúdo. Na <a href="#/triagem">Triagem</a> você decide em segundos: importante, depois ou descartável.</span></div>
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

function section(title, href, body, empty) {
  return html`
    <section class="panel">
      <header class="panel-head"><h2>${title}</h2>${href ? html`<a class="small" href="${href}">ver todos</a>` : ''}</header>
      ${body || html`<p class="muted small">${empty}</p>`}
    </section>`;
}

function template() {
  const items = store.allItems();
  if (!items.length) return welcome();
  const settings = store.settings();
  const now = Date.now();
  const active = items.filter((i) => i.status !== 'discarded');
  const doing = items.filter((i) => i.status === 'doing').sort((a, b) => (b.openedAt || b.updatedAt) - (a.openedAt || a.updatedAt));
  const reviews = items.filter((i) => isReviewDue(i, now)).sort((a, b) => a.review.nextAt - b.review.nextAt);
  const next = sortByPriority(active.filter((i) => i.status === 'todo' && i.type !== 'topic'), settings, now).slice(0, 6);
  const quick = sortByPriority(items.filter(isTiredItem), settings, now)
    .sort((a, b) => Number(b.item.tired) - Number(a.item.tired) || b.score - a.score)
    .slice(0, 4);
  const due = dueCards(items, { tiredOnly: true, now });
  const freshMaterials = tiredMaterials(items).filter((x) => !x.material.seenAt).length;
  const topics = active
    .filter((i) => i.type === 'topic' && i.status !== 'done')
    .sort((a, b) => Number(b.important) - Number(a.important) || b.createdAt - a.createdAt);
  const triage = items.filter(needsTriage).length;
  const forgotten = items.filter((i) => isForgotten(i, now)).length;
  const counts = { todo: 0, doing: 0, done: 0, discarded: 0 };
  for (const i of items) counts[i.status]++;
  const doneWeek = items.filter((i) => i.status === 'done' && i.studiedAt && now - i.studiedAt < 7 * DAY_MS).length;
  const minutesWeek = Math.round(studySecondsLastDays(store.state.meta.studyLog, 7) / 60);
  const wip = doing.length > settings.wipLimit;

  let tip = 'Escolha um item em "Próximos passos" e comece um foco curto. Pouco e todo dia vence muito de vez em quando.';
  if (wip) tip = `Você tem ${doing.length} estudos em andamento (limite sugerido: ${settings.wipLimit}). Termine ou descarte um antes de começar outro.`;
  else if (reviews.length) tip = `${reviews.length} revisão(ões) para hoje: revisar fixa muito mais do que ver algo novo.`;
  else if (triage > 5) tip = `${triage} itens novos sem triagem. Leve 2 minutos para decidir o que importa.`;

  const usedCats = store.state.meta.categories.filter((c) => active.some((i) => i.category === c.id));
  const catStats = usedCats
    .map((c) => {
      const list = active.filter((i) => i.category === c.id);
      return { c, total: list.length, done: list.filter((i) => i.status === 'done').length, doing: list.filter((i) => i.status === 'doing').length };
    })
    .sort((a, b) => b.total - a.total);
  const maxTotal = Math.max(1, ...catStats.map((x) => x.total));

  return html`
    <div class="page">
      <header class="page-head">
        <div>
          <h1>${greeting()}! O que vamos estudar hoje?</h1>
          <p class="muted">${tip}</p>
        </div>
        <div class="row">
          <button class="btn" type="button" data-dash="add">＋ Adicionar</button>
          ${triage ? html`<a class="btn btn-primary" href="#/triagem">🧹 Triagem (${triage})</a>` : ''}
        </div>
      </header>

      <section class="stats">
        <a class="stat" href="#/biblioteca"><b>${active.length}</b><span>na biblioteca</span></a>
        <a class="stat" href="#/biblioteca?status=todo"><b>${counts.todo}</b><span>a estudar</span></a>
        <a class="stat${wip ? ' is-warn' : ''}" href="#/biblioteca?status=doing"><b>${counts.doing}</b><span>estudando${wip ? ' ⚠' : ''}</span></a>
        <a class="stat" href="#/biblioteca?status=done"><b>${counts.done}</b><span>estudados · ${doneWeek} na semana</span></a>
        <div class="stat"><b>${formatMinutes(minutesWeek) || '0 min'}</b><span>de foco em 7 dias</span></div>
      </section>

      <section class="goal-bar">
        <span class="small muted">🎯 Objetivo principal:</span>
        <span class="grow ellipsis${settings.mainGoal ? '' : ' faint'}" title="${settings.mainGoal}">${settings.mainGoal || 'ainda não definido: a IA usa ele para dar nota de 0 a 10 a cada conteúdo'}</span>
        <button class="btn btn-sm btn-ai" type="button" data-dash="prioritize" title="Envia a lista de conteúdos para a IA dar uma nota de prioridade segundo o objetivo">🎯 Priorizar com IA</button>
      </section>

      <section class="focus-cats">
        <span class="small muted">Foco do momento (até ${MAX_FOCUS} áreas sobem na prioridade):</span>
        <div class="chips">
          ${usedCats.map((c) => {
            const on = settings.focusCategories.includes(c.id);
            return html`<button type="button" class="chip chip-toggle${on ? ' chip-cat is-on' : ''}" style="--cat:${c.color}" data-focus-cat="${c.id}">${c.icon} ${c.name}</button>`;
          })}
        </div>
      </section>

      ${forgotten ? html`<div class="callout">🕸️ ${forgotten} item(ns) salvos há mais de ${FORGOTTEN_DAYS} dias e nunca abertos. <a href="#/biblioteca?forgotten=1">Revise ou descarte</a>: guardar não é estudar.</div>` : ''}

      <div class="dash-grid">
        ${section(
          '▶ Continuar de onde parei',
          '#/biblioteca?status=doing',
          doing.length
            ? html`<div class="mini-list">${doing.slice(0, 6).map((i) => {
                const stalled = stalledDays(i, now);
                return miniRow(i, { note: stalled >= STALLED_DAYS ? `parado há ${stalled} dias` : '' });
              })}</div>`
            : '',
          'Nada em andamento. Abra um item e comece: ele aparece aqui para você não esquecer.',
        )}
        ${section(
          '★ Próximos passos',
          '#/biblioteca?sort=priority',
          next.length ? html`<div class="mini-list">${next.map((x) => miniRow(x.item, { note: x.reasons.slice(0, 2).join(' · ') }))}</div>` : '',
          'Sem pendências. Salve algo novo ou revise o que já estudou.',
        )}
        ${section(
          '🔁 Revisar hoje',
          '#/biblioteca?review=1',
          reviews.length
            ? html`<div class="mini-list">${reviews.slice(0, 6).map((i) =>
                miniRow(i, { extraActions: html`<button class="btn btn-sm" type="button" data-action="reviewed" title="Agenda a próxima revisão">Revisado</button>` }),
              )}</div>`
            : '',
          'Nenhuma revisão vencida. Ao marcar algo como estudado, a revisão é agendada (3, 7, 21 e 60 dias).',
        )}
        ${section(
          '⚡ Para dias cansados (até 15 min)',
          '#/cansado',
          due.length || freshMaterials || quick.length
            ? html`
              <div class="row row-wrap tired-summary">
                ${due.length ? html`<a class="btn btn-sm btn-primary" href="#/flashcards">🃏 Revisar ${String(Math.min(due.length, SESSION_SIZE))} cartões (~${formatMinutes(reviewMinutes(Math.min(due.length, SESSION_SIZE)))})</a>` : ''}
                ${freshMaterials ? html`<a class="btn btn-sm" href="#/cansado">🧠 ${String(freshMaterials)} vídeo(s) e resumo(s) curtos</a>` : ''}
              </div>
              ${quick.length ? html`<div class="mini-list">${quick.map((x) => miniRow(x.item, { note: x.item.tired ? '⚡ associado' : '' }))}</div>` : ''}`
            : '',
          'Associe conteúdos com o ⚡ ou traga flashcards, resumos e vídeos curtos do Gemini Notebook pela aba 🧠 Materiais de um estudo.',
        )}
        ${section(
          '💡 Tópicos para pesquisar',
          topics.length ? '#/biblioteca?type=topic' : '',
          topics.length
            ? html`<div class="mini-list">${topics.slice(0, 5).map((t) => miniRow(t, { note: t.links.length ? `${t.links.length} fonte(s)` : `anotado ${relativeTime(t.createdAt)}` }))}</div>`
            : '',
          html`Viu algo e quer estudar depois, sem fonte ainda? <button class="btn btn-sm" type="button" data-dash="add-topic">💡 Anotar um tópico</button> (também pelo popup ou selecionando um texto → botão direito).`,
        )}
      </div>

      <section class="panel">
        <header class="panel-head"><h2>📊 Mapa por área</h2><span class="small muted">estudados / total · clique para filtrar</span></header>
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
        </div>
      </section>
    </div>`;
}

export function render(view) {
  const draw = () => {
    view.innerHTML = String(template());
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
    if (event.target.closest('[data-dash="add"]')) await openAddDialog('links');
    else if (event.target.closest('[data-dash="add-topic"]')) await openAddDialog('topic');
    else if (event.target.closest('[data-dash="prioritize"]')) await runAiPrioritization();
  };
  view.addEventListener('click', onClick);
  const unsubscribe = store.subscribe(draw);
  return () => {
    unbind();
    view.removeEventListener('click', onClick);
    unsubscribe();
  };
}
