// 💡 Ideias de projeto: cada aula traz duas ou três (lesson.projects), e cada pergunta mostra a da aula dela que mais
// combina com o assunto. Guardar uma ideia cria um projeto com os passos como tarefas; quando ela cresce em cima de um
// projeto que já existe (base), os passos podem virar tarefas dele. Tudo aqui é puro (sem armazenamento); o Android tem
// uma cópia em Ideas.kt — mudou aqui, mude lá.
import { normalizeText, uid } from './util.js';

const text = (value) => String(value ?? '').trim();
const texts = (value) => (Array.isArray(value) ? value : []).map(text).filter(Boolean);

/** As ideias da aula, completas: [{ title, what, steps, done, hours, base, terms }]. Uma sem título ou sem descrição não conta. */
export function lessonIdeas(lesson) {
  return (Array.isArray(lesson?.projects) ? lesson.projects : [])
    .map((raw) => ({ title: text(raw?.title), what: text(raw?.what), steps: texts(raw?.steps), done: text(raw?.done), hours: Math.max(0, Number(raw?.hours) || 0), base: text(raw?.base), terms: texts(raw?.terms) }))
    .filter((idea) => idea.title && idea.what);
}

/** Quanto tempo leva, para decidir se dá para começar hoje. */
export const ideaTime = ({ hours }) => (!hours ? '' : hours <= 4 ? 'uma tarde' : hours <= 10 ? 'um fim de semana' : 'uma semana ou mais');

const isWord = (char) => /[a-z0-9]/.test(char || '');

/** O termo aparece no começo de uma palavra; um termo de até 3 letras precisa ser a palavra inteira ("c", "git"). Os dois já normalizados. */
export function hasTerm(haystack, term) {
  if (!term) return false;
  for (let at = haystack.indexOf(term); at >= 0; at = haystack.indexOf(term, at + 1)) {
    if (!isWord(haystack[at - 1]) && (term.length > 3 || !isWord(haystack[at + term.length]))) return true;
  }
  return false;
}

/** O mesmo número no PC e no celular (o hashCode do Java, sem sinal). */
const hash = (value) => [...Array(value.length).keys()].reduce((h, i) => (Math.imul(31, h) + value.charCodeAt(i)) | 0, 0) >>> 0;

/** A ideia da aula que combina com a pergunta: a que tem mais termos no texto dela; no empate, sempre a mesma para a mesma pergunta. */
export function ideaForQuestion(lesson, question) {
  const ideas = lessonIdeas(lesson);
  if (ideas.length < 2) return ideas[0] || null;
  const source = normalizeText([question.topic, question.q, question.code, ...(question.options || []), question.why].filter(Boolean).join('\n'));
  const scores = ideas.map((idea) => idea.terms.filter((term) => hasTerm(source, normalizeText(term))).length);
  const best = Math.max(...scores);
  const tied = ideas.filter((_, i) => scores[i] === best);
  return tied[hash(question.key) % tied.length];
}

const named = (projects, name) => (name ? projects.find((project) => normalizeText(project.name) === normalizeText(name)) || null : null);

/** O projeto em que a ideia já foi guardada. */
export const savedIdea = (idea, projects) => named(projects, idea.title);

/** O projeto da pessoa em cima do qual a ideia cresce. */
export const ideaBase = (idea, projects) => named(projects, idea.base);

/** O projeto novo de uma ideia, para o createProject. itemId: o estudo de origem da aula, se ainda existe. */
export function ideaProject(idea, lesson, itemId = '') {
  return {
    name: idea.title,
    description: idea.what,
    goal: idea.done ? `Pronto quando: ${idea.done}` : '',
    status: 'idea',
    itemIds: itemId ? [itemId] : [],
    tasks: idea.steps.map((step) => ({ id: uid('tsk'), text: step, done: false })),
    notes: [`Ideia da aula “${lesson.title}”.`, idea.base && `Dá para fazer em cima do projeto ${idea.base}.`].filter(Boolean).join(' '),
  };
}

/** Os passos da ideia que ainda não são tarefas do projeto, como tarefas. */
export function ideaTasks(idea, project) {
  const known = new Set((project.tasks || []).map((task) => normalizeText(task.text)));
  return idea.steps
    .map((step) => `${step} (ideia “${idea.title}”)`.slice(0, 500))
    .filter((task) => !known.has(normalizeText(task)))
    .map((task) => ({ id: uid('tsk'), text: task, done: false }));
}

/** Os problemas das ideias de uma aula (para a conferência): o que falta em cada uma. */
export function ideaProblems(lesson) {
  if (lesson.projects == null) return [];
  if (!Array.isArray(lesson.projects)) return ['projects não é uma lista'];
  return lesson.projects.flatMap((idea, index) => {
    const name = `ideia ${index + 1}${idea?.title ? ` (${idea.title})` : ''}`;
    const missing = ['title', 'what', 'done'].filter((key) => !text(idea?.[key])).concat(texts(idea?.steps).length ? [] : ['steps'], texts(idea?.terms).length ? [] : ['terms'], Number(idea?.hours) > 0 ? [] : ['hours']);
    return missing.length ? [`${name}: falta ${missing.join(', ')}`] : [];
  });
}
