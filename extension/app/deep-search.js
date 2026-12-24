// O índice da busca em tudo (Ctrl+K): o texto dos estudos, as notas e destaques, as anotações, as aulas e as tarefas.
// Montado na primeira busca e refeito só no que mudou: o texto de um estudo é relido quando o estudo muda (updatedAt);
// o resto é barato e sai de novo da memória a cada busca.
import * as store from './store.js';
import { allLessons, loadCatalog } from './course/catalog.js';
import { contentToText, htmlToText, makeDoc, markdownToText, searchDocs } from '../lib/search.js';

const contents = new Map(); // itemId → { stamp, doc }
const lessonDocs = new Map(); // lessonId → { lesson, doc }

async function contentDocs() {
  const items = store.allItems().filter((item) => item.status !== 'discarded' && (item.hasArticle || item.hasPdfText || item.hasTranscript));
  const alive = new Set(items.map((item) => item.id));
  for (const id of contents.keys()) if (!alive.has(id)) contents.delete(id);
  const stale = items.filter((item) => contents.get(item.id)?.stamp !== item.updatedAt);
  // Em lotes, para não segurar o armazenamento com centenas de leituras de uma vez.
  for (let i = 0; i < stale.length; i += 16) {
    await Promise.all(
      stale.slice(i, i + 16).map(async (item) => {
        const text = contentToText(await store.getContent(item.id).catch(() => null));
        contents.set(item.id, { stamp: item.updatedAt, doc: text ? makeDoc({ kind: 'content', id: item.id, title: item.title, text, ref: item }) : null });
      }),
    );
  }
  return [...contents.values()].map((entry) => entry.doc).filter(Boolean);
}

function studyDocs() {
  return store
    .allItems()
    .filter((item) => item.status !== 'discarded')
    .map((item) => {
      const text = [item.description, item.notes, item.summary, ...(item.highlights || []).map((h) => h.text)].filter(Boolean).map(markdownToText).join(' · ');
      return text ? makeDoc({ kind: 'study', id: item.id, title: item.title, text, ref: item }) : null;
    })
    .filter(Boolean);
}

function noteDocs() {
  return store.allNotes().map((note) => {
    const text = [note.text, ...note.replies.map((reply) => reply.text)].join(' · ');
    return makeDoc({ kind: 'note', id: note.id, title: note.text.split('\n')[0].slice(0, 90) || 'Anotação', text, ref: note });
  });
}

const exerciseTexts = (exercise) => (exercise ? [exercise.title, ...(exercise.intro || []), exercise.hint || '', ...exercise.items.flatMap((item) => [...item.q, ...item.a])] : []);

/** O que a aula tem além dos passos: palpite, exercício, erros comuns, perguntas para lembrar, vocabulário e fontes. */
const lessonExtras = (lesson) =>
  [lesson.guess?.q || '', lesson.guess?.why || '', ...exerciseTexts(lesson.exercise), ...(lesson.mistakes || []).flatMap((m) => [m.wrong, m.right]), ...(lesson.recall || []).flatMap((r) => [r.q, r.a]), ...(lesson.glossary || []).map((g) => `${g.term}: ${g.def}`), ...(lesson.sources || []).map((s) => `${s.title}: ${s.note || ''}`)].map(htmlToText);

function lessonsAsDocs() {
  const out = [];
  for (const lesson of allLessons()) {
    const cached = lessonDocs.get(lesson.id);
    if (cached?.lesson === lesson) {
      out.push(cached.doc);
      continue;
    }
    const text = [lesson.summary, ...lesson.steps.flatMap((step) => [step.title, ...step.body.map(htmlToText), step.callout?.text ? htmlToText(step.callout.text) : '', ...(step.more || []).flatMap((part) => [part.title, ...part.body.map(htmlToText)])]), ...lessonExtras(lesson)].filter(Boolean).join(' · ');
    const doc = makeDoc({ kind: 'lesson', id: lesson.id, title: lesson.title, text, ref: lesson });
    lessonDocs.set(lesson.id, { lesson, doc });
    out.push(doc);
  }
  return out;
}

function taskDocs() {
  return store.allProjects().flatMap((project) =>
    project.tasks.map((task) => makeDoc({ kind: 'task', id: `${project.id}:${task.id}`, title: task.text, text: `${task.text} · ${project.name}`, ref: { project, task } })),
  );
}

/** Todos os documentos do índice (também usados pelo "O que eu sei sobre…", views/knowledge.js). */
export async function allDocs() {
  await loadCatalog().catch(() => null);
  return [...(await contentDocs()), ...studyDocs(), ...noteDocs(), ...lessonsAsDocs(), ...taskDocs()];
}

/** Busca em tudo. → [{ doc, score, snippet }] (doc.kind diz o que é; doc.ref, o objeto). */
export async function deepSearch(query, { limit = 40 } = {}) {
  return searchDocs(await allDocs(), query, { limit });
}
