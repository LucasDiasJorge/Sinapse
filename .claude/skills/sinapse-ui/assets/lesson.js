// Sinapse UI — a tela de AULA: passos com texto à esquerda e um diagrama animado à direita (como um curso de system design).
//   import { mountLesson } from './lesson.js';
//   const off = mountLesson(view, lesson, { backHref: '#/estudar', onStep(i) {} });   // off() desmonta
// O formato de `lesson` está em reference/scene-and-lessons.md. Teclas: ← → Home End.
import { html, raw, $, createScene } from './sinapse.js';

export const CHAPTERS = {
  contexto: { label: 'Contexto', tone: 'sand' },
  problema: { label: 'Problema', tone: 'red' },
  tecnica: { label: 'Técnica', tone: 'blue' },
  solucao: { label: 'Solução', tone: 'green' },
  tradeoff: { label: 'Trade-off', tone: 'amber' },
  insight: { label: 'Insight', tone: 'violet' },
  recap: { label: 'Resumo', tone: 'ink' },
};
export const CALLOUTS = {
  insight: { label: 'Para guardar', icon: '💡' },
  dica: { label: 'Dica', icon: '👉' },
  alerta: { label: 'Cuidado', icon: '⚠️' },
  proxima: { label: 'Próxima aula', icon: '➜' },
};
export const LEVELS = { iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' };

/* O HTML dos textos das aulas passa por uma lista fechada de tags e classes antes de entrar na página. */
const TAGS = new Set(['b', 'strong', 'i', 'em', 'code', 'pre', 'span', 'ul', 'ol', 'li', 'p', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub', 'small', 'kbd', 'blockquote']);
const CLASSES = { span: /^term$/, ul: /^takeaways$/, table: /^compare$/, code: /^language-[\w+#.-]+$/ };
export function cleanHtml(source) {
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, 'text/html');
  const walk = (parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) continue;
      if (node.nodeType !== 1) { node.remove(); continue; }
      const tag = node.tagName.toLowerCase();
      if (!TAGS.has(tag)) { node.replaceWith(doc.createTextNode(node.textContent)); continue; }
      const cls = node.getAttribute('class');
      for (const attr of [...node.attributes]) node.removeAttribute(attr.name);
      if (cls && CLASSES[tag]?.test(cls)) node.setAttribute('class', cls);
      walk(node);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
const BLOCK = /^\s*<(ul|ol|pre|table|div|figure|blockquote|p)\b/;
const clean = (source) => raw(cleanHtml(source));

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
  const chapter = CHAPTERS[step.chapter] || CHAPTERS.contexto;
  const callout = step.callout && CALLOUTS[step.callout.kind];
  return html`
    <div class="cs-step-head"><span class="cs-chapter tone-${chapter.tone}">${chapter.label}</span><span class="cs-step-count">Passo ${index + 1} de ${lesson.steps.length}</span></div>
    <h2 class="cs-step-title">${step.title}</h2>
    <div class="cs-body">${step.body.map((part) => clean(BLOCK.test(part) ? part : `<p>${part}</p>`))}</div>
    ${index === 0 && lesson.goals?.length ? html`<div class="cs-goals"><h3>Nesta aula</h3><ol>${lesson.goals.map((g) => html`<li><button type="button" data-step="${g.step}">${g.text}</button></li>`)}</ol></div>` : ''}
    ${callout ? html`<aside class="cs-callout kind-${step.callout.kind}"><span aria-hidden="true">${callout.icon}</span><div><b>${callout.label}.</b> ${clean(step.callout.text)}</div></aside>` : ''}
    ${step.changes?.length ? html`<div class="cs-changes"><h3>O que mudou</h3><ul>${step.changes.map((line) => html`<li class="is-${changeKind(line)}">${line.replace(/^[+~−-]\s*/, '')}</li>`)}</ul></div>` : ''}
    ${step.check ? html`<div class="cs-check" data-answer="${step.check.answer}"><h3>Teste rápido</h3><p class="cs-check-q">${step.check.q}</p>
        <div class="cs-check-options">${step.check.options.map((o, i) => html`<button type="button" class="cs-option" data-option="${i}">${o}</button>`)}</div>
        <p class="cs-check-why" hidden>${step.check.why}</p></div>` : ''}`;
}
function strip(lesson, current, seen) {
  return lesson.steps.map((step, i) => {
    const chapter = CHAPTERS[step.chapter] || CHAPTERS.contexto;
    const cls = ['cs-strip-step', i === current && 'is-current', i <= seen && 'is-seen'].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" data-step="${i}" title="${chapter.label}: ${step.title}" ${i === current ? raw('aria-current="step"') : ''}><span class="cs-strip-dot tone-${chapter.tone}" aria-hidden="true"></span><span>${step.short}</span></button>`;
  });
}
function legend(lesson) {
  const tones = new Set(lesson.steps.flatMap((s) => (s.scene.flows || []).map((f) => f.tone || 'accent')));
  const labels = { accent: 'pedido', ok: 'resposta', warn: 'lento ou desatualizado', danger: 'erro', violet: 'mensagem ou cópia' };
  return [...tones].filter((t) => labels[t]).map((t) => html`<span class="cs-legend-item"><span class="cs-legend-dot tone-${t}"></span>${labels[t]}</span>`);
}

/** Monta a aula em `view` (um .view ou qualquer contêiner). Devolve a função que desmonta. */
export function mountLesson(view, lesson, { backHref = '#/estudar', backLabel = 'Trilha', area = null, nextHref = '', nextLabel = '', start = 0, onStep } = {}) {
  const total = lesson.steps.length;
  let current = Math.min(total - 1, Math.max(0, start));
  let seen = current;
  view.innerHTML = String(html`
    <div class="cs-lesson">
      <header class="cs-top">
        <a class="btn btn-ghost" href="${backHref}" title="Voltar">← ${backLabel}</a>
        <div class="cs-crumb"${area?.color ? raw(` style="--tone:${area.color}"`) : ''}>
          <span class="cs-num" aria-hidden="true">${area?.icon || '🧭'}</span>
          ${lesson.topic ? html`<span class="cs-crumb-module">${lesson.topic}</span><span class="cs-crumb-sep" aria-hidden="true">/</span>` : ''}
          <h1>${lesson.title}</h1>
        </div>
        <span class="cs-top-meta">${lesson.minutes} min · ${LEVELS[lesson.level] || ''}</span>
      </header>
      <nav class="cs-strip" aria-label="Passos da aula"></nav>
      <div class="cs-main">
        <article class="cs-text" aria-live="polite"></article>
        <section class="cs-stage" aria-label="Diagrama"><div class="cs-svg-host"></div><div class="cs-legend">${legend(lesson)}</div><div class="cs-metrics"></div></section>
      </div>
      <footer class="cs-foot"><button type="button" class="btn" data-go="prev">← Anterior</button><span class="cs-foot-hint">← → para navegar</span><span class="cs-foot-next"></span></footer>
    </div>`);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = createScene($('.cs-svg-host', view), { motion: !reduced.matches, label: `Diagrama: ${lesson.title}` });

  function footer() {
    $('[data-go="prev"]', view).disabled = current === 0;
    const last = current === total - 1;
    $('.cs-foot-next', view).innerHTML = String(!last
      ? html`<button type="button" class="btn btn-primary" data-go="next">Próximo: ${lesson.steps[current + 1].short} →</button>`
      : html`<a class="btn btn-primary" href="${nextHref || backHref}">${nextLabel || 'Concluir e voltar'} →</a>`);
  }
  function show(index, { instant = false } = {}) {
    current = Math.min(total - 1, Math.max(0, index));
    seen = Math.max(seen, current);
    $('.cs-text', view).innerHTML = String(stepText(lesson, current));
    $('.cs-text', view).scrollTop = 0;
    $('.cs-strip', view).innerHTML = String(html`${strip(lesson, current, seen)}`);
    $('.cs-strip .is-current', view)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('.cs-metrics', view).innerHTML = String(html`${metricTiles(lesson, current)}`);
    stage.update(lesson.steps[current].scene, { instant });
    footer();
    onStep?.(current, seen);
  }
  const onClick = (event) => {
    const t = event.target.closest('[data-step], [data-go], [data-option]');
    if (!t) return;
    if (t.dataset.step != null) show(Number(t.dataset.step));
    else if (t.dataset.go === 'prev') show(current - 1);
    else if (t.dataset.go === 'next') show(current + 1);
    else if (t.dataset.option != null) {
      const box = t.closest('.cs-check');
      const answer = Number(box.dataset.answer);
      for (const o of box.querySelectorAll('.cs-option')) {
        const i = Number(o.dataset.option);
        o.classList.toggle('is-right', i === answer);
        o.classList.toggle('is-wrong', o === t && i !== answer);
        o.disabled = true;
      }
      const why = box.querySelector('.cs-check-why');
      why.hidden = false;
      why.classList.toggle('is-right', Number(t.dataset.option) === answer);
    }
  };
  const onKey = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
    const moves = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: total - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    show(moves[event.key]);
  };
  view.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  show(current, { instant: true });
  return () => { view.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); stage.destroy(); };
}
