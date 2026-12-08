// O catálogo das aulas: as que vêm com a Sinapse e as do workspace (escritas pelo Claude Code), agrupadas em trilhas
// pelas áreas da biblioteca e, dentro de cada trilha, pelo tema (topic). Também diz quais estudos com texto de cada área
// ainda não viraram aula: é de onde sai o "Criar aula".
import { parseLessonFile } from '../../lib/course.js';
import * as store from '../store.js';
import { isReadable } from '../palette.js';
import { loadLessonFiles } from '../sync.js';
import { BUILTIN_LESSONS } from './index.js';

let workspace = { lessons: [], errors: [], loadedAt: 0 };
let loading = null;

const byOrder = (a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'pt-BR');

/** Lê (de novo) as aulas do workspace guardadas na última sincronização. */
export function loadCatalog({ force = false } = {}) {
  if (loading && !force) return loading;
  loading = loadLessonFiles()
    .catch(() => null)
    .then((cache) => {
      const lessons = [];
      const errors = [];
      for (const [path, text] of Object.entries(cache?.files || {}).sort()) {
        const parsed = parseLessonFile(text, path);
        if (parsed.lesson) lessons.push(parsed.lesson);
        else errors.push(parsed.error);
      }
      workspace = { lessons, errors, loadedAt: cache?.loadedAt || 0 };
      return workspace;
    });
  return loading;
}

/** Todas as aulas; uma do workspace com o mesmo id de uma embutida fica no lugar dela. */
export function allLessons() {
  const mine = new Set(workspace.lessons.map((lesson) => lesson.id));
  return [...BUILTIN_LESSONS.filter((lesson) => !mine.has(lesson.id)), ...workspace.lessons];
}

export const lessonErrors = () => workspace.errors;
export const findLesson = (id) => allLessons().find((lesson) => lesson.id === id) || null;
export const lessonsOfItem = (itemId) => allLessons().filter((lesson) => lesson.source?.itemId === itemId);

/** Os estudos que dá para transformar em aula: os que têm texto (artigo, transcrição ou PDF). */
export const studyable = () => store.allItems().filter((item) => item.status !== 'discarded' && isReadable(item));

/** As aulas de uma área, na ordem da trilha. */
export const lessonsOfArea = (areaId) => allLessons().filter((lesson) => lesson.area === areaId).sort(byOrder);

/**
 * As trilhas: uma por área com aula ou com estudo que pode virar aula, na ordem das categorias da biblioteca.
 * → [{ id, name, icon, color, lessons, pending (estudos sem aula) }]
 */
export function areas() {
  const withLesson = new Set(allLessons().map((lesson) => lesson.source?.itemId).filter(Boolean));
  const items = studyable();
  return store.state.meta.categories
    .map((category) => ({
      id: category.id,
      name: category.name,
      icon: category.icon || '📚',
      color: category.color || '',
      lessons: lessonsOfArea(category.id),
      pending: items.filter((item) => item.category === category.id && !withLesson.has(item.id)),
    }))
    .filter((area) => area.lessons.length || area.pending.length);
}

export const areaById = (id) => {
  const category = store.state.meta.categories.find((c) => c.id === id);
  return category ? { id: category.id, name: category.name, icon: category.icon || '📚', color: category.color || '' } : null;
};

/** As aulas de uma área agrupadas por tema, na ordem da primeira aula de cada tema. → [{ topic, lessons }] */
export function topicsOf(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    const topic = lesson.topic || 'Outras aulas';
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic).push(lesson);
  }
  return [...groups].map(([topic, list]) => ({ topic, lessons: list }));
}
