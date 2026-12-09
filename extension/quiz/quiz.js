// Pergunta rápida, aberta pela notificação (background.js, openQuiz): a pergunta de uma aula, as opções e, depois de
// responder, se acertou e por quê. A resposta fica em plano/respostas/desktop.json, que o plano do dia lê.
import * as db from '../lib/db.js';
import { $, applyAppearance, html } from '../lib/dom.js';
import { watchAccent } from '../lib/accent.js';
import { allQuestions } from '../lib/daily.js';
import { loadPlan, saveAnswer } from '../lib/plan-store.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const root = $('#quiz');
let question = null;
let answered = false;

async function findQuestion(key) {
  const plan = await loadPlan();
  return plan.today?.questions?.find((q) => q.key === key) || allQuestions(plan.lessons).find((q) => q.key === key) || null;
}

function draw(choice = -1) {
  const right = choice === question.answer;
  root.innerHTML = String(html`
    <span class="qz-kicker">❓ Pergunta rápida · ${question.lessonTitle}</span>
    <h1 class="qz-q">${question.q}</h1>
    <div class="qz-options">
      ${question.options.map((option, index) => {
        const tone = !answered ? '' : index === question.answer ? ' is-right' : index === choice ? ' is-wrong' : '';
        return html`<button class="qz-option${tone}" type="button" data-choice="${String(index)}" ${answered ? 'disabled' : ''}><span class="qz-letter">${LETTERS[index]}</span><span>${option}</span></button>`;
      })}
    </div>
    ${answered ? html`<div class="qz-feedback"><b>${right ? '✓ Isso!' : `✗ A certa é a ${LETTERS[question.answer]}.`}</b>${question.why}</div>` : html`<p class="small faint">Teclas 1 a ${String(question.options.length)} também respondem.</p>`}
    <footer class="qz-foot">
      <button class="btn btn-ghost" type="button" data-act="lesson">📚 Abrir a aula</button>
      <button class="btn${answered ? ' btn-primary' : ''}" type="button" data-act="close">${answered ? 'Fechar' : 'Agora não'}</button>
    </footer>`);
}

async function answer(choice) {
  if (answered || !question || !(choice >= 0 && choice < question.options.length)) return;
  answered = true;
  draw(choice);
  await saveAnswer(question.key, choice === question.answer);
}

root.addEventListener('click', async (event) => {
  const option = event.target.closest('[data-choice]');
  if (option) return answer(Number(option.dataset.choice));
  const act = event.target.closest('[data-act]')?.dataset.act;
  if (act === 'lesson' && question) {
    await chrome.runtime.sendMessage({ type: 'open-app', hash: `#/aula/${question.lessonId}?passo=${question.step + 1}` });
    window.close();
  }
  if (act === 'close') window.close();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.close();
  const index = Number(event.key) - 1;
  if (Number.isInteger(index) && index >= 0) answer(index);
});

(async () => {
  const meta = await db.getMeta();
  applyAppearance(meta.settings, { backdrop: true });
  watchAccent();
  const key = new URLSearchParams(location.hash.slice(1)).get('key') || '';
  question = await findQuestion(key);
  if (!question) {
    root.innerHTML = String(html`<p>Não achei esta pergunta. Abra a aba <b>Estudar</b> uma vez para a Sinapse ler as aulas do workspace.</p><footer class="qz-foot"><button class="btn" type="button" data-act="close">Fechar</button></footer>`);
    return;
  }
  draw();
})();
