// Curso interativo da aba Estudar, em três níveis, um por tela:
//  - entrada (#/estudar): "Continuar" e as trilhas, uma por área da biblioteca, com o progresso;
//  - trilha (#/trilha/<área>): as aulas na ordem de estudar, em etapas, e os estudos da área que ainda não viraram aula, cada um com
//    "Criar aula" (o Claude Code escreve a aula pelo host local; ver course/jobs.js);
//  - aula (#/aula/<id>?passo=N): o texto do passo à esquerda e o diagrama com os números à direita; ← e → trocam de passo.
// O progresso vai para meta.course, que sincroniza com o workspace como o resto.
import { html, raw } from '../../lib/dom.js';
import { formatMinutes, normalizeText, uid } from '../../lib/util.js';
import { lessonTakeaways, practiceTaskText, projectsForLesson } from '../../lib/practice.js';
import { createProject } from '../../lib/db.js';
import { ideaCard } from '../../lib/idea-card.js';
import { ideaProject, ideaTasks, lessonIdeas } from '../../lib/ideas.js';
import { perfProfile } from '../../lib/performance.js';
import { typeById } from '../../lib/taxonomy.js';
import { advanceProgress, CALLOUTS, CHAPTERS, courseSummary, isWaiting, LEVELS, lessonState, missingBefore, nextLesson, resetProgress, warmUp } from '../../lib/course.js';
import * as store from '../store.js';
import { emptyState } from '../components.js';
import { setImmersive } from '../shell.js';
import { confirmDialog, toast } from '../ui.js';
import { call, refreshLessons } from '../sync.js';
import { allLessons, areaById, areas, findLesson, lessonErrors, lessonsOfArea, loadCatalog, sequenceOf, topicsOf } from '../course/catalog.js';
import { batchCandidates, batchState, cancelQueue, jobOf, onJobsChange, openBatchDialog, openCreateDialog, runningJobs } from '../course/jobs.js';
import { createScene } from '../course/scene.js';
import { articleHtml, checkHtml, mountFigures, reviewHtml } from '../course/article.js';
import { guessAnswerHtml, guessHtml, pickGuess } from '../course/guess.js';
import { loadPlan, refreshPlanFiles } from '../../lib/plan-store.js';
import { trailState } from '../../lib/daily.js';

const SAVE_MS = 400;
const MODE_KEY = 'sinapse:aula-modo';
const BLOCK = /^\s*<(ul|ol|pre|table|div|figure|blockquote|p)\b/;
const progressOf = () => store.state.meta.course || {};
const levelLabel = (lesson) => LEVELS[lesson.level] || '';
const areaStyle = (area) => (area?.color ? raw(`style="--tone:${area.color}"`) : '');

// ---------- HTML das aulas ----------
// As aulas do workspace são escritas pelo Claude Code a partir de páginas da web: o HTML dos textos passa por uma
// lista fechada de tags e classes (as que a tela usa) antes de entrar na página.
const LESSON_TAGS = new Set(['b', 'strong', 'i', 'em', 'code', 'pre', 'span', 'ul', 'ol', 'li', 'p', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub', 'small', 'kbd', 'blockquote']);
const LESSON_CLASSES = { span: /^term$/, ul: /^takeaways$/, table: /^compare$/, code: /^language-[\w+#.-]+$/ };

export function cleanLessonHtml(source) {
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, 'text/html');
  const walk = (node, out) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) out.append(child.textContent);
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      if (['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template'].includes(tag)) continue;
      if (!LESSON_TAGS.has(tag)) {
        walk(child, out);
        continue;
      }
      const copy = document.createElement(tag);
      const classes = String(child.getAttribute('class') || '').split(/\s+/).filter((c) => LESSON_CLASSES[tag]?.test(c));
      if (classes.length) copy.className = classes.join(' ');
      walk(child, copy);
      out.append(copy);
    }
  };
  const box = document.createElement('div');
  walk(doc.body, box);
  return box.innerHTML;
}
const lessonHtml = (lesson, text) => raw(lesson.origin === 'workspace' ? cleanLessonHtml(text) : text);

// ---------- entrada da aba ----------

/** "Depois de: …", nas aulas que pedem outra antes. */
const waitingText = (lesson) =>
  isWaiting(lesson, allLessons(), progressOf()) ? `Depois de: ${missingBefore(lesson, allLessons(), progressOf()).map((other) => other.title).join(' · ')}` : '';

function lessonCard(lesson, progress, area, position) {
  const waiting = waitingText(lesson);
  const state = lessonState(progress);
  const total = lesson.steps.length;
  const reached = progress ? Math.min(total, progress.seen + 1) : 0;
  const status = state === 'done' ? '✓ concluída' : state === 'doing' ? `passo ${Math.min(total, progress.step + 1)} de ${total}` : `${total} passos`;
  return html`<a class="cs-card is-${state}${waiting ? ' is-waiting' : ''}" href="#/aula/${lesson.id}" ${areaStyle(area)}>
    <span class="cs-card-state">${status}</span>
    <span class="cs-card-title">${String(position)}. ${lesson.title}</span>
    ${waiting ? html`<span class="cs-card-waiting">${waiting}</span>` : ''}
    <span class="cs-card-summary">${lesson.summary}</span>
    <span class="cs-card-meta">${lesson.minutes} min · ${levelLabel(lesson)}${lesson.origin === 'workspace' && lesson.source?.title ? html` · de <i>${lesson.source.title}</i>` : ''}</span>
    <span class="cs-card-bar" aria-hidden="true"><span style="width:${state === 'done' ? 100 : Math.round((reached / total) * 100)}%"></span></span>
  </a>`;
}

function resumeCard(summary, { label = '' } = {}) {
  const resume = summary.resume;
  if (!resume) return '';
  const area = areaById(resume.lesson.area);
  const kicker = lessonState(resume.progress) === 'doing' ? 'Continuar' : summary.done ? 'Próxima aula' : 'Começar';
  return html`<a class="cs-resume" href="#/aula/${resume.lesson.id}">
    <span class="cs-kicker">${label || kicker}</span>
    <span class="cs-resume-title">${resume.lesson.title}</span>
    <span class="cs-resume-meta">${area ? `${area.icon} ${area.name}` : ''} · ${resume.lesson.topic || ''} · ${resume.lesson.minutes} min</span>
  </a>`;
}

function jobsStrip() {
  const jobs = runningJobs();
  const lot = batchState();
  if (!jobs.length && !lot) return '';
  const lotRow = lot
    ? html`<div class="cs-job cs-batch">
        <span class="cs-batch-count">Lote: ${lot.done + lot.failed} de ${lot.total}</span>
        <span class="cs-card-bar" aria-hidden="true"><span style="width:${Math.round(((lot.done + lot.failed) / Math.max(1, lot.total)) * 100)}%"></span></span>
        ${lot.failed ? html`<span class="muted">${lot.failed} com erro</span>` : ''}
        ${lot.queued.length ? html`<span class="muted" title="${lot.queued.join(' · ')}">${lot.queued.length} na fila</span><button type="button" class="btn btn-sm btn-ghost" data-batch="cancel">Esvaziar a fila</button>` : ''}
      </div>`
    : '';
  return html`<div class="cs-jobs">${lotRow}${jobs.map((job) => html`<div class="cs-job"><span class="cs-spinner" aria-hidden="true"></span><b>${job.title}</b><span class="muted">${job.stage}…</span></div>`)}</div>`;
}

// A trilha do objetivo (plano/trilha.json, montada pelo scripts/plano-diario.mjs): lida do workspace ao abrir a aba.
let goalTrail = null;
const STATE_MARK = { done: '✓', doing: '◐', new: '○' };

function trailCard() {
  if (!goalTrail?.lessons?.length) return '';
  const { items, done, total, next } = trailState(goalTrail, allLessons(), progressOf());
  if (!total) return '';
  const nextState = next ? lessonState(progressOf()[next.id]) : '';
  return html`<section class="cs-goal">
    <div class="cs-goal-text">
      <span class="cs-kicker">🎯 Trilha do objetivo · ${String(done)} de ${String(total)}</span>
      <h2 class="cs-goal-title">${goalTrail.goal || goalTrail.title}</h2>
      <span class="cs-card-bar" aria-hidden="true"><span style="width:${Math.round((done / total) * 100)}%"></span></span>
    </div>
    ${next ? html`<a class="btn btn-primary cs-goal-next" href="#/aula/${next.id}" title="${next.title}">▶ ${nextState === 'doing' ? 'Continuar' : 'Próxima aula'}</a>` : html`<span class="cs-kicker">✓ Trilha concluída</span>`}
    <details class="cs-goal-list">
      <summary>Ver a trilha${next ? html` · próxima: <b>${next.title}</b>` : ''}</summary>
      <ol>${items.map(({ lesson, state, stage }, index) => html`${stage && stage.number !== items[index - 1]?.stage?.number ? html`<li class="cs-goal-stage">Etapa ${String(stage.number)} · ${stage.title}</li>` : ''}<li class="is-${state}${lesson.id === next?.id ? ' is-next' : ''}" title="${waitingText(lesson)}"><span class="cs-goal-mark">${STATE_MARK[state]}</span><a href="#/aula/${lesson.id}">${lesson.title}</a><span class="muted small">${String(lesson.minutes)} min</span></li>`)}</ol>
    </details>
  </section>`;
}

function homeHtml() {
  const progress = progressOf();
  const trails = areas();
  const lessons = allLessons();
  const summary = courseSummary(lessons, progress);
  const pending = trails.reduce((total, area) => total + area.pending.length, 0);
  return html`
    ${jobsStrip()}
    ${trailCard()}
    <div class="cs-overview">
      <div class="cs-overview-text">
        <span class="cs-kicker">Aulas interativas · ${summary.done} de ${summary.total} concluídas</span>
        <p>Cada aula é uma sequência de passos com um diagrama que muda a cada passo. Escolha uma trilha; dentro dela, os estudos que ainda não viraram aula têm o botão <b>Criar aula</b>, e o Claude Code escreve.</p>
        ${pending ? html`<span class="cs-overview-pending">${pending} estudo(s) com texto ainda sem aula</span>` : ''}
        ${batchCandidates({ doing: true }).length ? html`<button type="button" class="btn btn-sm cs-batch-open" data-batch="open" title="O Claude Code escreve uma aula para cada estudo concluído que ainda não tem, um de cada vez">🧭 Gerar aulas em lote… <span class="muted">${batchCandidates().length} concluído(s) sem aula</span></button>` : ''}
      </div>
      ${resumeCard(summary)}
    </div>
    <div class="cs-areas">
      ${trails.map((area) => {
        const done = area.lessons.filter((lesson) => lessonState(progress[lesson.id]) === 'done').length;
        const creating = area.pending.filter((item) => jobOf(item.id)).length;
        return html`<a class="cs-area" href="#/trilha/${area.id}" ${areaStyle(area)}>
          <span class="cs-area-icon" aria-hidden="true">${area.icon}</span>
          <span class="cs-area-name">${area.name}</span>
          <span class="cs-area-meta">${area.lessons.length ? `${area.lessons.length} aula(s) · ${done} concluída(s)` : 'nenhuma aula ainda'}</span>
          <span class="cs-card-bar" aria-hidden="true"><span style="width:${area.lessons.length ? Math.round((done / area.lessons.length) * 100) : 0}%"></span></span>
          ${area.pending.length ? html`<span class="cs-area-pending">${creating ? `⏳ ${creating} sendo criada(s) · ` : ''}${area.pending.length} estudo(s) sem aula</span>` : ''}
        </a>`;
      })}
    </div>`;
}

/**
 * A entrada do curso dentro de container (a aba Estudar). Carrega as aulas do workspace, relê a pasta pelo host em
 * segundo plano e se redesenha quando algo muda. Devolve a função de limpeza.
 */
export function mountCourseHome(container) {
  let alive = true;
  const draw = () => alive && (container.innerHTML = String(homeHtml()));
  const reload = () => loadCatalog({ force: true }).then(draw);
  container.innerHTML = String(html`<p class="muted">Carregando as aulas…</p>`);
  loadCatalog().then(draw);
  refreshLessons().then((changed) => changed && reload()).catch(() => {});
  const loadTrail = async () => {
    goalTrail = (await loadPlan()).trail;
    draw();
  };
  loadTrail().then(() => refreshPlanFiles()).then((fresh) => fresh && loadTrail().then(reload)).catch(() => {});
  const offJobs = onJobsChange(draw);
  const offStore = store.subscribe((change) => (change.items.length || (change.meta && change.origin !== 'course')) && draw());
  const onClick = (event) => {
    const button = event.target.closest('[data-batch]');
    if (button?.dataset.batch === 'open') openBatchDialog();
    else if (button?.dataset.batch === 'cancel') cancelQueue();
  };
  container.addEventListener('click', onClick);
  window.addEventListener('estudoteca:aulas', reload);
  return () => {
    alive = false;
    offJobs();
    offStore();
    container.removeEventListener('click', onClick);
    window.removeEventListener('estudoteca:aulas', reload);
  };
}

/** "Antes desta aula", no primeiro passo: as que ela pede, com as que você já viu marcadas, e uma pergunta de cada uma. */
function beforeBox(lesson) {
  const before = (lesson.requires || []).map(findLesson).filter(Boolean);
  if (!before.length) return '';
  return html`<div class="cs-goals cs-before"><h3>Antes desta aula</h3><ul>${before.map((other) => {
    const state = lessonState(progressOf()[other.id]);
    return html`<li><span class="cs-goal-mark">${STATE_MARK[state]}</span> <a href="#/aula/${other.id}">${other.title}</a></li>`;
  })}</ul>${warmUpBox(lesson)}</div>`;
}

/** O aquecimento: perguntas das aulas anteriores, para responder de cabeça antes de começar. */
function warmUpBox(lesson) {
  const questions = warmUp(lesson, allLessons());
  if (!questions.length) return '';
  return html`<h3 class="cs-warm">Aquecimento</h3><p class="muted">Responda de cabeça. Se travar, vale rever a aula.</p>
    ${questions.map(({ lesson: from, q, a }) => html`<details class="ar-recall"><summary><span>${lessonHtml(from, q)}</span></summary><p>${lessonHtml(from, a)}<a class="cs-warm-from" href="#/aula/${from.id}">Rever: ${from.title}</a></p></details>`)}`;
}

/** As aulas que combinam com a busca da aba Estudar, como linhas. */
export function lessonResults(query) {
  const q = normalizeText(query.trim());
  if (!q) return [];
  return allLessons()
    .filter((lesson) => normalizeText(`${lesson.title} ${lesson.summary} ${lesson.topic || ''} ${areaById(lesson.area)?.name || ''} ${lesson.steps.map((s) => s.title).join(' ')}`).includes(q))
    .map((lesson) => html`<a class="st-row" href="#/aula/${lesson.id}">
      <span class="st-row-icon">🧭</span>
      <span class="st-row-text"><span class="st-row-title">${lesson.title}</span><span class="st-row-meta">Aula · ${areaById(lesson.area)?.name || ''} · ${lesson.minutes} min</span></span>
      <span class="st-row-go">Abrir</span>
    </a>`);
}

// ---------- trilha ----------

function pendingRow(item) {
  const job = jobOf(item.id);
  const meta = [typeById(item.type).label, item.estimatedMinutes ? formatMinutes(item.estimatedMinutes) : '', item.subcategories.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
  return html`<div class="cs-pending-row">
    <span class="st-row-icon">${typeById(item.type).icon}</span>
    <a class="st-row-text" href="#/item/${item.id}"><span class="st-row-title">${item.title}</span><span class="st-row-meta">${meta}</span></a>
    ${job
      ? html`<span class="cs-job-state"><span class="cs-spinner" aria-hidden="true"></span>${job.stage}… <span class="muted">${Math.max(1, Math.round((Date.now() - job.startedAt) / 60000))} min</span></span>`
      : html`<button type="button" class="btn btn-sm" data-create="${item.id}">🧭 Criar aula</button>`}
  </div>`;
}

function trailHtml(areaId) {
  const area = areaById(areaId);
  const lessons = lessonsOfArea(areaId);
  const trail = areas().find((a) => a.id === areaId);
  const pending = trail?.pending || [];
  const progress = progressOf();
  const summary = courseSummary(lessons, progress);
  const position = new Map(lessons.map((lesson, index) => [lesson.id, index + 1]));
  const errors = lessonErrors().filter((error) => error.startsWith(`aulas/${areaId}/`));
  return html`
    <header class="cs-trail-head" ${areaStyle(area)}>
      <a class="btn btn-ghost" href="#/estudar">← Estudar</a>
      <span class="cs-area-icon" aria-hidden="true">${area.icon}</span>
      <div class="grow"><h1>${area.name}</h1><p class="muted">${lessons.length} aula(s) · ${summary.done} concluída(s)${pending.length ? ` · ${pending.length} estudo(s) sem aula` : ''}</p></div>
    </header>
    ${jobsStrip()}
    ${lessons.length ? resumeCard(summary) : ''}
    ${errors.length ? html`<div class="callout"><b>Aulas com problema</b> (não abrem até serem corrigidas; refaça pelo estudo ou rode o check-aulas.mjs): <ul>${errors.map((e) => html`<li><code>${e}</code></li>`)}</ul></div>` : ''}
    ${topicsOf(lessons).map(
      ({ topic, lessons: list }) => html`<section class="cs-topic">
        <h2>${topic} <span class="muted">${list.length}</span></h2>
        <div class="cs-cards">${list.map((lesson) => lessonCard(lesson, progress[lesson.id], area, position.get(lesson.id)))}</div>
      </section>`,
    )}
    ${!lessons.length ? html`<p class="muted">Nenhuma aula nesta trilha ainda. Crie a primeira a partir de um dos estudos abaixo.</p>` : ''}
    ${pending.length
      ? html`<section class="cs-topic cs-pending">
          <h2>Estudos sem aula <span class="muted">${pending.length}</span></h2>
          <p class="muted small">O Claude Code lê o texto do estudo e escreve a aula nesta trilha. Leva alguns minutos; dá para continuar usando a Sinapse.</p>
          <div class="cs-pending-list">${pending.map(pendingRow)}</div>
        </section>`
      : ''}`;
}

export function renderTrail(view, route) {
  setImmersive(false);
  let alive = true;
  const draw = () => {
    if (!alive) return;
    if (!areaById(route.id)) {
      view.innerHTML = String(emptyState({ icon: '🧭', title: 'Trilha não encontrada', actions: html`<a class="btn" href="#/estudar">Ver as trilhas</a>` }));
      return;
    }
    view.innerHTML = String(html`<div class="page cs-trail">${trailHtml(route.id)}</div>`);
  };
  const reload = () => loadCatalog({ force: true }).then(draw);
  view.innerHTML = String(html`<div class="page"><p class="muted">Carregando…</p></div>`);
  loadCatalog().then(draw);
  refreshLessons().then((changed) => changed && reload()).catch(() => {});
  refreshPlanFiles().then((fresh) => fresh && reload()).catch(() => {});
  const onClick = (event) => {
    if (event.target.closest('[data-batch="cancel"]')) return cancelQueue();
    const button = event.target.closest('[data-create]');
    if (!button) return;
    const item = store.getItem(button.dataset.create);
    if (item) openCreateDialog(item);
  };
  // O tempo decorrido de quem está sendo criada anda sozinho.
  const ticker = setInterval(() => runningJobs().length && draw(), 30000);
  const offJobs = onJobsChange(draw);
  const offStore = store.subscribe((change) => (change.items.length || (change.meta && change.origin !== 'course')) && draw());
  view.addEventListener('click', onClick);
  window.addEventListener('estudoteca:aulas', reload);
  return () => {
    alive = false;
    clearInterval(ticker);
    offJobs();
    offStore();
    view.removeEventListener('click', onClick);
    window.removeEventListener('estudoteca:aulas', reload);
  };
}

// ---------- aula ----------

/** "Ideias de projeto", no último passo: o que construir para usar o que a aula ensinou. */
function ideasBox(lesson) {
  const ideas = lessonIdeas(lesson);
  if (!ideas.length) return '';
  return html`<section class="ideas">
    <h3>💡 Ideias de projeto</h3>
    <p class="small muted">O que construir para usar o que você acabou de aprender.</p>
    ${ideas.map((idea, index) => ideaCard(idea, { index, projects: store.allProjects() }))}
  </section>`;
}

/**
 * "Levar para a prática", no último passo: as lições da aula viram tarefas num projeto. Os projetos ligados à aula
 * (estudo de origem ou achados do mesmo tema) vêm primeiro; os outros em aberto ficam no fim da lista.
 */
function practiceBox(lesson) {
  const takeaways = lessonTakeaways(lesson);
  const open = store.allProjects().filter((p) => p.status !== 'done');
  if (!takeaways.length || !open.length) return '';
  const suggested = projectsForLesson(lesson, open);
  const seen = new Set(suggested.map((s) => s.project.id));
  const others = open.filter((p) => !seen.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return html`<div class="cs-practice">
    <h3>🎯 Levar para a prática</h3>
    <p class="small muted">Marque as lições que quer aplicar: cada uma vira uma tarefa no projeto.</p>
    <ul class="cs-practice-list">${takeaways.map((text, i) => html`<li><label class="check"><input type="checkbox" data-takeaway="${i}" ${i < 2 ? 'checked' : ''} /> <span>${text}</span></label></li>`)}</ul>
    <div class="cs-practice-row">
      <select class="cs-practice-project" aria-label="Projeto">
        ${suggested.length ? html`<optgroup label="Sugeridos">${suggested.map((s) => html`<option value="${s.project.id}">${s.project.name} — ${s.why}</option>`)}</optgroup>` : ''}
        ${others.length ? html`<optgroup label="${suggested.length ? 'Outros projetos' : 'Projetos'}">${others.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</optgroup>` : ''}
      </select>
      <button type="button" class="btn btn-primary btn-sm" data-action="practice-add">＋ Criar tarefas</button>
    </div>
  </div>`;
}

function formatValue(value, unit) {
  if (value == null) return '—';
  if (unit === 'ms' && value >= 1000) return `${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
  const number = value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  if (!unit) return number;
  return unit === '%' || unit.startsWith('/') ? `${number}${unit}` : `${number} ${unit}`;
}

function metricTiles(lesson, index) {
  const now = lesson.steps[index].metrics || {};
  const before = index > 0 ? lesson.steps[index - 1].metrics || {} : {};
  return (lesson.metrics || []).map((metric) => {
    const value = now[metric.key];
    const previous = before[metric.key];
    const changed = index > 0 && typeof value === 'number' && typeof previous === 'number' && value !== previous;
    const better = changed && metric.better ? (metric.better === 'low' ? value < previous : value > previous) : null;
    return html`<div class="cs-metric ${changed ? 'is-changed' : ''} ${better === true ? 'is-better' : better === false ? 'is-worse' : ''}">
      <span class="cs-metric-label">${metric.label}</span>
      <span class="cs-metric-value">${formatValue(value, metric.unit)}${changed ? html`<span class="cs-delta" aria-label="${value > previous ? 'subiu' : 'caiu'}">${value > previous ? '↑' : '↓'}</span>` : ''}</span>
    </div>`;
  });
}

const changeKind = (line) => (/^\+/.test(line) ? 'add' : /^[−-]/.test(line) ? 'remove' : 'change');

function stepText(lesson, index) {
  const step = lesson.steps[index];
  const chapter = CHAPTERS[step.chapter];
  const callout = step.callout && CALLOUTS[step.callout.kind];
  return html`
    <div class="cs-step-head">
      <span class="cs-chapter tone-${chapter.tone}">${chapter.label}</span>
      <span class="cs-step-count">Passo ${index + 1} de ${lesson.steps.length}</span>
    </div>
    <h2 class="cs-step-title">${step.title}</h2>
    <div class="cs-body">${step.body.map((part) => lessonHtml(lesson, BLOCK.test(part) ? part : `<p>${part}</p>`))}</div>
    ${index === 0 ? beforeBox(lesson) : ''}
    ${index === 0 && lesson.goals?.length
      ? html`<div class="cs-goals"><h3>Nesta aula</h3><ol>${lesson.goals.map((goal) => html`<li><button type="button" data-step="${goal.step}">${goal.text}</button></li>`)}</ol></div>`
      : ''}
    ${index === 0 ? guessHtml(lesson) : ''}
    ${callout
      ? html`<aside class="cs-callout kind-${step.callout.kind}"><span class="cs-callout-icon" aria-hidden="true">${callout.icon}</span><div><b>${callout.label}.</b> ${lessonHtml(lesson, step.callout.text)}</div></aside>`
      : ''}
    ${step.changes?.length
      ? html`<div class="cs-changes"><h3>O que mudou</h3><ul>${step.changes.map((line) => html`<li class="is-${changeKind(line)}">${line.replace(/^[+~−-]\s*/, '')}</li>`)}</ul></div>`
      : ''}
    ${(step.more || []).map((part) => html`<details class="cs-more"><summary>Aprofundar: ${part.title}</summary><div class="cs-body">${part.body.map((p) => lessonHtml(lesson, BLOCK.test(p) ? p : `<p>${p}</p>`))}</div></details>`)}
    ${guessAnswerHtml(lesson, index)}
    ${checkHtml(step.check)}`;
}

function strip(lesson, current, seen) {
  return lesson.steps.map((step, i) => {
    const tone = CHAPTERS[step.chapter].tone;
    const cls = ['cs-strip-step', i === current && 'is-current', i <= seen && 'is-seen'].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" data-step="${i}" title="${CHAPTERS[step.chapter].label}: ${step.title}" ${i === current ? raw('aria-current="step"') : ''}>
      <span class="cs-strip-dot tone-${tone}" aria-hidden="true"></span><span class="cs-strip-label">${step.short}</span>
    </button>`;
  });
}

function legend(lesson) {
  const tones = new Set(lesson.steps.flatMap((step) => (step.scene.flows || []).map((flow) => flow.tone || 'accent')));
  const labels = { accent: 'pedido', ok: 'resposta', warn: 'lento ou desatualizado', danger: 'erro', violet: 'mensagem ou cópia' };
  return [...tones].filter((tone) => labels[tone]).map((tone) => html`<span class="cs-legend-item"><span class="cs-legend-dot tone-${tone}"></span>${labels[tone]}</span>`);
}

function lessonMenu(lesson) {
  const item = lesson.source?.itemId ? store.getItem(lesson.source.itemId) : null;
  return html`<details class="menu menu-right cs-lesson-menu">
    <summary class="btn btn-ghost" title="Mais">⋯</summary>
    <div class="menu-list">
      <button type="button" class="menu-item" data-action="reset">↺ Recomeçar a aula (zerar o progresso)</button>
      ${item ? html`<a class="menu-item" href="#/item/${item.id}">📄 Abrir o estudo de origem</a>` : ''}
      ${item ? html`<button type="button" class="menu-item" data-action="redo">🧭 Refazer com o Claude Code…</button>` : ''}
      ${lesson.origin === 'workspace' ? html`<button type="button" class="menu-item" data-action="delete">🗑 Excluir esta aula</button>` : ''}
    </div>
  </details>`;
}

async function renderLesson(view, route) {
  await loadCatalog();
  const lesson = findLesson(route.id);
  if (!lesson) {
    setImmersive(false);
    view.innerHTML = String(emptyState({ icon: '🧭', title: 'Aula não encontrada', text: 'Ela pode ter sido apagada, ou ainda não chegou do workspace: sincronize.', actions: html`<a class="btn" href="#/estudar">Ver as trilhas</a>` }));
    return () => {};
  }
  const area = areaById(lesson.area);
  const total = lesson.steps.length;
  const saved = progressOf()[lesson.id];
  const asked = Number(route.params.get('passo'));
  let current = Math.min(total - 1, Math.max(0, asked ? asked - 1 : saved && !saved.done ? saved.step : 0));
  let seen = Math.max(current, saved?.seen || 0);
  const next = nextLesson(sequenceOf(lesson), lesson.id);
  // Como a aula abre: ?modo=artigo|passos; sem ele, o último jeito escolhido no botão (padrão: artigo).
  const articleMode = (route.params.get('modo') || localStorage.getItem(MODE_KEY) || 'artigo') === 'artigo';
  const modeHref = (step) => `#/aula/${lesson.id}?modo=${articleMode ? 'passos' : 'artigo'}&passo=${step + 1}`;
  const bodyPart = (part) => lessonHtml(lesson, BLOCK.test(part) ? part : `<p>${part}</p>`);

  view.innerHTML = String(html`
    <div class="cs-lesson${articleMode ? ' is-article' : ''}">
      <div class="au-meter cs-meter" role="progressbar" aria-label="Progresso na aula" aria-valuemin="1" aria-valuemax="${total}"><span></span></div>
      <header class="cs-top">
        <a class="btn btn-ghost cs-back" href="#/trilha/${lesson.area}" title="Voltar à trilha">← ${area?.name || 'Trilha'}</a>
        <div class="cs-crumb" ${areaStyle(area)}>
          <span class="cs-num" aria-hidden="true">${area?.icon || '🧭'}</span>
          ${lesson.topic ? html`<span class="cs-crumb-module">${lesson.topic}</span><span class="cs-crumb-sep" aria-hidden="true">/</span>` : ''}
          <h1>${lesson.title}</h1>
        </div>
        <span class="cs-top-meta">${lesson.minutes} min · ${levelLabel(lesson)}</span>
        <a class="btn btn-ghost cs-mode" href="${modeHref(current)}" title="${articleMode ? 'Ver a aula em passos, com o diagrama animado' : 'Ler a aula como um artigo, numa página só'}">${articleMode ? '▦ Ver em passos' : '📖 Ler como artigo'}</a>
        ${lessonMenu(lesson)}
      </header>
      <nav class="cs-strip" aria-label="${articleMode ? 'Seções da aula' : 'Passos da aula'}"></nav>
      ${articleMode
        ? html`<div class="ar-scroll">${articleHtml(lesson, { part: bodyPart, text: (text) => lessonHtml(lesson, text), metrics: (i) => metricTiles(lesson, i), before: beforeBox(lesson), extras: [ideasBox(lesson), practiceBox(lesson)] })}</div>
      <footer class="cs-foot">
        <span class="cs-foot-hint">${lesson.source?.title && lesson.origin === 'workspace' ? `Aula criada a partir de “${lesson.source.title}”` : ''}</span>
        <span class="cs-foot-next"></span>
      </footer>`
        : html`<div class="cs-main">
        <article class="cs-text" aria-live="polite"></article>
        <section class="cs-stage" aria-label="Diagrama">
          <div class="cs-svg-host"></div>
          <div class="cs-legend">${legend(lesson)}</div>
          <div class="cs-metrics"></div>
        </section>
      </div>
      <footer class="cs-foot">
        <button type="button" class="btn" data-go="prev">← Anterior</button>
        <span class="cs-foot-hint">${lesson.source?.title && lesson.origin === 'workspace' ? `Aula criada a partir de “${lesson.source.title}” · ` : ''}← → para navegar</span>
        <span class="cs-foot-next"></span>
      </footer>`}
    </div>`);

  const $ = (selector) => view.querySelector(selector);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = articleMode ? null : createScene($('.cs-svg-host'), { motion: !reducedMotion.matches && perfProfile().motion, label: `Diagrama: ${lesson.title}` });
  let unmountFigures = null;
  let observer = null;

  let saveTimer = 0;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const at = current;
    store.updateMeta((meta) => {
      meta.course = { ...(meta.course || {}), [lesson.id]: advanceProgress(meta.course?.[lesson.id], at, total) };
    }, 'course');
  };
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_MS);
  };

  function footer() {
    if (articleMode) {
      $('.cs-foot-next').innerHTML = String(next ? html`<a class="btn btn-primary" href="#/aula/${next.id}">Próxima aula: ${next.title} →</a>` : html`<a class="btn btn-primary" href="#/trilha/${lesson.area}">Voltar à trilha →</a>`);
      return;
    }
    $('[data-go="prev"]').disabled = current === 0;
    const last = current === total - 1;
    $('.cs-foot-next').innerHTML = String(
      !last
        ? html`<button type="button" class="btn btn-primary" data-go="next">Próximo: ${lesson.steps[current + 1].short} →</button>`
        : next
          ? html`<a class="btn btn-primary" href="#/aula/${next.id}">Próxima aula: ${next.title} →</a>`
          : html`<a class="btn btn-primary" href="#/trilha/${lesson.area}">Concluir e voltar à trilha →</a>`,
    );
  }

  /** No artigo: o que muda quando a seção em vista muda (índice de seções, barra, endereço, progresso). */
  function articleState() {
    $('.cs-strip').innerHTML = String(html`${strip(lesson, current, seen)}`);
    $('.cs-strip .is-current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('.cs-meter > span').style.width = `${((current + 1) / total) * 100}%`;
    $('.cs-meter').setAttribute('aria-valuenow', String(current + 1));
    $('.cs-mode').setAttribute('href', modeHref(current));
    history.replaceState(null, '', `#/aula/${lesson.id}?modo=artigo&passo=${current + 1}`);
    footer();
    scheduleSave();
  }

  function show(index, { instant = false } = {}) {
    current = Math.min(total - 1, Math.max(0, index));
    seen = Math.max(seen, current);
    if (articleMode) {
      articleState();
      $(`#ar-s${current}`)?.scrollIntoView({ block: 'start', behavior: instant || reducedMotion.matches ? 'instant' : 'smooth' });
      return;
    }
    $('.cs-text').innerHTML = String(html`${stepText(lesson, current)}${current === total - 1 ? [reviewHtml(lesson, { part: bodyPart, text: (text) => lessonHtml(lesson, text) }), ideasBox(lesson), practiceBox(lesson)] : ''}`);
    $('.cs-text').scrollTop = 0;
    $('.cs-strip').innerHTML = String(html`${strip(lesson, current, seen)}`);
    $('.cs-strip .is-current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('.cs-metrics').innerHTML = String(html`${metricTiles(lesson, current)}`);
    $('.cs-meter > span').style.width = `${((current + 1) / total) * 100}%`;
    $('.cs-meter').setAttribute('aria-valuenow', String(current + 1));
    stage.update(lesson.steps[current].scene, { instant });
    footer();
    history.replaceState(null, '', `#/aula/${lesson.id}?modo=passos&passo=${current + 1}`);
    scheduleSave();
  }

  /** Guardar a ideia como projeto, levar os passos dela para um que já existe ou abrir o projeto. */
  async function useIdea(idea, { ideaAct, project: projectId }) {
    if (ideaAct === 'open') return (location.hash = `#/projeto/${projectId}`);
    const itemId = lesson.source?.itemId;
    let id = projectId;
    if (ideaAct === 'save') id = (await store.saveProject(createProject(ideaProject(idea, lesson, store.getItem(itemId) ? itemId : '')), 'lesson-idea')).id;
    else await store.updateProject(id, (project) => ({ tasks: [...project.tasks, ...ideaTasks(idea, project)] }), 'lesson-idea');
    const section = $('.ideas');
    if (section) section.outerHTML = String(ideasBox(lesson));
    const name = store.getProject(id)?.name || 'projeto';
    toast(ideaAct === 'save' ? `💡 “${name}” guardada nos projetos.` : `✓ ${idea.steps.length} tarefa(s) em ${name}.`, { type: 'ok', action: { label: 'Abrir projeto', onClick: () => (location.hash = `#/projeto/${id}`) } });
  }

  const onClick = async (event) => {
    if (event.target.closest('.cs-mode')) localStorage.setItem(MODE_KEY, articleMode ? 'passos' : 'artigo');
    const target = event.target.closest('[data-step], [data-go], [data-guess], [data-option], [data-action], [data-idea-act]');
    if (!target) return;
    if (target.dataset.step != null) show(Number(target.dataset.step));
    else if (target.dataset.go === 'prev') show(current - 1);
    else if (target.dataset.go === 'next') show(current + 1);
    else if (target.dataset.action === 'reset') {
      target.closest('details')?.removeAttribute('open');
      if (!(await confirmDialog(`Recomeçar “${lesson.title}”? O progresso e a conclusão desta aula voltam ao zero (no celular também, depois de sincronizar).`, { title: 'Recomeçar a aula', okLabel: 'Recomeçar' }))) return;
      clearTimeout(saveTimer);
      saveTimer = 0;
      await store.updateMeta((meta) => {
        meta.course = { ...(meta.course || {}), [lesson.id]: resetProgress() };
      }, 'course');
      seen = 0;
      show(0, { instant: true });
      toast('Aula recomeçada do primeiro passo.', { type: 'ok' });
    } else if (target.dataset.action === 'practice-add') {
      const box = target.closest('.cs-practice');
      const projectId = box.querySelector('.cs-practice-project').value;
      const takeaways = lessonTakeaways(lesson);
      const texts = [...box.querySelectorAll('[data-takeaway]:checked')].map((input) => practiceTaskText(lesson, takeaways[Number(input.dataset.takeaway)]));
      if (!texts.length) return toast('Marque pelo menos uma lição.');
      let added = 0;
      await store.updateProject(
        projectId,
        (current) => {
          const known = new Set(current.tasks.map((t) => normalizeText(t.text)));
          const fresh = texts.filter((text) => !known.has(normalizeText(text)));
          added = fresh.length;
          return fresh.length ? { tasks: [...current.tasks, ...fresh.map((text) => ({ id: uid('tsk'), text, done: false }))] } : {};
        },
        'lesson-practice',
      );
      const name = store.getProject(projectId)?.name || 'projeto';
      toast(added ? `✓ ${added} tarefa(s) em ${name}.` : `Essas tarefas já estão em ${name}.`, { type: added ? 'ok' : 'info', action: { label: 'Abrir projeto', onClick: () => (location.hash = `#/projeto/${projectId}`) } });
    } else if (target.dataset.ideaAct) {
      target.disabled = true;
      await useIdea(lessonIdeas(lesson)[Number(target.dataset.idea)], target.dataset);
    } else if (target.dataset.action === 'redo') {
      const item = store.getItem(lesson.source.itemId);
      if (item) openCreateDialog(item, { redo: true });
    } else if (target.dataset.action === 'delete') {
      if (!(await confirmDialog(`Excluir a aula “${lesson.title}” do workspace? O estudo de origem continua; dá para criar a aula de novo.`, { title: 'Excluir aula', okLabel: 'Excluir', danger: true }))) return;
      try {
        await call('lessonDelete', { path: lesson.path });
        await refreshLessons();
        await loadCatalog({ force: true });
        toast('Aula excluída. Sincronize para tirá-la do Git também.');
        location.hash = `#/trilha/${lesson.area}`;
      } catch (error) {
        toast(`Não deu para excluir: ${error.message}`, { type: 'error' });
      }
    } else if (target.dataset.guess != null) {
      pickGuess(lesson.id, Number(target.dataset.guess));
      $('[data-guess-box]').outerHTML = String(guessHtml(lesson));
      $(`[data-guess="${target.dataset.guess}"]`).focus({ preventScroll: true });
      const answer = $('[data-guess-answer]');
      if (answer) answer.outerHTML = String(guessAnswerHtml(lesson, lesson.guess.step));
    } else if (target.dataset.option != null) {
      const box = target.closest('.cs-check');
      const answer = Number(box.dataset.answer);
      for (const option of box.querySelectorAll('.cs-option')) {
        const i = Number(option.dataset.option);
        option.classList.toggle('is-right', i === answer);
        option.classList.toggle('is-wrong', option === target && i !== answer);
        option.disabled = true;
      }
      const why = box.querySelector('.cs-check-why');
      why.hidden = false;
      const miss = why.querySelector(`[data-miss="${target.dataset.option}"]`);
      if (miss) miss.hidden = false;
      why.classList.toggle('is-right', Number(target.dataset.option) === answer);
    }
  };
  const onKey = (event) => {
    if (articleMode) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
    const moves = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: total - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    show(moves[event.key]);
  };
  view.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  if (articleMode) {
    unmountFigures = mountFigures(view, lesson);
    articleState();
    if (current > 0) $(`#ar-s${current}`)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    const scroller = $('.ar-scroll');
    // A seção em vista é a que cruza a faixa perto do topo; no fim da página, a última.
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const at = Number(entry.target.dataset.sec);
          if (at === current) continue;
          current = at;
          seen = Math.max(seen, at);
          articleState();
        }
      },
      { root: scroller, rootMargin: '-12% 0px -80% 0px' },
    );
    view.querySelectorAll('.ar-sec').forEach((section) => observer.observe(section));
    scroller.addEventListener('scroll', () => {
      if (current !== total - 1 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
        current = total - 1;
        seen = Math.max(seen, current);
        articleState();
      }
    }, { passive: true });
  } else show(current, { instant: true });

  return () => {
    observer?.disconnect();
    unmountFigures?.();
    if (saveTimer) save();
    view.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
    stage?.destroy();
  };
}

/**
 * A tela da aula, em modo foco (como a leitura: sem a barra de título e a lateral, que aparece ao encostar o mouse na
 * borda). O catálogo carrega antes (as aulas do workspace vêm do armazenamento), então a limpeza é adiada.
 */
export function render(view, route) {
  let cleanup = null;
  let gone = false;
  setImmersive(true);
  view.innerHTML = String(html`<div class="page"><p class="muted">Carregando a aula…</p></div>`);
  renderLesson(view, route).then((fn) => (gone ? fn() : (cleanup = fn)));
  return () => {
    gone = true;
    setImmersive(false);
    cleanup?.();
  };
}
