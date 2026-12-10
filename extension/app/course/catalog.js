// O catálogo das aulas: as que vêm com a Sinapse e as do workspace (escritas pelo Claude Code), agrupadas em trilhas
// pelas áreas da biblioteca e, dentro de cada trilha, na ordem da trilha do objetivo, pelas etapas dela. Também diz quais estudos com texto de cada área
// ainda não viraram aula: é de onde sai o "Criar aula".
import { parseLessonFile } from '../../lib/course.js';
import * as store from '../store.js';
import { isReadable } from '../palette.js';
import { loadLessonFiles } from '../sync.js';
import { loadTrail } from '../../lib/plan-store.js';
import { BUILTIN_LESSONS } from './index.js';

let workspace = { lessons: [], errors: [], loadedAt: 0 };
let loading = null;
let trail = { position: new Map(), stage: new Map(), lessons: [] };

// As que vêm com a Sinapse abrem a área; depois, a ordem da trilha do objetivo; as de fora dela, pela ordem na área.
const rank = (lesson) => trail.position.get(lesson.id) ?? (lesson.origin === 'builtin' ? -1 : Infinity);
const byOrder = (a, b) => {
  const [x, y] = [rank(a), rank(b)];
  return x !== y ? x - y : (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'pt-BR');
};

function readTrail(file) {
  const lessons = file?.lessons || [];
  const stage = new Map((file?.stages || []).flatMap((x, index) => x.lessons.map((id) => [id, `Etapa ${index + 1} · ${x.title}`])));
  return { position: new Map(lessons.map((id, index) => [id, index])), stage, lessons };
}

/** Lê (de novo) as aulas do workspace guardadas na última sincronização. */
export function loadCatalog({ force = false } = {}) {
  if (loading && !force) return loading;
  loading = Promise.all([loadLessonFiles().catch(() => null), loadTrail().catch(() => null)])
    .then(([cache, trailFile]) => {
      trail = readTrail(trailFile);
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

/** As aulas para ver em sequência com esta: as da trilha do objetivo ou, fora dela, as da área. */
export const sequenceOf = (lesson) => (trail.position.has(lesson.id) ? trail.lessons.map(findLesson).filter(Boolean) : lessonsOfArea(lesson.area));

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

/** As aulas, já em ordem, em trechos: as etapas da trilha ou, fora dela, os temas. → [{ topic, lessons }] */
export function topicsOf(lessons) {
  const out = [];
  for (const lesson of lessons) {
    const topic = trail.stage.get(lesson.id) || (lesson.origin === 'builtin' && trail.stage.size ? 'Para começar' : lesson.topic) || 'Outras aulas';
    if (out.at(-1)?.topic !== topic) out.push({ topic, lessons: [] });
    out.at(-1).lessons.push(lesson);
  }
  return out;
}
