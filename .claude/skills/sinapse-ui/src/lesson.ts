// Sinapse UI — a tela de AULA: passos com texto à esquerda e um diagrama animado à direita (como um curso de system design).
//   import { mountLesson } from './lesson.js';
//   const off = mountLesson(view, lesson, { backHref: '#/estudar', onStep(i) {} });   // off() desmonta
// O formato de `lesson` está em reference/scene-and-lessons.md. Teclas: ← → Home End.
import { $, html, need, raw } from './core.js';
import type { SafeHtml } from './core.js';
import { formatValue } from './figures.js';
import { createScene } from './scene.js';
import type { Scene } from './scene.js';

/* ---------- o formato da aula ---------- */
export type ChapterId = 'contexto' | 'problema' | 'tecnica' | 'solucao' | 'tradeoff' | 'insight' | 'recap';
export type CalloutKind = 'insight' | 'dica' | 'alerta' | 'proxima';
export type Level = 'iniciante' | 'intermediario' | 'avancado';
export interface LessonMetric { key: string; label: string; unit?: string; better?: 'low' | 'high' }
export interface LessonStep {
  short: string;
  chapter: ChapterId;
  title: string;
  body: string[];
  callout?: { kind: CalloutKind; text: string };
  changes?: string[];
  metrics?: Record<string, number | null>;
  check?: { q: string; options: string[]; answer: number; why: string };
  scene: Scene;
}
export interface Lesson { id?: string; title: string; summary?: string; minutes: number; level: Level; area?: string; topic?: string; order?: number; metrics?: LessonMetric[]; goals?: { text: string; step: number }[]; steps: LessonStep[] }
export interface LessonOptions { backHref?: string; backLabel?: string; area?: { icon?: string; color?: string } | null; nextHref?: string; nextLabel?: string; /** o passo em que abre */ start?: number; onStep?: (step: number, furthest: number) => void }

export const CHAPTERS: Record<ChapterId, { label: string; tone: string }> = {
  contexto: { label: 'Contexto', tone: 'sand' },
  problema: { label: 'Problema', tone: 'red' },
  tecnica: { label: 'Técnica', tone: 'blue' },
  solucao: { label: 'Solução', tone: 'green' },
  tradeoff: { label: 'Trade-off', tone: 'amber' },
  insight: { label: 'Insight', tone: 'violet' },
  recap: { label: 'Resumo', tone: 'ink' },
};
export const CALLOUTS: Record<CalloutKind, { label: string; icon: string }> = {
  insight: { label: 'Para guardar', icon: '💡' },
  dica: { label: 'Dica', icon: '👉' },
  alerta: { label: 'Cuidado', icon: '⚠️' },
  proxima: { label: 'Próxima aula', icon: '➜' },
};
export const LEVELS: Record<Level, string> = { iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' };

/* O HTML dos textos das aulas passa por uma lista fechada de tags e classes antes de entrar na página. */
const TAGS = new Set(['b', 'strong', 'i', 'em', 'code', 'pre', 'span', 'ul', 'ol', 'li', 'p', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub', 'small', 'kbd', 'blockquote']);
const CLASSES: Record<string, RegExp> = { span: /^term$/, ul: /^takeaways$/, table: /^compare$/, code: /^language-[\w+#.-]+$/ };
export function cleanHtml(source: string): string {
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, 'text/html');
  const walk = (parent: Element) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) continue;
      if (!(node instanceof Element)) { node.remove(); continue; }
      const tag = node.tagName.toLowerCase();
      if (!TAGS.has(tag)) { node.replaceWith(doc.createTextNode(node.textContent ?? '')); continue; }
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
const clean = (source: string): SafeHtml => raw(cleanHtml(source));

function metricTiles(lesson: Lesson, index: number): SafeHtml[] {
  const now: Record<string, number | null> = lesson.steps[index].metrics || {};
  const before: Record<string, number | null> = index > 0 ? lesson.steps[index - 1].metrics || {} : {};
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
const changeKind = (line: string): 'add' | 'remove' | 'change' => (/^\+/.test(line) ? 'add' : /^[−-]/.test(line) ? 'remove' : 'change');

function stepText(lesson: Lesson, index: number): SafeHtml {
  const step = lesson.steps[index];
  const chapter = CHAPTERS[step.chapter] || CHAPTERS.contexto;
  const note = step.callout;
  const callout = note && CALLOUTS[note.kind];
  return html`
    <div class="cs-step-head"><span class="cs-chapter tone-${chapter.tone}">${chapter.label}</span><span class="cs-step-count">Passo ${index + 1} de ${lesson.steps.length}</span></div>
    <h2 class="cs-step-title">${step.title}</h2>
    <div class="cs-body">${step.body.map((part) => clean(BLOCK.test(part) ? part : `<p>${part}</p>`))}</div>
    ${index === 0 && lesson.goals?.length ? html`<div class="cs-goals"><h3>Nesta aula</h3><ol>${lesson.goals.map((g) => html`<li><button type="button" data-step="${g.step}">${g.text}</button></li>`)}</ol></div>` : ''}
    ${note && callout ? html`<aside class="cs-callout kind-${note.kind}"><span aria-hidden="true">${callout.icon}</span><div><b>${callout.label}.</b> ${clean(note.text)}</div></aside>` : ''}
    ${step.changes?.length ? html`<div class="cs-changes"><h3>O que mudou</h3><ul>${step.changes.map((line) => html`<li class="is-${changeKind(line)}">${line.replace(/^[+~−-]\s*/, '')}</li>`)}</ul></div>` : ''}
    ${step.check ? html`<div class="cs-check" data-answer="${step.check.answer}"><h3>Teste rápido</h3><p class="cs-check-q">${step.check.q}</p>
        <div class="cs-check-options">${step.check.options.map((o, i) => html`<button type="button" class="cs-option" data-option="${i}">${o}</button>`)}</div>
        <p class="cs-check-why" hidden>${step.check.why}</p></div>` : ''}`;
}
function strip(lesson: Lesson, current: number, seen: number): SafeHtml[] {
  return lesson.steps.map((step, i) => {
    const chapter = CHAPTERS[step.chapter] || CHAPTERS.contexto;
    const cls = ['cs-strip-step', i === current && 'is-current', i <= seen && 'is-seen'].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" data-step="${i}" title="${chapter.label}: ${step.title}" ${i === current ? raw('aria-current="step"') : ''}><span class="cs-strip-dot tone-${chapter.tone}" aria-hidden="true"></span><span>${step.short}</span></button>`;
  });
}
function legend(lesson: Lesson): SafeHtml[] {
  const tones = new Set(lesson.steps.flatMap((s) => (s.scene.flows || []).map((f): string => f.tone || 'accent')));
  const labels: Record<string, string> = { accent: 'pedido', ok: 'resposta', warn: 'lento ou desatualizado', danger: 'erro', violet: 'mensagem ou cópia' };
  return [...tones].filter((t) => labels[t]).map((t) => html`<span class="cs-legend-item"><span class="cs-legend-dot tone-${t}"></span>${labels[t]}</span>`);
}

/** Monta a aula em `view` (um .view ou qualquer contêiner). Devolve a função que desmonta. */
export function mountLesson(view: HTMLElement, lesson: Lesson, { backHref = '#/estudar', backLabel = 'Trilha', area = null, nextHref = '', nextLabel = '', start = 0, onStep }: LessonOptions = {}): () => void {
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
  const stage = createScene(need('.cs-svg-host', view), { motion: !reduced.matches, label: `Diagrama: ${lesson.title}` });

  function footer(): void {
    need<HTMLButtonElement>('[data-go="prev"]', view).disabled = current === 0;
    const last = current === total - 1;
    need('.cs-foot-next', view).innerHTML = String(!last
      ? html`<button type="button" class="btn btn-primary" data-go="next">Próximo: ${lesson.steps[current + 1].short} →</button>`
      : html`<a class="btn btn-primary" href="${nextHref || backHref}">${nextLabel || 'Concluir e voltar'} →</a>`);
  }
  function show(index: number, { instant = false }: { instant?: boolean } = {}): void {
    current = Math.min(total - 1, Math.max(0, index));
    seen = Math.max(seen, current);
    need('.cs-text', view).innerHTML = String(stepText(lesson, current));
    need('.cs-text', view).scrollTop = 0;
    need('.cs-strip', view).innerHTML = String(html`${strip(lesson, current, seen)}`);
    $('.cs-strip .is-current', view)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    need('.cs-metrics', view).innerHTML = String(html`${metricTiles(lesson, current)}`);
    stage.update(lesson.steps[current].scene, { instant });
    footer();
    onStep?.(current, seen);
  }
  const onClick = (event: MouseEvent) => {
    const t = (event.target as Element).closest<HTMLElement>('[data-step], [data-go], [data-option]');
    if (!t) return;
    if (t.dataset.step != null) show(Number(t.dataset.step));
    else if (t.dataset.go === 'prev') show(current - 1);
    else if (t.dataset.go === 'next') show(current + 1);
    else if (t.dataset.option != null) {
      const box = t.closest<HTMLElement>('.cs-check');
      if (!box) return;
      const answer = Number(box.dataset.answer);
      for (const o of box.querySelectorAll<HTMLButtonElement>('.cs-option')) {
        const i = Number(o.dataset.option);
        o.classList.toggle('is-right', i === answer);
        o.classList.toggle('is-wrong', o === t && i !== answer);
        o.disabled = true;
      }
      const why = need('.cs-check-why', box);
      why.hidden = false;
      why.classList.toggle('is-right', Number(t.dataset.option) === answer);
    }
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
    const moves: Record<string, number> = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: total - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    show(moves[event.key]);
  };
  view.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  show(current, { instant: true });
  return () => { view.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); stage.destroy(); };
}
