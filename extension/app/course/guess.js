// O palpite antes de ler (lesson.guess): uma pergunta sobre a ideia central, feita antes da primeira seção. A tela não
// diz se acertou: avisa em que seção está a resposta, e lá mostra o palpite ao lado do certo. Tentar antes de ler ajuda a
// lembrar do que se tentou, mesmo errando. O palpite vive na memória da página: não conta ponto nem vai para o workspace.
import { html } from '../../lib/dom.js';

const picks = new Map(); // lessonId → posição da opção escolhida

export const pickGuess = (lessonId, option) => picks.set(lessonId, option);

/** A pergunta, para antes da primeira seção. */
export function guessHtml(lesson) {
  const { guess } = lesson;
  if (!guess) return '';
  const picked = picks.get(lesson.id);
  return html`<div class="cs-check cs-guess" data-guess-box>
    <h3>Antes de ler, dê um palpite</h3>
    <p class="cs-check-q">${guess.q}</p>
    <div class="cs-check-options">${guess.options.map((option, i) => html`<button type="button" class="cs-option${i === picked ? ' is-picked' : ''}" data-guess="${String(i)}" aria-pressed="${String(i === picked)}">${option}</button>`)}</div>
    <p class="cs-guess-note" role="status">${picked == null
      ? 'Pode errar à vontade: tentar antes ajuda a lembrar depois.'
      : html`Palpite guardado. A resposta está na seção ${String(guess.step + 1)}: <button type="button" class="cs-link-btn" data-step="${String(guess.step)}">${lesson.steps[guess.step].title}</button>`}</p>
  </div>`;
}

/** A resposta, no fim da seção que a explica. Sem palpite, a pergunta volta com a resposta fechada. */
export function guessAnswerHtml(lesson, index) {
  const { guess } = lesson;
  if (guess?.step !== index) return '';
  const picked = picks.get(lesson.id);
  const right = guess.options[guess.answer];
  if (picked == null) {
    return html`<details class="cs-guess-answer ar-recall" data-guess-answer><summary><span>Do começo da aula: ${guess.q}</span></summary><p><b>${right}.</b> ${guess.why}</p></details>`;
  }
  const hit = picked === guess.answer;
  return html`<div class="cs-check cs-guess-answer" data-guess-answer>
    <h3>O seu palpite</h3>
    <p class="cs-check-q">${guess.q}</p>
    <p class="${hit ? 'ar-right' : 'ar-wrong'}"><span aria-hidden="true">${hit ? '✓' : '✗'}</span><span>Você disse: ${guess.options[picked]}</span></p>
    ${hit ? '' : html`<p class="ar-right"><span aria-hidden="true">✓</span><span><b class="sr-only">Certo: </b>${right}</span></p>`}
    <p>${guess.why}</p>
  </div>`;
}
