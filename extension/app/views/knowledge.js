// 🧠 O que eu sei: pergunte "o que eu sei sobre X?" e veja os seus próprios trechos (anotações, notas e destaques dos
// estudos, aulas e, por último, o texto do material salvo), cada um com o link para abrir. Embaixo, para onde vai o
// seu tempo, área por área, comparado ao que a trilha do objetivo pede. As regras ficam em lib/knowledge.js.
import { html, raw } from '../../lib/dom.js';
import { escapeHtml } from '../../lib/util.js';
import { askMyData, areaTime, markTerms } from '../../lib/knowledge.js';
import { hoursText } from '../../lib/weekly.js';
import { loadPlan } from '../../lib/plan-store.js';
import { allLessons, areaById, loadCatalog } from '../course/catalog.js';
import * as store from '../store.js';

const KINDS = {
  note: ['🗒', 'Suas anotações'],
  study: ['🖍', 'Suas notas e destaques'],
  lesson: ['🎓', 'Aulas'],
  task: ['✅', 'Tarefas dos projetos'],
  content: ['📄', 'No material salvo'],
};
const PER_KIND = { note: 6, study: 6, lesson: 5, task: 4, content: 5 };
const EXAMPLES = ['cache', 'idempotência', 'isolamento de transações', 'testes', 'kafka'];

function linkOf(doc, question) {
  if (doc.kind === 'content' || doc.kind === 'study') return `#/item/${doc.ref.id}`;
  if (doc.kind === 'note') return `#/anotacoes?q=${encodeURIComponent(question)}`;
  if (doc.kind === 'lesson') return `#/aula/${doc.ref.id}`;
  return `#/projeto/${doc.ref.project.id}`;
}

function answerHtml(question, found) {
  if (!question) return html`<p class="muted small">Exemplos: ${EXAMPLES.map((ex, i) => html`${i ? ', ' : ''}<a href="#/saber?q=${encodeURIComponent(ex)}">${ex}</a>`)}.</p>`;
  if (!found.terms.length) return html`<p class="muted">Escreva o assunto: “o que eu sei sobre <b>cache</b>?”.</p>`;
  if (!found.results.length) return html`<p class="muted">Nada sobre <b>${found.terms.join(' ')}</b> nas suas anotações, estudos e aulas. Um bom assunto para estudar.</p>`;
  const counts = Object.keys(KINDS).map((kind) => [kind, found.results.filter((r) => r.doc.kind === kind)]).filter(([, list]) => list.length);
  const mine = found.results.filter((r) => r.doc.kind === 'note' || r.doc.kind === 'study').length;
  return html`
    <p class="kn-sum muted small">${String(found.results.length)} lugar(es) falam de <b>${found.terms.join(' ')}</b>${mine ? html` · ${String(mine)} escrito(s) ou marcado(s) por você` : ' · nenhum escrito por você ainda'}.</p>
    ${counts.map(
      ([kind, list]) => html`<section class="kn-group">
        <h2 class="kn-group-title">${KINDS[kind][0]} ${KINDS[kind][1]} <span class="muted small">${String(list.length)}</span></h2>
        ${list.slice(0, PER_KIND[kind]).map(
          (r) => html`<a class="kn-hit" href="${linkOf(r.doc, question)}">
            <b class="kn-hit-title ellipsis">${r.doc.kind === 'task' ? r.doc.ref.task.text : r.doc.ref?.title || r.doc.title}</b>
            ${r.passages.map((p) => html`<span class="kn-passage">${raw(markTerms(escapeHtml(p.text), found.terms))}</span>`)}
          </a>`,
        )}
      </section>`,
    )}`;
}

function barRow(row) {
  const area = areaById(row.id) || { name: row.id, icon: '📚' };
  const you = Math.round(row.share * 100);
  const goal = Math.round(row.goalShare * 100);
  const behind = row.goalShare > 0 && row.gap > 0.1;
  const ahead = row.goalShare === 0 && row.share > 0.15;
  return html`<div class="kn-area${behind ? ' is-behind' : ''}" title="${area.name}: ${hoursText(row.focusSeconds)} de foco e ${hoursText(row.lessonSeconds)} de aula${row.goalLessons ? `; ${row.goalLessons} aula(s) na trilha do objetivo` : ''}">
    <span class="kn-area-name ellipsis">${area.icon} ${area.name}</span>
    <span class="kn-bars">
      <span class="kn-bar is-you"><i style="width:${String(you)}%"></i></span>
      <span class="kn-bar is-goal"><i style="width:${String(goal)}%"></i></span>
    </span>
    <span class="kn-area-num">${hoursText(row.seconds)} · ${String(you)}%</span>
    <span class="kn-area-goal">${row.goalShare ? `${goal}%` : '—'}</span>
    <span class="kn-area-tag">${behind ? '↑ estude mais' : ahead ? 'fora do objetivo' : ''}</span>
  </div>`;
}

function timeHtml(rows, trail) {
  const goal = store.settings().mainGoal;
  if (!rows.length) return html`<p class="muted small">Ainda sem tempo registrado: os focos nos estudos e as aulas lidas aparecem aqui.</p>`;
  const behind = rows.filter((r) => r.goalShare > 0 && r.gap > 0.1).sort((a, b) => b.gap - a.gap)[0];
  const behindName = behind ? areaById(behind.id)?.name || behind.id : '';
  return html`
    ${goal ? html`<p class="muted small">Objetivo: <b>${goal}</b>${trail?.lessons?.length ? ` · trilha com ${trail.lessons.length} aulas` : ' · sem trilha ainda (o plano diário monta a trilha)'}</p>` : ''}
    ${behind ? html`<p class="kn-advice">O objetivo pede <b>${String(Math.round(behind.goalShare * 100))}%</b> em ${behindName}, e você dedicou <b>${String(Math.round(behind.share * 100))}%</b>. É a área para a próxima sessão.</p>` : ''}
    <div class="kn-areas">
      <div class="kn-area kn-area-head muted small"><span>Área</span><span><i class="kn-key is-you"></i> você <i class="kn-key is-goal"></i> objetivo</span><span>Seu tempo</span><span>Objetivo</span><span></span></div>
      ${rows.map(barRow)}
    </div>
    <p class="muted small">Seu tempo = focos nos estudos de cada área + aulas lidas (pela duração da aula). Objetivo = quanto da trilha do objetivo é de cada área.</p>`;
}

export function render(view, route) {
  let question = (route?.params?.get('q') || '').trim();
  let docs = null;
  let plan = { trail: null };
  let alive = true;
  let timer = 0;

  view.innerHTML = String(html`
    <div class="page kn">
      <header class="page-head"><div><h1>🧠 O que eu sei</h1><p class="muted small">Pergunte aos seus dados: as respostas são os seus próprios trechos.</p></div></header>
      <form class="kn-ask" data-kn="form">
        <input class="input" type="search" name="q" value="${question}" placeholder="O que eu sei sobre… (ex.: cache, idempotência)" autocomplete="off" spellcheck="false" aria-label="O que eu sei sobre">
      </form>
      <div class="kn-answer" data-kn="answer"><p class="muted">Lendo os seus dados…</p></div>
      <section class="kn-time">
        <h2>⏱ Para onde vai o seu tempo</h2>
        <div data-kn="time"><p class="muted small">Calculando…</p></div>
      </section>
    </div>`);
  const input = view.querySelector('input[name="q"]');
  const answerEl = view.querySelector('[data-kn="answer"]');
  const timeEl = view.querySelector('[data-kn="time"]');

  const drawAnswer = () => {
    if (!alive || !docs) return;
    answerEl.innerHTML = String(answerHtml(question, question ? askMyData(docs, question, { limit: 80 }) : { terms: [], results: [] }));
  };
  const drawTime = () => {
    if (!alive) return;
    const rows = areaTime({ items: store.allItems(), lessons: allLessons(), progress: store.state.meta.course || {}, trail: plan.trail });
    timeEl.innerHTML = String(timeHtml(rows, plan.trail));
  };
  const loadDocs = async () => {
    const { allDocs } = await import('../deep-search.js');
    docs = await allDocs();
    drawAnswer();
  };

  loadCatalog()
    .catch(() => null)
    .then(() => drawTime());
  loadPlan()
    .then((p) => {
      plan = p;
      drawTime();
    })
    .catch(() => {});
  loadDocs().catch(() => (answerEl.innerHTML = String(html`<p class="muted">Não deu para ler os dados agora.</p>`)));

  const onInput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      question = input.value.trim();
      history.replaceState(null, '', question ? `#/saber?q=${encodeURIComponent(question)}` : '#/saber');
      drawAnswer();
    }, 200);
  };
  const onSubmit = (event) => {
    event.preventDefault();
    clearTimeout(timer);
    question = input.value.trim();
    drawAnswer();
  };
  input.addEventListener('input', onInput);
  view.querySelector('form').addEventListener('submit', onSubmit);
  const unsubscribe = store.subscribe((change) => {
    if (change.meta || change.items.length) drawTime();
    if (change.items.length || change.notes?.length) loadDocs().catch(() => {});
  });
  if (!question) input.focus();
  return () => {
    alive = false;
    clearTimeout(timer);
    unsubscribe();
  };
}
