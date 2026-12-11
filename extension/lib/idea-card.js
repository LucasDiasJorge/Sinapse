// O cartão de uma 💡 ideia de projeto, igual no fim da aula (app/views/course.js) e na pergunta rápida (quiz/quiz.js).
// Os botões trazem data-idea="<índice>" e data-idea-act: save (guardar), base (levar para o projeto) ou open (abrir).
import { html } from './dom.js';
import { ideaBase, ideaTasks, ideaTime, savedIdea } from './ideas.js';

export function ideaCard(idea, { index = 0, projects = [] } = {}) {
  const saved = savedIdea(idea, projects);
  const base = ideaBase(idea, projects);
  const inBase = base && !ideaTasks(idea, base).length;
  const time = ideaTime(idea);
  const button = (act, id, label, kind = '') => html`<button type="button" class="btn btn-sm ${kind}" data-idea="${index}" data-idea-act="${act}" data-project="${id}">${label}</button>`;
  return html`<article class="idea">
    <div class="idea-head"><b>${idea.title}</b>${time ? html`<span class="idea-time">⏱ ${time}</span>` : ''}</div>
    <p>${idea.what}</p>
    <details>
      <summary>Como fazer</summary>
      <ol>${idea.steps.map((step) => html`<li>${step}</li>`)}</ol>
      ${idea.done ? html`<p><b>Pronto quando:</b> ${idea.done}</p>` : ''}
    </details>
    <div class="idea-actions">
      ${saved ? button('open', saved.id, '✓ Guardada: abrir') : button('save', '', '＋ Guardar ideia', 'btn-primary')}
      ${base ? (inBase ? button('open', base.id, `✓ Em ${base.name}: abrir`) : button('base', base.id, `＋ Levar para ${base.name}`)) : ''}
    </div>
  </article>`;
}
