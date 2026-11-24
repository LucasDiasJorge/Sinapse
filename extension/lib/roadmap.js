// Roadmap de conhecimentos: um grafo de tópicos com nível de importância, pré-requisitos e relacionados.
// Funções puras (sem chrome.* nem DOM): servem à tela, ao gerador do Markdown e aos testes.
// O progresso não tem armazenamento próprio: cada conhecimento vira um "tópico para pesquisar" da biblioteca,
// com id fixo, e o status do roadmap é o status desse item (que já entra no backup e na mesclagem).
import { keepProgress } from './flashcards.js';
import { normalizeText, wordCount } from './util.js';

// scores: a faixa da nota de importância (0 a 10) de cada nível; dentro dela, o roadmap dá a nota de cada conhecimento.
export const LEVELS = {
  3: { label: 'Essencial', stars: '★★★', scores: [8, 10], hint: 'Base da senioridade: cobrado em entrevista e decisivo em incidente e em decisão de arquitetura.' },
  2: { label: 'Importante', stars: '★★', scores: [5, 7], hint: 'Esperado de quem é sênior: sem ele você depende de outra pessoa para fechar a entrega.' },
  1: { label: 'Diferencial', stars: '★', scores: [2, 4], hint: 'Aprofunde quando o trabalho pedir: destaca, mas não bloqueia os outros.' },
};
export const MAX_SCORE_REASON = 100;

export const MIN_BRIEFING_LINES = 50;
export const MAX_BRIEFING_LINE = 100;
export const MIN_SUBTOPICS = 8;
export const SUBTOPIC_LEVELS = { 1: 'Intermediário', 2: 'Avançado', 3: 'Especialista' };
// Estudo escrito por IA: palavras mínimas do artigo por importância (os essenciais são mais densos) e de flashcards.
export const MIN_ARTICLE_WORDS = { 3: 2000, 2: 1000, 1: 1000 };
export const MIN_CARDS = 10;
const SUMMARY_MARK = '<!-- resumo -->';
const CARDS_MARK = '<!-- flashcards -->';
const BOOK_LINK = /\(#\/livro\/([\w-]+)\/(\d+)\)/g;
// Id do nó do conhecimento no grafo de subtópicos (buildSubtopicGraph): diferente do id dele no roadmap,
// para o grafo não reaproveitar a posição antiga.
export const SUBTOPIC_ROOT = 'topico';
// O rótulo do nó no grafo precisa caber entre duas colunas.
export const MAX_SHORT_TITLE = 24;
const RADIUS = { 3: 13, 2: 10, 1: 7.5 };
const COLUMN_GAP = 200;
const ROW_GAP = 64;
const LEVEL_GAP = 260;
const SUB_ROW_GAP = 56;
const SETTLED = new Set(['done', 'discarded']);

export const topicItemId = (roadmap, topicId) => `rm-${roadmap.id}-${topicId}`;
export const topicById = (roadmap, id) => roadmap.topics.find((topic) => topic.id === id) ?? null;
export const briefingLines = (topic) => topic.briefing.split('\n').filter((line) => line.trim());
/** Mais importante primeiro: o nível (estrelas) e, dentro dele, a nota de 0 a 10. */
export const byImportance = (a, b) => b.importance - a.importance || (b.score ?? 0) - (a.score ?? 0);

/**
 * Monta o roadmap a partir dos arquivos da pasta dele no workspace (caminho relativo → texto):
 * roadmap.json (trilhas e o grafo: nós, importância e conexões), about.md e, por conhecimento,
 * topics/<id>.json (resumo, referências, livros e subtópicos) e topics/<id>.md (briefing).
 */
export function assembleRoadmap(files) {
  const read = (name) => {
    if (typeof files[name] !== 'string') throw new Error(`Roadmap sem o arquivo ${name}.`);
    return files[name].replace(/\r\n/g, '\n');
  };
  const parse = (name) => {
    try {
      return JSON.parse(read(name));
    } catch (error) {
      throw new Error(error.message.startsWith('Roadmap sem') ? error.message : `${name}: JSON inválido (${error.message}).`);
    }
  };
  const base = parse('roadmap.json');
  if (!base.id || !Array.isArray(base.tracks) || !Array.isArray(base.topics)) throw new Error('roadmap.json precisa de id, tracks e topics.');
  return {
    id: String(base.id),
    title: String(base.title || base.id),
    subtitle: String(base.subtitle || ''),
    about: read('about.md').trim(),
    tracks: base.tracks,
    // Cada briefing é requebrado em linhas de até 100 caracteres: é assim que ele sai no Markdown de estudo.
    topics: base.topics.map((node) => ({
      requires: [],
      related: [],
      articles: [],
      courses: [],
      sources: [],
      books: [],
      subtopics: [],
      ...node,
      ...parse(`topics/${node.id}.json`),
      study: studyOf(files, node.id),
      briefing: wrapText(read(`topics/${node.id}.md`).trim(), MAX_BRIEFING_LINE),
    })),
  };
}

/** FNV-1a de 32 bits em base 36: um id curto que sai igual em todas as máquinas. */
function shortHash(text) {
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}

// ---------- estudo escrito por IA: artigo, resumo de 5 minutos e flashcards ----------

/** Id do cartão a partir da pergunta: o mesmo em todas as máquinas, para a sincronização não duplicar cartões. */
const cardId = (question) => `rc${shortHash(normalizeText(question).replace(/\s+/g, ' ').trim())}`;

/**
 * Lê topics/<id>.estudo.md: "# Título", o artigo, <!-- resumo -->, o resumo, <!-- flashcards --> e os cartões em
 * blocos "P: pergunta" / "R: resposta". Citação de livro: [Livro, cap. N, p. M](#/livro/<id>/<M>).
 */
export function parseStudy(text) {
  const source = String(text).replace(/\r\n/g, '\n');
  const summaryAt = source.indexOf(SUMMARY_MARK);
  const cardsAt = source.indexOf(CARDS_MARK);
  if (summaryAt < 0 || cardsAt < summaryAt) throw new Error(`faltam os marcadores ${SUMMARY_MARK} e ${CARDS_MARK}, nessa ordem`);
  const head = source.slice(0, summaryAt).trim();
  const cards = source
    .slice(cardsAt + CARDS_MARK.length)
    .split(/^P:[ \t]*/m)
    .slice(1)
    .map((block) => {
      const [question, ...answer] = block.split(/^R:[ \t]*/m);
      return { id: cardId(question), q: question.trim(), a: answer.join('').trim() };
    })
    .filter((card) => card.q && card.a);
  return {
    title: /^# (.+)$/m.exec(head)?.[1].trim() ?? '',
    article: head.replace(/^# .+\n+/, '').trim(),
    summary: source.slice(summaryAt + SUMMARY_MARK.length, cardsAt).trim(),
    cards,
  };
}

function studyOf(files, id) {
  const name = `topics/${id}.estudo.md`;
  if (typeof files[name] !== 'string') return null;
  try {
    return parseStudy(files[name]);
  } catch (error) {
    throw new Error(`${name}: ${error.message}.`);
  }
}

export const readingMinutes = (study) => Math.max(1, Math.round(wordCount(study.article) / 200));

/**
 * Materiais do tópico da biblioteca a partir do estudo: o artigo, o resumo e os flashcards, marcados como feitos
 * por IA. Resumo e flashcards entram nos dias cansados. Os ids são fixos: reaplicar atualiza em vez de duplicar.
 */
export function studyMaterials(roadmap, topic) {
  const { study } = topic;
  if (!study) return [];
  const id = (kind) => `${topicItemId(roadmap, topic.id)}-${kind}`;
  return [
    { id: id('artigo'), kind: 'summary', title: `Artigo: ${study.title}`, origin: 'ai', tired: false, text: study.article },
    { id: id('resumo'), kind: 'summary', title: `Resumo de 5 minutos: ${topic.title}`, origin: 'ai', tired: true, text: study.summary },
    { id: id('cartoes'), kind: 'flashcards', title: `Flashcards: ${topic.title}`, origin: 'ai', tired: true, cards: study.cards.map(({ id: cardKey, q, a }) => ({ id: cardKey, q, a })) },
  ];
}

/** O tópico da biblioteca tem os materiais do estudo? 'none' (não tem), 'stale' (tem uma versão antiga) ou 'ok'. */
export function studyStatus(roadmap, topic, item) {
  const wanted = studyMaterials(roadmap, topic);
  const have = new Map((item?.materials ?? []).map((material) => [material.id, material]));
  if (!wanted.some((material) => have.has(material.id))) return 'none';
  const same = (material) => {
    const mine = have.get(material.id);
    if (!mine) return false;
    return material.kind === 'summary' ? mine.text === material.text : material.cards.length === mine.cards.length && material.cards.every((card, index) => mine.cards[index]?.q === card.q && mine.cards[index]?.a === card.a);
  };
  return wanted.every(same) ? 'ok' : 'stale';
}

/**
 * Materiais do tópico com o estudo atual: o artigo, o resumo e os flashcards entram no lugar dos de mesmo id (ou no
 * fim) e o resto fica. Como na importação de materiais, o cartão de mesma pergunta mantém o progresso.
 */
export function withStudyMaterials(roadmap, topic, materials = [], now = Date.now()) {
  const next = [...materials];
  for (const material of studyMaterials(roadmap, topic)) {
    const index = next.findIndex((other) => other.id === material.id);
    const previous = next[index];
    const merged = { ...material, createdAt: previous?.createdAt ?? now, updatedAt: now };
    if (previous?.kind === 'flashcards') merged.cards = keepProgress(previous.cards, material.cards);
    if (index < 0) next.push(merged);
    else next[index] = merged;
  }
  return next;
}

/**
 * Itens dos dias cansados com o roadmap: o conhecimento cujo tópico ainda não tem o estudo na biblioteca entra como
 * item provisório (pending), no formato dos da biblioteca e com o resumo e os flashcards, para as listas e a revisão
 * o tratarem como os outros. Os provisórios vêm depois da biblioteca, na ordem de estudo; o conhecimento descartado
 * fica de fora. Ler ou revisar leva o conhecimento para a biblioteca, onde o progresso fica guardado.
 */
export function withPendingStudies(roadmap, items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const pending = [];
  for (const topic of studyOrder(roadmap)) {
    const id = topicItemId(roadmap, topic.id);
    const item = byId.get(id);
    if (!topic.study || item?.status === 'discarded' || studyStatus(roadmap, topic, item) !== 'none') continue;
    const tired = studyMaterials(roadmap, topic)
      .filter((material) => material.tired)
      .map((material) => (material.cards ? { ...material, cards: material.cards.map((card) => ({ ...card, box: 0, due: 0, reviewedAt: 0 })) } : material));
    pending.push({ status: 'todo', title: topic.title, ...item, id, topicId: topic.id, href: `#/roadmap/${topic.id}/revisao`, pending: true, materials: [...(item?.materials ?? []), ...tired] });
  }
  const replaced = new Set(pending.map((item) => item.id));
  return [...items.filter((item) => !replaced.has(item.id)), ...pending];
}

function studyProblems(topic, catalog) {
  const { study } = topic;
  if (!study) return ['sem o estudo escrito (topics/<id>.estudo.md)'];
  const problems = [];
  if (!study.title) problems.push('estudo sem título (# Título na primeira linha)');
  const words = wordCount(study.article);
  if (words < MIN_ARTICLE_WORDS[topic.importance]) problems.push(`artigo com ${words} palavras (mínimo ${MIN_ARTICLE_WORDS[topic.importance]})`);
  if (wordCount(study.summary) < 100) problems.push(`resumo com ${wordCount(study.summary)} palavras (mínimo 100)`);
  if (study.cards.length < MIN_CARDS) problems.push(`${study.cards.length} flashcards (mínimo ${MIN_CARDS})`);
  if (new Set(study.cards.map((card) => card.id)).size !== study.cards.length) problems.push('flashcards com a mesma pergunta');
  const cited = [...`${study.article}\n${study.summary}\n${study.cards.map((card) => card.a).join('\n')}`.matchAll(BOOK_LINK)];
  if (cited.length < 2) problems.push(`artigo com ${cited.length} citações de livro com página (mínimo 2)`);
  for (const [, bookId, page] of cited) {
    const book = bookById(catalog, bookId);
    if (!book) problems.push(`estudo cita o livro "${bookId}", que não está no catálogo`);
    else if (Number(page) < 1 || Number(page) > book.pages) problems.push(`estudo cita a página ${page} de "${bookId}", que tem ${book.pages}`);
  }
  return problems;
}

// ---------- livros do workspace (catálogo em books.json) ----------

export const bookById = (catalog, id) => catalog?.books?.find((book) => book.id === id) ?? null;

/** "ddia:7" → { book, chapter } do catálogo, ou null se o livro ou o capítulo não existir. */
export function chapterOf(catalog, ref) {
  const [bookId, n] = String(ref).split(':');
  const book = bookById(catalog, bookId);
  const chapter = book?.chapters.find((item) => item.n === n);
  return chapter ? { book, chapter } : null;
}

function bookProblems(catalog, bookId, chapters) {
  const book = bookById(catalog, bookId);
  if (!book) return [`livro "${bookId}" não está no catálogo`];
  return (chapters ?? []).filter((n) => !book.chapters.some((chapter) => chapter.n === String(n))).map((n) => `o livro "${bookId}" não tem o capítulo ${n}`);
}

// ---------- subtópicos: o progresso são as "aulas" do tópico da biblioteca ----------

/** Ids dos subtópicos concluídos, lidos das aulas marcadas no tópico da biblioteca. */
export function doneSubtopics(topic, item) {
  const ids = new Set(topic.subtopics.map((sub) => sub.id));
  return new Set((item?.lessons ?? []).filter((lesson) => lesson.done && ids.has(lesson.id)).map((lesson) => lesson.id));
}

/** Aulas do tópico da biblioteca: os subtópicos (com o que já foi concluído) e as aulas que o usuário criou. */
export function lessonsOf(topic, done = new Set(), current = []) {
  const ids = new Set(topic.subtopics.map((sub) => sub.id));
  return [...topic.subtopics.map((sub) => ({ id: sub.id, title: sub.title, done: done.has(sub.id) })), ...current.filter((lesson) => !ids.has(lesson.id))];
}

/** Etapa de cada tópico: 1 + a maior etapa entre os pré-requisitos, ou seja, a ordem em que dá para estudar. */
export function phasesOf(roadmap) {
  const byId = new Map(roadmap.topics.map((topic) => [topic.id, topic]));
  const phases = new Map();
  const visit = (id, trail) => {
    if (phases.has(id)) return phases.get(id);
    if (trail.includes(id)) throw new Error(`Ciclo de pré-requisitos: ${[...trail, id].join(' → ')}`);
    const requires = byId.get(id)?.requires ?? [];
    const phase = 1 + Math.max(0, ...requires.filter((other) => byId.has(other)).map((other) => visit(other, [...trail, id])));
    phases.set(id, phase);
    return phase;
  };
  for (const topic of roadmap.topics) visit(topic.id, []);
  return phases;
}

/** Ordem de estudo: etapa por etapa e, dentro da etapa, do mais importante para o menos (nível e nota). É a ordem da trilha. */
export function studyOrder(roadmap) {
  const phases = phasesOf(roadmap);
  return [...roadmap.topics].sort((a, b) => phases.get(a.id) - phases.get(b.id) || byImportance(a, b));
}

/** Vizinhos de cada tópico: quem ele abre caminho (inverso dos pré-requisitos) e os relacionados, nos dois sentidos. */
export function connectionsOf(roadmap) {
  const map = new Map(roadmap.topics.map((topic) => [topic.id, { unlocks: [], related: [] }]));
  for (const topic of roadmap.topics) {
    for (const id of topic.requires) map.get(id)?.unlocks.push(topic.id);
    for (const id of topic.related) {
      map.get(topic.id).related.push(id);
      map.get(id)?.related.push(topic.id);
    }
  }
  return map;
}

/** Problemas de consistência do roadmap (lista vazia = tudo certo). É o contrato do conteúdo. catalog: livros do workspace. */
export function validateRoadmap(roadmap, catalog = { books: [] }) {
  const problems = [];
  const ids = new Set();
  const tracks = new Set(roadmap.tracks.map((track) => track.id));
  for (const topic of roadmap.topics) {
    if (ids.has(topic.id)) problems.push(`${topic.id}: id repetido`);
    ids.add(topic.id);
  }
  const relatedPairs = new Set();
  for (const topic of roadmap.topics) {
    const fail = (message) => problems.push(`${topic.id}: ${message}`);
    if (!tracks.has(topic.track)) fail(`trilha desconhecida "${topic.track}"`);
    if (!LEVELS[topic.importance]) fail(`importância inválida "${topic.importance}"`);
    else {
      const [min, max] = LEVELS[topic.importance].scores;
      if (!Number.isInteger(topic.score) || topic.score < min || topic.score > max) fail(`nota ${topic.score} fora da faixa de ${LEVELS[topic.importance].label} (${min} a ${max})`);
    }
    const reason = String(topic.scoreReason ?? '').trim();
    if (!reason) fail('nota sem motivo (scoreReason)');
    else if (reason.length > MAX_SCORE_REASON) fail(`motivo da nota com mais de ${MAX_SCORE_REASON} caracteres`);
    for (const field of ['title', 'short', 'category', 'summary', 'evidence']) if (!String(topic[field] ?? '').trim()) fail(`sem ${field}`);
    if (String(topic.short ?? '').length > MAX_SHORT_TITLE) fail(`nome curto com mais de ${MAX_SHORT_TITLE} caracteres: "${topic.short}"`);
    for (const other of [...topic.requires, ...topic.related]) {
      if (other === topic.id) fail('aponta para si mesmo');
      else if (!ids.has(other)) fail(`ligação com tópico inexistente "${other}"`);
    }
    for (const other of topic.related) {
      const pair = [topic.id, other].sort().join('|');
      if (relatedPairs.has(pair)) fail(`relação com "${other}" declarada duas vezes`);
      relatedPairs.add(pair);
      if (topic.requires.includes(other)) fail(`"${other}" é pré-requisito e relacionado ao mesmo tempo`);
    }
    const { articles = [], courses = [], sources = [], books = [], subtopics = [] } = topic;
    if (articles.length < 2) fail(`precisa de pelo menos 2 artigos (tem ${articles.length})`);
    if (courses.length < 2 || !courses.some((course) => course.lang === 'en') || !courses.some((course) => course.lang === 'pt')) {
      fail('precisa de pelo menos 2 cursos, com um em inglês e um em português');
    }
    if (!sources.length) fail('precisa de pelo menos 1 fonte primária');
    if (!books.length) fail('precisa de pelo menos 1 livro');
    const urls = new Set();
    // Livro fora do catálogo é um link como os outros, com o autor no lugar da fonte.
    for (const link of [...articles, ...courses, ...sources, ...books.filter((book) => !book.book)]) {
      if (!/^https:\/\/\S+$/.test(link.url ?? '')) fail(`link inválido "${link.url}"`);
      else if (urls.has(link.url)) fail(`link repetido: ${link.url}`);
      urls.add(link.url);
      if (!String(link.title ?? '').trim() || !String(link.source ?? link.author ?? '').trim()) fail(`link sem título ou fonte: ${link.url}`);
      if (!['en', 'pt'].includes(link.lang)) fail(`idioma inválido em ${link.url}`);
    }
    for (const entry of books.filter((book) => book.book)) for (const problem of bookProblems(catalog, entry.book, entry.chapters)) fail(problem);
    if (subtopics.length < MIN_SUBTOPICS) fail(`precisa de pelo menos ${MIN_SUBTOPICS} subtópicos (tem ${subtopics.length})`);
    const subIds = new Set();
    for (const sub of subtopics) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sub.id ?? '')) fail(`subtópico com id inválido "${sub.id}"`);
      else if (subIds.has(sub.id)) fail(`subtópico repetido "${sub.id}"`);
      subIds.add(sub.id);
      if (!SUBTOPIC_LEVELS[sub.level]) fail(`subtópico "${sub.id}" com nível inválido "${sub.level}"`);
      for (const field of ['title', 'study', 'proof']) if (!String(sub[field] ?? '').trim()) fail(`subtópico "${sub.id}" sem ${field}`);
      for (const ref of sub.books ?? []) {
        const [bookId, chapter] = String(ref).split(':');
        for (const problem of bookProblems(catalog, bookId, [chapter])) fail(`subtópico "${sub.id}": ${problem}`);
      }
    }
    for (const problem of studyProblems(topic, catalog)) fail(problem);
    const lines = briefingLines(topic);
    if (lines.length < MIN_BRIEFING_LINES) fail(`briefing com ${lines.length} linhas (mínimo ${MIN_BRIEFING_LINES})`);
    const long = lines.find((line) => line.length > MAX_BRIEFING_LINE);
    if (long) fail(`linha do briefing com mais de ${MAX_BRIEFING_LINE} caracteres: "${long.slice(0, 40)}…"`);
  }
  try {
    phasesOf(roadmap);
  } catch (error) {
    problems.push(error.message);
  }
  return problems;
}

/** Status de cada tópico a partir da biblioteca; 'none' = ainda não foi levado para ela. */
export function statusesOf(roadmap, getItem) {
  return new Map(roadmap.topics.map((topic) => [topic.id, getItem(topicItemId(roadmap, topic.id))?.status ?? 'none']));
}

/** Pré-requisitos ainda não estudados. Descartável conta como resolvido: sair do plano não trava o que vem depois. */
export const blockersOf = (topic, statuses) => topic.requires.filter((id) => !SETTLED.has(statuses.get(id)));

/** percent pesa a importância: um essencial estudado vale três diferenciais. */
export function progressOf(roadmap, statuses) {
  let done = 0;
  let doing = 0;
  let weight = 0;
  let doneWeight = 0;
  for (const topic of roadmap.topics) {
    const status = statuses.get(topic.id);
    weight += topic.importance;
    if (status === 'done') {
      done++;
      doneWeight += topic.importance;
    } else if (status === 'doing') doing++;
  }
  return { total: roadmap.topics.length, done, doing, percent: weight ? Math.round((doneWeight / weight) * 100) : 0 };
}

/**
 * Próximos passos: o que já está em andamento (mesmo com pré-requisito pendente) e o que está liberado e ainda
 * não foi estudado; em andamento primeiro, depois os mais importantes.
 */
export function nextSteps(roadmap, statuses, limit = 3) {
  const phases = phasesOf(roadmap);
  const doing = (topic) => (statuses.get(topic.id) === 'doing' ? 1 : 0);
  return roadmap.topics
    .filter((topic) => !SETTLED.has(statuses.get(topic.id)) && (doing(topic) || !blockersOf(topic, statuses).length))
    .sort((a, b) => doing(b) - doing(a) || byImportance(a, b) || phases.get(a.id) - phases.get(b.id))
    .slice(0, limit);
}

/**
 * Posição de cada tópico no grafo, em camadas: uma coluna por etapa, da esquerda para a direita, centrada na origem.
 * Dentro da coluna, o tópico fica na altura média dos seus pré-requisitos (baricentro), o que reduz o cruzamento
 * de setas; no empate, vale a ordem das trilhas. É determinístico: o mesmo roadmap dá sempre o mesmo desenho.
 */
export function layoutOf(roadmap) {
  const phases = phasesOf(roadmap);
  const last = Math.max(...phases.values());
  const trackIndex = new Map(roadmap.tracks.map((track, index) => [track.id, index]));
  const positions = new Map();
  const anchor = (topic) => {
    const heights = topic.requires.filter((id) => positions.has(id)).map((id) => positions.get(id)[1]);
    return heights.length ? heights.reduce((sum, y) => sum + y, 0) / heights.length : 0;
  };
  for (let phase = 1; phase <= last; phase++) {
    const column = roadmap.topics.filter((topic) => phases.get(topic.id) === phase).map((topic) => ({ topic, anchor: anchor(topic) }));
    column.sort((a, b) => a.anchor - b.anchor || trackIndex.get(a.topic.track) - trackIndex.get(b.topic.track));
    column.forEach(({ topic }, index) => positions.set(topic.id, [(phase - 1 - (last - 1) / 2) * COLUMN_GAP, (index - (column.length - 1) / 2) * ROW_GAP]));
  }
  return positions;
}

/**
 * Chave das posições do grafo guardadas no navegador. Muda quando muda o desenho em camadas (conhecimento novo,
 * pré-requisito trocado): as posições do desenho antigo deixariam os nós novos fora do lugar.
 */
export function layoutKey(roadmap) {
  const layout = [...layoutOf(roadmap)].map(([id, [x, y]]) => `${id}:${x},${y}`).join('|');
  return `estudoteca.roadmap.${roadmap.id}.${shortHash(layout)}.positions`;
}

/**
 * Nós e ligações para o ForceGraph, já posicionados por layoutOf: cor pela trilha, raio pela importância (anel nos
 * essenciais), seta do pré-requisito para quem depende dele e linha discreta entre relacionados.
 * As ligações não têm força de mola (strength 0): quem define o desenho é o layout em camadas, não a simulação.
 */
export function buildGraph(roadmap, statuses, { track = '', level = 0 } = {}) {
  const layout = layoutOf(roadmap);
  const tracks = new Map(roadmap.tracks.map((item) => [item.id, item]));
  const topics = roadmap.topics.filter((topic) => (!track || topic.track === track) && (!level || topic.importance === level));
  const visible = new Set(topics.map((topic) => topic.id));
  const nodes = [];
  const links = [];
  for (const topic of topics) {
    const status = statuses.get(topic.id) ?? 'none';
    const [x, y] = layout.get(topic.id);
    nodes.push({
      id: topic.id,
      kind: 'item',
      label: topic.short,
      color: tracks.get(topic.track).color,
      r: RADIUS[topic.importance],
      status: status === 'none' ? 'todo' : status,
      important: topic.importance === 3,
      faded: status === 'discarded',
      x,
      y,
      search: normalizeText(`${topic.title} ${topic.short} ${topic.summary} ${tracks.get(topic.track).title}`),
    });
    for (const id of topic.requires) if (visible.has(id)) links.push({ source: id, target: topic.id, kind: 'project', strength: 0, directed: true });
    for (const id of topic.related) if (visible.has(id)) links.push({ source: topic.id, target: id, kind: 'taxonomy', strength: 0 });
  }
  return { nodes, links };
}

/**
 * Grafo de um conhecimento aberto: ele à esquerda e os subtópicos em três colunas, do intermediário ao
 * especialista. done: ids dos subtópicos concluídos. Mesmo formato de buildGraph.
 */
export function buildSubtopicGraph(roadmap, topic, done = new Set()) {
  const color = roadmap.tracks.find((track) => track.id === topic.track)?.color ?? '#94a3b8';
  const nodes = [{ id: SUBTOPIC_ROOT, kind: 'project', label: topic.short ?? topic.title, color, r: 13, x: -1.5 * LEVEL_GAP, y: 0, search: normalizeText(topic.title) }];
  const links = [];
  let previous = SUBTOPIC_ROOT;
  const levels = Object.keys(SUBTOPIC_LEVELS).map(Number);
  const rows = Math.max(1, ...levels.map((level) => topic.subtopics.filter((sub) => sub.level === level).length));
  const first = (-(rows - 1) / 2) * SUB_ROW_GAP;
  for (const level of levels) {
    const subs = topic.subtopics.filter((sub) => sub.level === level);
    if (!subs.length) continue;
    const x = (level - 1.5) * LEVEL_GAP;
    // As colunas começam na mesma altura, e as vizinhas ficam desencontradas meia linha: os títulos, que são
    // mais largos que a coluna, nunca caem na mesma linha.
    const top = first + (level % 2 ? 0 : SUB_ROW_GAP / 2);
    const header = `nivel:${level}`;
    nodes.push({
      id: header,
      kind: 'category',
      label: `${SUBTOPIC_LEVELS[level]} · ${subs.filter((sub) => done.has(sub.id)).length}/${subs.length}`,
      color: '#94a3b8',
      r: 6,
      x,
      y: first - SUB_ROW_GAP * 1.2,
      search: '',
    });
    links.push({ source: previous, target: header, kind: 'project', strength: 0, directed: true });
    previous = header;
    subs.forEach((sub, index) => {
      nodes.push({
        id: `sub:${sub.id}`,
        kind: 'item',
        label: sub.title,
        color,
        r: 7,
        status: done.has(sub.id) ? 'done' : 'todo',
        x,
        y: top + index * SUB_ROW_GAP,
        search: normalizeText(`${sub.title} ${sub.study}`),
      });
      links.push({ source: header, target: `sub:${sub.id}`, kind: 'taxonomy', strength: 0 });
    });
  }
  return { nodes, links };
}

/**
 * Item da biblioteca para um conhecimento: tópico com id fixo (o mesmo em todas as máquinas, então a sincronização
 * mescla), com os subtópicos como aulas. As conexões vão nas notas como [[id|título]]: a biblioteca resolve o link
 * quando o vizinho também estiver lá e desenha a ligação no grafo dela. Não entram em "links", que no tópico são
 * as fontes de estudo. catalog: livros do workspace, para citar título e capítulos.
 */
export function buildTopicItem(roadmap, topic, catalog = { books: [] }) {
  const { unlocks, related } = connectionsOf(roadmap).get(topic.id);
  const track = roadmap.tracks.find((item) => item.id === topic.track);
  const wiki = (id) => `[[${topicItemId(roadmap, id)}|${topicById(roadmap, id).title}]]`;
  const connections = [
    ['Estude antes', topic.requires],
    ['Abre caminho para', unlocks],
    ['Relacionados', related],
  ]
    .filter(([, ids]) => ids.length)
    .map(([label, ids]) => `- ${label}: ${ids.map(wiki).join(', ')}`);
  const references = [...topic.articles, ...topic.courses, ...topic.sources].map((link) => `- [${link.title}](${link.url}) (${link.source})`);
  const books = topic.books.map((entry) => {
    const book = bookById(catalog, entry.book);
    if (book) return `- ${book.title}, ${book.author}${entry.chapters?.length ? `: cap. ${entry.chapters.join(', ')}` : ''} (no workspace)`;
    return entry.url ? `- [${entry.title}](${entry.url}) (${entry.author})` : '';
  });
  return {
    id: topicItemId(roadmap, topic.id),
    title: topic.title,
    type: 'topic',
    description: topic.summary,
    category: topic.category,
    categorySource: 'user',
    subcategories: [roadmap.title],
    important: topic.importance === 3,
    aiPriority: roadmapPriority(roadmap, topic),
    lessons: lessonsOf(topic),
    materials: studyMaterials(roadmap, topic),
    notes: [
      `[🧭 Abrir no roadmap](#/roadmap/${topic.id}) · ${LEVELS[topic.importance].label} · ${track.title}`,
      '',
      topic.summary,
      '',
      ...(connections.length ? ['## Conexões no roadmap', '', ...connections, ''] : []),
      '## Referências do roadmap',
      '',
      ...references,
      '',
      ...(books.some(Boolean) ? ['## Livros', '', ...books.filter(Boolean), ''] : []),
      '## Minhas anotações',
      '',
    ].join('\n'),
  };
}

const BLOCK_START = /^\s*(?:[-*] |\d+[.)] |\||#|>)/;

/**
 * A nota do conhecimento como prioridade do tópico na biblioteca (o 🎯 dos cartões). Vale para qualquer objetivo
 * até o "Priorizar com IA" dar a dele; null se o roadmap não der nota ao conhecimento.
 */
export function roadmapPriority(roadmap, topic, at = Date.now()) {
  if (!Number.isInteger(topic.score)) return null;
  return { score: topic.score, reason: topic.scoreReason ?? '', goal: roadmap.title, at, source: 'roadmap' };
}

/**
 * Tópicos já na biblioteca que ainda não têm a nota atual do roadmap: os sem nota e os com uma nota antiga dele.
 * A nota dada pela IA fica como está. Devolve patches por id do item.
 */
export function roadmapScorePatches(roadmap, getItem, at = Date.now()) {
  const patches = {};
  for (const topic of roadmap.topics) {
    const item = getItem(topicItemId(roadmap, topic.id));
    const next = item && roadmapPriority(roadmap, topic, at);
    const ai = item?.aiPriority;
    if (!next || (ai && (ai.source !== 'roadmap' || (ai.score === next.score && ai.reason === next.reason)))) continue;
    patches[item.id] = { aiPriority: next };
  }
  return patches;
}

/**
 * Os textos são escritos com quebras de linha manuais. Para a tela, as linhas de um mesmo parágrafo ou item de
 * lista voltam a ser uma só, e o navegador quebra na largura do painel. Tabelas e títulos ficam como estão.
 */
export function unwrapText(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const previous = out[out.length - 1];
    if (line.trim() && previous?.trim() && !BLOCK_START.test(line) && !/^\s*[|#]/.test(previous)) out[out.length - 1] = `${previous} ${line.trim()}`;
    else out.push(line.trimEnd());
  }
  return out.join('\n');
}

/** Requebra parágrafos e itens de lista em linhas de até `width` caracteres; a continuação do item fica recuada. */
export function wrapText(text, width) {
  return unwrapText(text)
    .split('\n')
    .flatMap((line) => {
      if (line.length <= width || /^\s*[|#]/.test(line)) return [line];
      const indent = BLOCK_START.test(line) ? '  ' : '';
      const lines = [];
      let current = '';
      for (const word of line.split(' ')) {
        if (current && current.length + 1 + word.length > width) {
          lines.push(current);
          current = indent + word;
        } else current = current ? `${current} ${word}` : word;
      }
      lines.push(current);
      return lines;
    })
    .join('\n');
}
