// A aula como artigo: todos os passos numa página que rola, no lugar do texto de um lado e do diagrama do outro. Cada
// passo vira uma seção numerada com o texto, uma nota na margem (step.aside), o quadro de destaque, a figura (a cena do
// passo, parada, com a legenda de step.figure.caption) e o teste rápido. Só monta o HTML e as figuras; o progresso, os
// cliques e o menu continuam em views/course.js.
import { html } from '../../lib/dom.js';
import { CALLOUTS, CHAPTERS } from '../../lib/course.js';
import { createScene } from './scene.js';

/**
 * O HTML do artigo. h: { part (um parágrafo do corpo → HTML), text (HTML limpo de um texto), metrics (as métricas do
 * passo), before (a caixa "Antes desta aula"), extras (o que vem depois da última seção) } — vêm de views/course.js.
 */
export function articleHtml(lesson, h) {
  const sections = lesson.steps.map((step, index) => {
    const chapter = CHAPTERS[step.chapter];
    const callout = step.callout && CALLOUTS[step.callout.kind];
    const caption = step.figure?.caption || step.title;
    const margin = step.aside || callout;
    return html`<section class="ar-sec" id="ar-s${String(index)}" data-sec="${String(index)}">
      <span class="cs-chapter tone-${chapter.tone}">${chapter.label}</span>
      <h2 class="ar-h"><span class="ar-num" aria-hidden="true">${String(index + 1)}</span>${step.title}</h2>
      <div class="ar-cols${margin ? ' has-margin' : ''}">
        <div class="ar-prose cs-body">${step.body.map(h.part)}</div>
        ${margin
          ? html`<aside class="ar-margin">
              ${step.aside ? html`<p class="ar-note"><b>Nota.</b> ${h.text(step.aside)}</p>` : ''}
              ${callout ? html`<div class="cs-callout kind-${step.callout.kind}"><span class="cs-callout-icon" aria-hidden="true">${callout.icon}</span><div><b>${callout.label}.</b> ${h.text(step.callout.text)}</div></div>` : ''}
            </aside>`
          : ''}
      </div>
      <figure class="ar-figure">
        <div class="cs-svg-host" data-figure="${String(index)}"></div>
        <figcaption><b>Figura ${String(index + 1)}.</b> ${caption}</figcaption>
        <div class="cs-metrics">${h.metrics(index)}</div>
      </figure>
      ${step.check
        ? html`<div class="cs-check" data-answer="${String(step.check.answer)}">
            <h3>Teste rápido</h3>
            <p class="cs-check-q">${step.check.q}</p>
            <div class="cs-check-options">${step.check.options.map((option, i) => html`<button type="button" class="cs-option" data-option="${String(i)}">${option}</button>`)}</div>
            <p class="cs-check-why" hidden>${step.check.why}</p>
          </div>`
        : ''}
    </section>`;
  });
  return html`<article class="ar">
    <header class="ar-head">
      <p class="ar-kicker">${lesson.topic || ''}</p>
      <p class="ar-abstract"><b>Resumo.</b> ${lesson.summary}</p>
      ${lesson.goals?.length ? html`<div class="cs-goals"><h3>Nesta aula</h3><ol>${lesson.goals.map((goal) => html`<li><button type="button" data-step="${String(goal.step)}">${goal.text}</button></li>`)}</ol></div>` : ''}
      ${h.before}
    </header>
    ${sections}
    ${h.extras}
  </article>`;
}

/** Desenha a figura de cada seção (a cena do passo, sem animação). → função que desfaz tudo. */
export function mountFigures(root, lesson) {
  const stages = [...root.querySelectorAll('[data-figure]')].map((host) => {
    const step = lesson.steps[Number(host.dataset.figure)];
    const stage = createScene(host, { motion: false, label: `Figura ${Number(host.dataset.figure) + 1}: ${step.figure?.caption || step.title}` });
    stage.update(step.scene, { instant: true });
    return stage;
  });
  return () => stages.forEach((stage) => stage.destroy());
}
