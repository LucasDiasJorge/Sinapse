// Pergunta rápida, aberta pela notificação (background.js, openQuiz): a pergunta de uma aula, as opções e, depois de
// responder, se acertou e por quê. A resposta fica em plano/respostas/desktop.json, que o plano do dia lê.
import * as db from '../lib/db.js';
import { $, applyAppearance, html } from '../lib/dom.js';
import { watchAccent } from '../lib/accent.js';
import { allQuestions, DIFFICULTY_LABELS, nextQuestion } from '../lib/daily.js';
import { getDoneToday, loadPlan, saveAnswer, saveSkip } from '../lib/plan-store.js';
import { exampleBlocks, textBlocks, textSpans } from '../lib/question-text.js';
import { ideaCard } from '../lib/idea-card.js';
import { ideaForQuestion, ideaProject, ideaTasks } from '../lib/ideas.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const root = $('#quiz');
let question = null;
let answered = false;
let plan = null;
let projects = [];

function findQuestion(key) {
  return plan.today?.questions?.find((q) => q.key === key) || allQuestions(plan.lessons).find((q) => q.key === key) || null;
}

/** O contexto: a explicação e o código da situação ou, nas perguntas das aulas, o resumo da aula. */
function contextHtml() {
  if (question.code) return html`<figure class="qz-code"><figcaption>A situação</figcaption>${blocks(exampleBlocks(question.code))}</figure>`;
  const summary = plan.lessons.find((lesson) => lesson.id === question.lessonId)?.summary;
  return summary ? html`<aside class="qz-context"><b>Da aula</b>${summary}</aside>` : '';
}

/** ●●●○○ Média. Um lote montado antes de existir a dificuldade não a traz. */
function difficultyHtml() {
  const level = question.difficulty;
  const label = DIFFICULTY_LABELS[level - 1];
  return label ? html`<span class="qz-level" role="img" aria-label="Dificuldade: ${label}">${'●'.repeat(level)}${'○'.repeat(5 - level)} ${label}</span>` : '';
}

/** O texto com o `código` e o **negrito** destacados. */
const rich = (text) => textSpans(text).map(({ kind, text: part }) => (kind === 'code' ? html`<code>${part}</code>` : kind === 'bold' ? html`<strong>${part}</strong>` : part));

const blocks = (list) => list.map(({ code, text }) => (code ? html`<pre>${text}</pre>` : html`<p>${rich(text)}</p>`));

/** O enunciado: só o último parágrafo, a pergunta, é título; os de antes são a explicação. */
function questionHtml() {
  const list = textBlocks(question.q);
  const title = list.at(-1)?.code === false ? list.pop().text : '';
  return html`${list.length ? html`<div class="qz-lead">${blocks(list)}</div>` : ''}<h1 class="qz-q">${rich(title)}</h1>`;
}

const lessonOf = () => plan.lessons.find((lesson) => lesson.id === question.lessonId);

/** Depois de responder: o que construir com o assunto da pergunta. */
function ideaHtml() {
  const idea = ideaForQuestion(lessonOf(), question);
  return idea ? html`<section class="ideas" aria-label="Ideia de projeto"><h3>💡 Ideia de projeto</h3>${ideaCard(idea, { projects })}</section>` : '';
}

/** Guarda a ideia como projeto, leva os passos dela para um que já existe ou abre o projeto na Sinapse. */
async function useIdea({ ideaAct, project: projectId }) {
  if (ideaAct === 'open') {
    await chrome.runtime.sendMessage({ type: 'open-app', hash: `#/projeto/${projectId}` });
    return window.close();
  }
  const lesson = lessonOf();
  const idea = ideaForQuestion(lesson, question);
  if (ideaAct === 'save') {
    const itemId = lesson.source?.itemId;
    await db.putProject(db.createProject(ideaProject(idea, lesson, itemId && (await db.getItem(itemId)) ? itemId : '')));
  } else {
    // Lido de novo: a janela pode estar aberta há tempo, e a Sinapse ter mudado o projeto.
    const project = (await db.listProjects()).find((p) => p.id === projectId);
    if (project) await db.putProject({ ...project, tasks: [...project.tasks, ...ideaTasks(idea, project)], updatedAt: Date.now() });
  }
  projects = await db.listProjects();
  $('.ideas', root).outerHTML = String(ideaHtml());
}

function draw(choice = -1) {
  const right = choice === question.answer;
  root.innerHTML = String(html`
    <div class="qz-top"><span class="qz-kicker">${question.lessonTitle}</span>${difficultyHtml()}</div>
    ${questionHtml()}
    ${contextHtml()}
    <div class="qz-options">
      ${question.options.map((option, index) => {
        const tone = !answered ? '' : index === question.answer ? ' is-right' : index === choice ? ' is-wrong' : '';
        return html`<button class="qz-option${tone}" type="button" data-choice="${String(index)}" ${answered ? 'disabled' : ''}><span class="qz-letter">${LETTERS[index]}</span><span>${rich(option)}</span></button>`;
      })}
    </div>
    ${answered ? html`<div class="qz-feedback"><b>${right ? '✓ Isso!' : `✗ A certa é a ${LETTERS[question.answer]}.`}</b>${!right && question.wrong?.[choice] ? blocks(textBlocks(question.wrong[choice])) : ''}${blocks(textBlocks(question.why))}</div>${question.fix ? html`<figure class="qz-code is-fix"><figcaption>Como fica</figcaption>${blocks(exampleBlocks(question.fix))}</figure>` : ''}${ideaHtml()}` : html`<p class="small faint">Teclas 1 a ${String(question.options.length)} respondem, e P pula. Pular não conta como erro.</p>`}
    <footer class="qz-foot">
      <button class="btn btn-ghost" type="button" data-act="lesson">📚 Ver na aula</button>
      <button class="btn" type="button" data-act="close">${answered ? 'Fechar' : 'Agora não'}</button>
      <button class="btn${answered ? ' btn-primary' : ''}" type="button" data-act="next">${answered ? 'Próxima' : 'Pular'}</button>
    </footer>`);
}

/** A próxima de hoje; sem responder, a atual fica como pulada. */
async function goNext() {
  if (!question) return;
  if (!answered) await saveSkip(question.key);
  chrome.notifications.clear(`quiz:${question.key}`).catch(() => {});
  const next = nextQuestion(plan.today?.questions || [], question.key, await getDoneToday());
  if (!next) {
    question = null;
    root.innerHTML = String(html`<h1 class="qz-q">Acabaram as perguntas de hoje.</h1><p class="muted">Amanhã tem mais. As que você pulou não contam como erro.</p><footer class="qz-foot"><button class="btn btn-primary" type="button" data-act="close">Fechar</button></footer>`);
    return;
  }
  question = next;
  answered = false;
  history.replaceState(null, '', `#${new URLSearchParams({ key: next.key })}`);
  draw();
  scrollTo(0, 0);
}

async function answer(choice) {
  if (answered || !question || !(choice >= 0 && choice < question.options.length)) return;
  answered = true;
  draw(choice);
  $('.qz-options', root)?.scrollIntoView({ block: 'start' });
  await saveAnswer(question.key, choice === question.answer);
}

root.addEventListener('click', async (event) => {
  const option = event.target.closest('[data-choice]');
  if (option) return answer(Number(option.dataset.choice));
  const ideaButton = event.target.closest('[data-idea-act]');
  if (ideaButton) {
    ideaButton.disabled = true;
    return useIdea(ideaButton.dataset);
  }
  const act = event.target.closest('[data-act]')?.dataset.act;
  if (act === 'lesson' && question) {
    await chrome.runtime.sendMessage({ type: 'open-app', hash: `#/aula/${question.lessonId}?passo=${question.step + 1}` });
    window.close();
  }
  if (act === 'close') window.close();
  if (act === 'next') await goNext();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.close();
  if (event.key.toLowerCase() === 'p' && !event.ctrlKey && !event.metaKey && !answered) goNext();
  const index = Number(event.key) - 1;
  if (Number.isInteger(index) && index >= 0) answer(index);
});

(async () => {
  const meta = await db.getMeta();
  applyAppearance(meta.settings, { backdrop: true });
  watchAccent();
  const key = new URLSearchParams(location.hash.slice(1)).get('key') || '';
  [plan, projects] = await Promise.all([loadPlan(), db.listProjects()]);
  question = findQuestion(key);
  if (!question) {
    root.innerHTML = String(html`<p>Não achei esta pergunta. Abra a aba <b>Estudar</b> uma vez para a Sinapse ler as aulas do workspace.</p><footer class="qz-foot"><button class="btn" type="button" data-act="close">Fechar</button></footer>`);
    return;
  }
  draw();
})();
