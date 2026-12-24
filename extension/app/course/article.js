// A aula como artigo: todos os passos numa página que rola, numa coluna de leitura, com o índice ao lado. Cada passo
// vira uma seção numerada com o texto, a figura (a cena do passo, parada e recortada, com as métricas e a legenda de
// step.figure.caption), o quadro de destaque, a nota (step.aside), os aprofundamentos (step.more) e o teste rápido; no fim,
// o exercício com a solução, os erros comuns, as perguntas para lembrar, o vocabulário, as leituras e as fontes. Tudo isso é opcional. Só monta o HTML e as figuras; o progresso, os cliques e o menu continuam em views/course.js.
import { html } from '../../lib/dom.js';
import { CALLOUTS, CHAPTERS, isWebUrl } from '../../lib/course.js';
import { guessAnswerHtml, guessHtml } from './guess.js';
import { createScene } from './scene.js';

/**
 * O HTML do artigo. h: { part (um parágrafo do corpo → HTML), text (HTML limpo de um texto), metrics (as métricas do
 * passo), before (a caixa "Antes desta aula"), extras (o que vem depois da última seção) } — vêm de views/course.js.
 */
export function articleHtml(lesson, h) {
  let figure = 0;
  const sections = lesson.steps.map((step, index) => {
    const chapter = CHAPTERS[step.chapter];
    const callout = step.callout && CALLOUTS[step.callout.kind];
    const caption = step.figure?.caption;
    const metrics = String(h.metrics(index)).trim();
    figure += 1;
    return html`<section class="ar-sec" id="ar-s${String(index)}" data-sec="${String(index)}">
      <p class="ar-eyebrow tone-${chapter.tone}"><span class="ar-num">${String(index + 1).padStart(2, '0')}</span>${chapter.label}</p>
      <h2 class="ar-h">${step.title}</h2>
      <div class="ar-prose cs-body">${step.body.map(h.part)}</div>
      <figure class="ar-figure">
        <div class="cs-svg-host" data-figure="${String(index)}"></div>
        ${metrics ? html`<div class="cs-metrics">${h.metrics(index)}</div>` : ''}
        ${caption ? html`<figcaption><b>Figura ${String(figure)}.</b> ${caption}</figcaption>` : ''}
      </figure>
      ${callout ? html`<div class="cs-callout kind-${step.callout.kind}"><span class="cs-callout-icon" aria-hidden="true">${callout.icon}</span><div><b>${callout.label}.</b> ${h.text(step.callout.text)}</div></div>` : ''}
      ${step.aside ? html`<aside class="ar-note"><b>Nota.</b> ${h.text(step.aside)}</aside>` : ''}
      ${(step.more || []).map((part) => html`<section class="ar-more"><h3>${part.title}</h3><div class="ar-prose cs-body">${part.body.map(h.part)}</div></section>`)}
      ${guessAnswerHtml(lesson, index)}
      ${checkHtml(step.check)}
    </section>`;
  });
  return html`<article class="ar">
    <header class="ar-head">
      <p class="ar-kicker">${lesson.topic || 'Aula'}</p>
      <p class="ar-title">${lesson.title}</p>
      <p class="ar-dek">${lesson.summary}</p>
      <p class="ar-meta">${String(lesson.minutes)} min de leitura · ${String(lesson.steps.length)} seções</p>
      ${lesson.goals?.length ? html`<div class="cs-goals"><h3>Nesta aula</h3><ol>${lesson.goals.map((goal) => html`<li><button type="button" data-step="${String(goal.step)}">${goal.text}</button></li>`)}</ol></div>` : ''}
      ${h.before}
      ${guessHtml(lesson)}
    </header>
    ${sections}
    ${reviewHtml(lesson, h)}
    <div class="ar-extras">${h.extras}</div>
  </article>`;
}

/** O teste rápido de um passo. Escolher uma opção (views/course.js) mostra por que ela erra (check.wrong) e a explicação. */
export function checkHtml(check) {
  if (!check) return '';
  return html`<div class="cs-check" data-answer="${String(check.answer)}">
    <h3>Teste rápido</h3>
    <p class="cs-check-q">${check.q}</p>
    <div class="cs-check-options">${check.options.map((option, i) => html`<button type="button" class="cs-option" data-option="${String(i)}">${option}</button>`)}</div>
    <div class="cs-check-why" role="status" hidden>
      ${(check.wrong || []).map((reason, i) => (reason ? html`<p data-miss="${String(i)}" hidden>${reason}</p>` : ''))}
      <p>${check.why}</p>
    </div>
  </div>`;
}

/** O exercício do fim: a situação, uma dica fechada e, em cada pergunta, a resposta fechada. */
function exerciseHtml(exercise, { part, text }) {
  const prose = (blocks) => html`<div class="ar-prose cs-body">${blocks.map(part)}</div>`;
  return html`<section class="ar-exercise">
    <p class="ar-eyebrow">Exercício</p>
    <h2>${exercise.title}</h2>
    ${exercise.intro?.length ? prose(exercise.intro) : ''}
    ${exercise.hint ? html`<details class="ar-hint"><summary>💡 Uma dica</summary><p>${text(exercise.hint)}</p></details>` : ''}
    <ol class="ar-tasks">${exercise.items.map((item) => html`<li>${prose(item.q)}<details class="ar-recall"><summary>Ver a resposta</summary>${prose(item.a)}</details></li>`)}</ol>
  </section>`;
}

/**
 * O fim da aula, para fixar: exercício, erros comuns, perguntas para responder de cabeça, vocabulário, leituras e
 * fontes. Cada parte é opcional. h: { part, text }, como em articleHtml.
 */
export function reviewHtml(lesson, h) {
  const { text } = h;
  const { exercise, mistakes = [], recall = [], glossary = [], further = [] } = lesson;
  const sources = (lesson.sources || []).filter((source) => isWebUrl(source.url));
  if (!exercise && ![mistakes, recall, glossary, further, sources].some((list) => list.length)) return '';
  return html`<section class="ar-review" aria-label="Para fixar">
    ${exercise ? exerciseHtml(exercise, h) : ''}
    ${mistakes.length
      ? html`<h2>Erros comuns</h2><ul class="ar-mistakes">${mistakes.map((m) => html`<li><p class="ar-wrong"><span aria-hidden="true">✗</span><span><b class="sr-only">Errado: </b>${text(m.wrong)}</span></p><p class="ar-right"><span aria-hidden="true">✓</span><span><b class="sr-only">Certo: </b>${text(m.right)}</span></p></li>`)}</ul>`
      : ''}
    ${recall.length
      ? html`<h2>Responda sem olhar</h2><p class="muted">Tente dizer a resposta em voz alta antes de abrir.</p>${recall.map((r) => html`<details class="ar-recall"><summary>${text(r.q)}</summary><p>${text(r.a)}</p></details>`)}`
      : ''}
    ${glossary.length ? html`<h2>Vocabulário</h2><dl class="ar-glossary">${glossary.map((g) => html`<div><dt>${text(g.term)}</dt><dd>${text(g.def)}</dd></div>`)}</dl>` : ''}
    ${further.length ? html`<h2>Para ir além</h2><ul class="ar-further">${further.map((f) => html`<li>${text(f)}</li>`)}</ul>` : ''}
    ${sources.length
      ? html`<h2>Fontes</h2><p class="muted">Para conferir e ir mais fundo.</p><ul class="ar-sources">${sources.map((s) => html`<li><a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.title}</a>${s.note ? html`<p>${text(s.note)}</p>` : ''}</li>`)}</ul>`
      : ''}
  </section>`;
}

/** Recorta a cena no que está desenhado: a figura não carrega o palco vazio em volta. */
function crop(host) {
  const svg = host.querySelector('svg');
  const box = svg?.getBBox();
  if (!box?.width || !box.height) return;
  const pad = 24;
  // Largura mínima, para uma cena de dois nós não virar um cartaz.
  const w = Math.max(box.width + pad * 2, 640);
  const height = Math.max(box.height + pad * 2, 170);
  svg.setAttribute('viewBox', `${box.x + box.width / 2 - w / 2} ${box.y + box.height / 2 - height / 2} ${w} ${height}`);
  host.style.aspectRatio = `${w} / ${height}`;
}

/** Desenha a figura de cada seção (a cena do passo, sem animação). → função que desfaz tudo. */
export function mountFigures(root, lesson) {
  let alive = true;
  const hosts = [...root.querySelectorAll('[data-figure]')];
  const stages = hosts.map((host) => {
    const step = lesson.steps[Number(host.dataset.figure)];
    const stage = createScene(host, { motion: false, label: `Figura ${Number(host.dataset.figure) + 1}: ${step.figure?.caption || step.title}` });
    stage.update(step.scene, { instant: true });
    crop(host);
    return stage;
  });
  // A fonte pode chegar depois do primeiro desenho e mudar o tamanho dos textos.
  document.fonts?.ready.then(() => alive && hosts.forEach(crop));
  return () => {
    alive = false;
    stages.forEach((stage) => stage.destroy());
  };
}
