import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import {
  SUBTOPIC_ROOT,
  assembleRoadmap,
  blockersOf,
  buildGraph,
  buildSubtopicGraph,
  buildTopicItem,
  connectionsOf,
  doneSubtopics,
  layoutKey,
  layoutOf,
  lessonsOf,
  nextSteps,
  parseStudy,
  phasesOf,
  progressOf,
  readingMinutes,
  roadmapScorePatches,
  statusesOf,
  studyMaterials,
  studyOrder,
  studyStatus,
  topicById,
  unwrapText,
  validateRoadmap,
  withPendingStudies,
  withStudyMaterials,
  wrapText,
} from '../extension/lib/roadmap.js';
import { dueCards } from '../extension/lib/flashcards.js';
import { roadmapToMarkdown } from '../extension/lib/roadmap-markdown.js';
import { dataDir, loadCatalog, loadRoadmap } from '../scripts/roadmap-files.mjs';
import path from 'node:path';

// O roadmap de verdade, lido da pasta de dados do workspace.
const ROADMAP = loadRoadmap();
const CATALOG = loadCatalog();

const catalog = { books: [{ id: 'livro', file: 'livro.pdf', title: 'Livro: Um Guia', author: 'Autora', lang: 'pt', pages: 60, chapters: [{ n: '1', title: 'Começo', page: 12 }, { n: '2', title: 'Meio', page: 40 }] }] };
const link = (lang, n) => ({ title: `Título ${n}`, source: 'Fonte', url: `https://example.com/${n}`, lang });
const subs = (count = 8) => Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}`, title: `Sub ${index + 1}`, level: (index % 3) + 1, study: 'O que estudar.', proof: 'Como provar.', books: index ? [] : ['livro:2'] }));
const cards = (count) => Array.from({ length: count }, (_, index) => `P: Pergunta ${index + 1}?\nR: Resposta ${index + 1}.\n`).join('\n');
const studyText = ({ words = 2000, count = 10, cite = '[Livro, cap. 1, p. 12](#/livro/livro/12) e [Livro, cap. 2, p. 40](#/livro/livro/40)' } = {}) =>
  `# Título do artigo\n\n${'palavra '.repeat(words)}\n\nFontes: ${cite}.\n\n<!-- resumo -->\n\n${'resumo '.repeat(120)}\n\n<!-- flashcards -->\n\n${cards(count)}`;
const topic = (id, extra = {}) => ({
  id,
  title: `Tópico ${id}`,
  short: `Curto ${id}`,
  track: 'base',
  category: 'outros',
  importance: 2,
  score: 6,
  scoreReason: `Motivo de ${id}`,
  summary: `Resumo de ${id}`,
  evidence: 'Evidência',
  requires: [],
  related: [],
  articles: [link('en', 1), link('en', 2)],
  courses: [link('en', 3), link('pt', 4)],
  sources: [link('en', 5)],
  books: [{ book: 'livro', chapters: ['1'], note: 'Por que ler.' }, { title: 'Outro Livro', author: 'Autor', url: 'https://example.com/livro', lang: 'en', note: 'Referência.' }],
  subtopics: subs(),
  study: parseStudy(studyText()),
  briefing: Array.from({ length: 50 }, (_, index) => `Linha ${index + 1}`).join('\n'),
  ...extra,
});
// a → b → c, com a também direto em c; d é independente e relacionado a c.
const sample = (...changes) => ({
  id: 'teste',
  title: 'Roadmap de teste',
  subtitle: 'Subtítulo',
  about: 'Sobre',
  tracks: [
    { id: 'base', title: 'Base', icon: '🧱', color: '#111111', description: 'Trilha base' },
    { id: 'extra', title: 'Extra', icon: '✨', color: '#222222', description: 'Trilha extra' },
  ],
  topics: [topic('a', { importance: 3, score: 9 }), topic('b', { requires: ['a'] }), topic('c', { importance: 1, score: 3, requires: ['a', 'b'] }), topic('d', { track: 'extra', related: ['c'] })].map(
    (item) => ({ ...item, ...Object.assign({}, ...changes.filter((change) => change.id === item.id)) }),
  ),
});
const statuses = (map) => new Map(Object.entries({ a: 'none', b: 'none', c: 'none', d: 'none', ...map }));

test('o Roadmap Dev Sênior cumpre o contrato: ligações, artigos, cursos em inglês e português, fontes, livros do catálogo, subtópicos e briefing de 50 linhas', () => {
  assert.deepEqual(validateRoadmap(ROADMAP, CATALOG), []);
  assert.deepEqual(validateRoadmap(sample(), catalog), []);
});

test('a validação aponta ligação quebrada, ciclo, briefing curto, cursos, links e subtópicos fora do contrato', () => {
  const broken = subs();
  broken[1] = { ...broken[1], id: 's1', level: 4, books: ['livro:9'] };
  const problems = validateRoadmap(
    sample(
      { id: 'a', requires: ['c'], briefing: 'curto', score: 6 },
      { id: 'b', related: ['nao-existe'], subtopics: broken, books: [{ book: 'sumiu', chapters: ['1'] }] },
      { id: 'c', subtopics: subs(3), scoreReason: ' ' },
      { id: 'd', courses: [link('pt', 3), link('pt', 1)], study: parseStudy(studyText({ words: 30, count: 2, cite: '[x](#/livro/sumiu/1) e [y](#/livro/livro/999)' })) },
      { id: 'c', study: null },
    ),
    catalog,
  );
  assert.deepEqual(problems.map((problem) => problem.replace(/com \d+ palavras/, 'com N palavras')), [
    // A nota tem de caber na faixa do nível (essencial: 8 a 10) e vir com o motivo.
    'a: nota 6 fora da faixa de Essencial (8 a 10)',
    'a: briefing com 1 linhas (mínimo 50)',
    'b: ligação com tópico inexistente "nao-existe"',
    'b: livro "sumiu" não está no catálogo',
    'b: subtópico repetido "s1"',
    'b: subtópico "s1" com nível inválido "4"',
    'b: subtópico "s1": o livro "livro" não tem o capítulo 9',
    'c: nota sem motivo (scoreReason)',
    'c: precisa de pelo menos 8 subtópicos (tem 3)',
    'c: sem o estudo escrito (topics/<id>.estudo.md)',
    'd: precisa de pelo menos 2 cursos, com um em inglês e um em português',
    'd: link repetido: https://example.com/1',
    'd: artigo com N palavras (mínimo 1000)',
    'd: 2 flashcards (mínimo 10)',
    'd: estudo cita o livro "sumiu", que não está no catálogo',
    'd: estudo cita a página 999 de "livro", que tem 60',
    'Ciclo de pré-requisitos: a → c → a',
  ]);
});

test('o roadmap é montado dos arquivos da pasta e diz qual arquivo falta ou está quebrado', () => {
  const files = {
    'roadmap.json': JSON.stringify({ id: 'r', title: 'R', tracks: [], topics: [{ id: 'x', title: 'X', requires: [] }] }),
    'about.md': 'Sobre\r\n',
    'topics/x.json': JSON.stringify({ summary: 'Resumo', subtopics: subs(2) }),
    'topics/x.md': `${'palavra '.repeat(30)}\r\nsegunda linha\r\n`,
  };
  const roadmap = assembleRoadmap(files);
  assert.deepEqual([roadmap.id, roadmap.about, roadmap.topics[0].summary, roadmap.topics[0].subtopics.length, roadmap.topics[0].articles], ['r', 'Sobre', 'Resumo', 2, []]);
  // O briefing é requebrado em linhas de até 100 caracteres, sem os \r do Windows.
  assert.ok(roadmap.topics[0].briefing.split('\n').every((line) => line.length <= 100 && !line.includes('\r')));
  assert.throws(() => assembleRoadmap({ ...files, 'topics/x.md': undefined }), /Roadmap sem o arquivo topics\/x\.md/);
  assert.throws(() => assembleRoadmap({ ...files, 'topics/x.json': '{' }), /topics\/x\.json: JSON inválido/);
});

test('etapas seguem os pré-requisitos, e as conexões valem nos dois sentidos', () => {
  const roadmap = sample();
  assert.deepEqual([...phasesOf(roadmap)], [['a', 1], ['b', 2], ['c', 3], ['d', 1]]);
  assert.deepEqual(connectionsOf(roadmap).get('a'), { unlocks: ['b', 'c'], related: [] });
  assert.deepEqual(connectionsOf(roadmap).get('c'), { unlocks: [], related: ['d'] });
  for (const item of ROADMAP.topics) for (const id of item.requires) assert.ok(phasesOf(ROADMAP).get(id) < phasesOf(ROADMAP).get(item.id), `${id} antes de ${item.id}`);
});

test('ordem de estudo: etapa por etapa, o mais importante primeiro, e nunca antes de um pré-requisito', () => {
  // d (etapa 1, importância 2) vem depois de a (etapa 1, importância 3) e antes de b (etapa 2).
  assert.deepEqual(studyOrder(sample()).map((item) => item.id), ['a', 'd', 'b', 'c']);
  // No mesmo nível e na mesma etapa, a nota desempata.
  assert.deepEqual(studyOrder(sample({ id: 'd', importance: 3, score: 10 })).map((item) => item.id), ['d', 'a', 'b', 'c']);
  const order = studyOrder(ROADMAP).map((item) => item.id);
  assert.equal(order.length, ROADMAP.topics.length);
  for (const item of ROADMAP.topics) for (const id of item.requires) assert.ok(order.indexOf(id) < order.indexOf(item.id), `${id} antes de ${item.id}`);
});

test('próximos passos: o que está liberado ou já em andamento, em andamento primeiro e depois por importância', () => {
  const roadmap = sample();
  const ids = (map) => nextSteps(roadmap, statuses(map)).map((item) => item.id);
  assert.deepEqual(ids({}), ['a', 'd']);
  // b e d têm a mesma importância: vem primeiro o da etapa mais cedo.
  assert.deepEqual(ids({ a: 'done' }), ['d', 'b']);
  assert.deepEqual(ids({ a: 'done', b: 'doing' }), ['b', 'd']);
  // Quem já começou a estudar continua na lista, mesmo com pré-requisito pendente.
  assert.deepEqual(ids({ c: 'doing' }), ['c', 'a', 'd']);
  // Descartar um pré-requisito não trava o que depende dele.
  assert.deepEqual(ids({ a: 'done', b: 'discarded', d: 'done' }), ['c']);
  assert.deepEqual(blockersOf(topicById(roadmap, 'c'), statuses({ a: 'done' })), ['b']);
});

test('o progresso pesa a importância e lê o status dos itens da biblioteca', () => {
  const roadmap = sample();
  const library = { 'rm-teste-a': { status: 'done' }, 'rm-teste-b': { status: 'doing' } };
  const fromLibrary = statusesOf(roadmap, (id) => library[id] ?? null);
  assert.deepEqual([...fromLibrary], [['a', 'done'], ['b', 'doing'], ['c', 'none'], ['d', 'none']]);
  // a vale 3 de um total de 3 + 2 + 1 + 2.
  assert.deepEqual(progressOf(roadmap, fromLibrary), { total: 4, done: 1, doing: 1, percent: 38 });
});

test('subtópicos: o progresso são as aulas do tópico da biblioteca, sem perder as aulas criadas pelo usuário', () => {
  const item = topic('a');
  const lessons = [{ id: 's2', title: 'título antigo', done: true }, { id: 'minha', title: 'Aula minha', done: true }, { id: 's3', title: 'Sub 3', done: false }];
  const done = doneSubtopics(item, { lessons });
  assert.deepEqual([...done], ['s2']);
  done.add('s5');
  const next = lessonsOf(item, done, lessons);
  assert.deepEqual(next.filter((lesson) => lesson.done).map((lesson) => lesson.id), ['s2', 's5', 'minha']);
  assert.deepEqual([next.length, next[1].title, next.at(-1)], [9, 'Sub 2', { id: 'minha', title: 'Aula minha', done: true }]);
  assert.deepEqual([...doneSubtopics(item, null)], []);
});

test('estudo escrito por IA: artigo, resumo e flashcards viram materiais do tópico, com ids iguais em todas as máquinas', () => {
  const study = parseStudy('# Um título\r\n\r\nPrimeiro parágrafo.\r\n\r\n## Seção\r\n\r\nTexto.\r\n\r\n<!-- resumo -->\r\n\r\n- ponto\r\n\r\n<!-- flashcards -->\r\n\r\nP: O que é   isolamento?\r\nR: Resposta em\r\nduas linhas.\r\n\r\nP: Outra?\r\nR: Sim.\r\n');
  assert.deepEqual([study.title, study.article, study.summary], ['Um título', 'Primeiro parágrafo.\n\n## Seção\n\nTexto.', '- ponto']);
  assert.deepEqual(study.cards.map((card) => [card.q, card.a]), [['O que é   isolamento?', 'Resposta em\nduas linhas.'], ['Outra?', 'Sim.']]);
  // O id do cartão vem da pergunta, sem depender de maiúsculas, acentos ou da ordem.
  assert.equal(parseStudy('# t\n<!-- resumo -->\n<!-- flashcards -->\nP: o que e isolamento?\nR: x\n').cards[0].id, study.cards[0].id);
  assert.throws(() => parseStudy('# só o artigo'), /faltam os marcadores/);

  const roadmap = sample();
  const item = topicById(roadmap, 'a');
  const materials = studyMaterials(roadmap, item);
  assert.deepEqual(materials.map((material) => [material.id, material.kind, material.origin, material.tired]), [
    ['rm-teste-a-artigo', 'summary', 'ai', false],
    ['rm-teste-a-resumo', 'summary', 'ai', true],
    ['rm-teste-a-cartoes', 'flashcards', 'ai', true],
  ]);
  assert.deepEqual([materials[0].title, materials[2].cards.length, readingMinutes(item.study)], ['Artigo: Título do artigo', 10, 10]);
  assert.equal(buildTopicItem(roadmap, item, catalog).materials.length, 3);
  // Na biblioteca os cartões ganham caixa e data de revisão: isso não conta como diferença.
  const inLibrary = materials.map((material) => (material.cards ? { ...material, cards: material.cards.map((card) => ({ ...card, box: 2, due: 99 })) } : material));
  assert.equal(studyStatus(roadmap, item, { materials: inLibrary }), 'ok');
  assert.equal(studyStatus(roadmap, item, { materials: [] }), 'none');
  assert.equal(studyStatus(roadmap, item, { materials: [{ ...inLibrary[0], text: 'versão antiga' }, inLibrary[1], inLibrary[2]] }), 'stale');
  assert.equal(studyStatus(roadmap, item, { materials: inLibrary.slice(0, 2) }), 'stale');
  assert.deepEqual(studyMaterials(roadmap, { ...item, study: null }), []);
});

test('dias cansados: o estudo fora da biblioteca entra como item provisório, na ordem de estudo, sem passar na frente das revisões', () => {
  const roadmap = sample();
  const inLibrary = buildTopicItem(roadmap, topicById(roadmap, 'a'), catalog);
  const reviewed = { ...inLibrary, status: 'doing', materials: inLibrary.materials.map((material) => (material.cards ? { ...material, cards: material.cards.map((card, index) => (index ? card : { ...card, box: 2, due: 5, reviewedAt: 4 })) } : material)) };
  const library = [reviewed, { id: 'rm-teste-b', status: 'discarded', materials: [] }, { id: 'rm-teste-c', title: 'Meu c', status: 'done', materials: [{ id: 'minha', kind: 'summary', tired: true, text: 'fica' }] }, { id: 'outro', status: 'todo', materials: [] }];
  const items = withPendingStudies(roadmap, library);
  // a já tem o estudo e b foi descartado; d não está na biblioteca e c está, sem o estudo. Ordem de estudo: a, d, b, c.
  assert.deepEqual(items.map((item) => [item.id, !!item.pending]), [['rm-teste-a', false], ['rm-teste-b', false], ['outro', false], ['rm-teste-d', true], ['rm-teste-c', true]]);
  const [d, c] = items.slice(-2);
  assert.deepEqual([d.status, d.title, d.topicId, d.href, d.materials.map((material) => material.id)], ['todo', 'Tópico d', 'd', '#/roadmap/d/revisao', ['rm-teste-d-resumo', 'rm-teste-d-cartoes']]);
  assert.deepEqual([c.status, c.title, c.materials.map((material) => material.id)], ['done', 'Meu c', ['minha', 'rm-teste-c-resumo', 'rm-teste-c-cartoes']]);
  assert.deepEqual(d.materials[1].cards[0], { ...studyMaterials(roadmap, topicById(roadmap, 'd'))[2].cards[0], box: 0, due: 0, reviewedAt: 0 });
  // O cartão já revisado vem primeiro; depois, os novos da biblioteca e os do roadmap, na mesma ordem dos itens.
  const due = dueCards(items, { tiredOnly: true, now: 10 });
  assert.equal(due[0].card.reviewedAt, 4);
  assert.deepEqual([...new Set(due.slice(1).map((entry) => entry.itemId))], ['rm-teste-a', 'rm-teste-d', 'rm-teste-c']);
});

test('pôr o estudo no tópico troca o artigo, o resumo e os flashcards, mantém o resto e o progresso dos cartões de mesma pergunta', () => {
  const roadmap = sample();
  const topicA = topicById(roadmap, 'a');
  const [article, summary, deck] = studyMaterials(roadmap, topicA);
  const first = deck.cards[0];
  const old = [{ id: 'minha', kind: 'summary', text: 'fica' }, { ...summary, text: 'versão antiga', createdAt: 1 }, { ...deck, cards: [{ ...first, id: 'antigo', q: ` ${first.q.toUpperCase()} `, box: 3, due: 9, reviewedAt: 8 }] }];
  const next = withStudyMaterials(roadmap, topicA, old, 50);
  assert.deepEqual(next.map((material) => material.id), ['minha', summary.id, deck.id, article.id]);
  assert.deepEqual([next[0].text, next[1].text, next[1].createdAt, next[1].updatedAt, next[3].createdAt], ['fica', summary.text, 1, 50, 50]);
  assert.deepEqual([next[2].cards.length, next[2].cards[0], next[2].cards[1]], [deck.cards.length, { ...first, id: 'antigo', box: 3, due: 9, reviewedAt: 8 }, deck.cards[1]]);
});

test('grafo em camadas: pré-requisito sempre à esquerda, seta para o dependente e filtros sem ligação solta', () => {
  const roadmap = sample();
  // a e d na etapa 1 (ordem das trilhas), b na 2 e c na 3, com as colunas centradas na origem.
  assert.deepEqual([...layoutOf(roadmap)], [['a', [-200, -32]], ['d', [-200, 32]], ['b', [0, 0]], ['c', [200, 0]]]);
  const layout = layoutOf(ROADMAP);
  for (const item of ROADMAP.topics) for (const id of item.requires) assert.ok(layout.get(id)[0] < layout.get(item.id)[0], `${id} à esquerda de ${item.id}`);
  assert.equal(new Set([...layout.values()].map(String)).size, ROADMAP.topics.length, 'dois nós na mesma posição');

  const full = buildGraph(roadmap, statuses({ a: 'done', b: 'discarded' }));
  assert.deepEqual(full.nodes.map((node) => [node.id, node.label, node.x, node.y]), [['a', 'Curto a', -200, -32], ['b', 'Curto b', 0, 0], ['c', 'Curto c', 200, 0], ['d', 'Curto d', -200, 32]]);
  const [a, b, c, d] = full.nodes;
  assert.deepEqual([a.status, a.important, a.r > b.r, b.r > c.r, c.status, b.faded], ['done', true, true, true, 'todo', true]);
  assert.deepEqual([a.color, d.color], ['#111111', '#222222']);
  assert.deepEqual(full.links.filter((item) => item.directed).map((item) => `${item.source}>${item.target}`), ['a>b', 'a>c', 'b>c']);
  assert.deepEqual(full.links.filter((item) => !item.directed).map((item) => `${item.source}-${item.target}`), ['d-c']);
  // Sem força de mola: o desenho é o do layout em camadas.
  assert.ok(full.links.every((item) => item.strength === 0));

  const filtered = buildGraph(roadmap, statuses({}), { track: 'extra' });
  assert.deepEqual([filtered.nodes.map((node) => node.id), filtered.links], [['d'], []]);
  assert.deepEqual(buildGraph(roadmap, statuses({}), { level: 3 }).nodes.map((node) => node.id), ['a']);
});

test('as posições salvas do grafo valem para um desenho só: conhecimento novo muda a chave, conteúdo novo não', () => {
  const key = layoutKey(sample());
  assert.match(key, /^estudoteca\.roadmap\.teste\.[a-z0-9]+\.positions$/);
  assert.equal(layoutKey(sample({ id: 'a', summary: 'Outro resumo' })), key);
  const grown = sample();
  grown.topics.push(topic('e', { requires: ['c'] }));
  assert.notEqual(layoutKey(grown), key);
});

test('grafo de subtópicos: o conhecimento à esquerda e uma coluna por nível, do intermediário ao especialista', () => {
  const roadmap = sample();
  const { nodes, links } = buildSubtopicGraph(roadmap, topicById(roadmap, 'a'), new Set(['s1', 's4']));
  const node = (id) => nodes.find((item) => item.id === id);
  // 8 subtópicos nos níveis 1, 2, 3, 1, 2, 3, 1, 2.
  assert.deepEqual(nodes.filter((item) => item.kind === 'category').map((item) => item.label), ['Intermediário · 2/3', 'Avançado · 0/3', 'Especialista · 0/2']);
  assert.ok(node(SUBTOPIC_ROOT).x < node('nivel:1').x && node('nivel:1').x < node('nivel:2').x && node('nivel:2').x < node('nivel:3').x);
  for (const [sub, level] of [['s1', 1], ['s4', 1], ['s2', 2], ['s3', 3]]) assert.equal(node(`sub:${sub}`).x, node(`nivel:${level}`).x, sub);
  assert.deepEqual(['s1', 's2', 's4'].map((sub) => node(`sub:${sub}`).status), ['done', 'todo', 'done']);
  assert.equal(new Set(nodes.map((item) => `${item.x},${item.y}`)).size, nodes.length, 'dois nós na mesma posição');
  assert.deepEqual(links.filter((item) => item.directed).map((item) => `${item.source}>${item.target}`), [`${SUBTOPIC_ROOT}>nivel:1`, 'nivel:1>nivel:2', 'nivel:2>nivel:3']);
  assert.equal(links.filter((item) => !item.directed).length, 8);
});

test('o tópico da biblioteca tem id fixo, os subtópicos como aulas e as conexões, referências e livros nas notas', () => {
  const roadmap = sample();
  const item = buildTopicItem(roadmap, topicById(roadmap, 'c'), catalog);
  assert.equal(item.id, 'rm-teste-c');
  assert.equal(item.type, 'topic');
  assert.deepEqual(item.subcategories, ['Roadmap de teste']);
  assert.equal('links' in item, false);
  assert.deepEqual([item.lessons.length, item.lessons[0]], [8, { id: 's1', title: 'Sub 1', done: false }]);
  const notes = item.notes.split('\n');
  assert.deepEqual(notes.slice(0, 9), [
    '[🧭 Abrir no roadmap](#/roadmap/c) · Diferencial · Base',
    '',
    'Resumo de c',
    '',
    '## Conexões no roadmap',
    '',
    '- Estude antes: [[rm-teste-a|Tópico a]], [[rm-teste-b|Tópico b]]',
    // d declara a relação do lado dele: aparece aqui também.
    '- Relacionados: [[rm-teste-d|Tópico d]]',
    '',
  ]);
  assert.equal(notes.filter((line) => line.startsWith('- [Título')).length, 5);
  assert.deepEqual(notes.slice(notes.indexOf('## Livros') + 2, notes.indexOf('## Livros') + 4), ['- Livro: Um Guia, Autora: cap. 1 (no workspace)', '- [Outro Livro](https://example.com/livro) (Autor)']);
  const first = buildTopicItem(roadmap, topicById(roadmap, 'a'), catalog);
  assert.equal(first.important, true);
  assert.match(first.notes, /^- Abre caminho para: \[\[rm-teste-b\|Tópico b\]\], \[\[rm-teste-c\|Tópico c\]\]$/m);
  // A nota de importância do roadmap vira a nota 🎯 do tópico, marcada como vinda do roadmap.
  const { at, ...priority } = item.aiPriority;
  assert.deepEqual(priority, { score: 3, reason: 'Motivo de c', goal: 'Roadmap de teste', source: 'roadmap' });
  assert.ok(at > 0);
});

test('a nota do roadmap chega aos tópicos já na biblioteca sem nota ou com nota antiga dele, e a nota da IA fica', () => {
  const roadmap = sample();
  const ai = { score: 2, reason: 'Pela IA', goal: 'Meu objetivo', at: 5 };
  const library = {
    'rm-teste-a': { id: 'rm-teste-a', aiPriority: null },
    'rm-teste-b': { id: 'rm-teste-b', aiPriority: { score: 7, reason: 'Motivo de b', goal: 'Roadmap de teste', at: 1, source: 'roadmap' } },
    'rm-teste-c': { id: 'rm-teste-c', aiPriority: ai },
    'rm-teste-d': { id: 'rm-teste-d', aiPriority: { score: 6, reason: 'Motivo de d', goal: 'Roadmap de teste', at: 1, source: 'roadmap' } },
  };
  const patches = roadmapScorePatches(roadmap, (id) => library[id] ?? null, 99);
  // a sem nota e b com a nota antiga do roadmap (7) recebem a atual; c (da IA) e d (já em dia) ficam.
  assert.deepEqual(patches, {
    'rm-teste-a': { aiPriority: { score: 9, reason: 'Motivo de a', goal: 'Roadmap de teste', at: 99, source: 'roadmap' } },
    'rm-teste-b': { aiPriority: { score: 6, reason: 'Motivo de b', goal: 'Roadmap de teste', at: 99, source: 'roadmap' } },
  });
  assert.deepEqual(roadmapScorePatches(roadmap, () => null), {});
});

test('o texto é requebrado na largura pedida e volta a ser uma linha por parágrafo ou item', () => {
  const source = ['**Título.** uma frase', 'que continua aqui.', '', '- item um que', '  continua', '- item dois', '', '| a | b |', '|---|---|', '| 1 | 2 |'].join('\n');
  const unwrapped = unwrapText(source);
  assert.equal(unwrapped, ['**Título.** uma frase que continua aqui.', '', '- item um que continua', '- item dois', '', '| a | b |', '|---|---|', '| 1 | 2 |'].join('\n'));
  const wrapped = wrapText(source, 20);
  assert.deepEqual(wrapped.split('\n').slice(0, 6), ['**Título.** uma', 'frase que continua', 'aqui.', '', '- item um que', '  continua']);
  assert.ok(wrapped.split('\n').every((line) => line.length <= 20 || line.startsWith('|')));
  assert.equal(unwrapText(wrapped), unwrapped);
});

test('o Markdown tem, para cada conhecimento, importância, artigos, cursos, fontes, livros com página, subtópicos e briefing, e o arquivo do repositório de dados está em dia', () => {
  const small = roadmapToMarkdown(sample(), catalog);
  assert.match(small, /^- \*\*Livro: Um Guia\*\*, Autora, no workspace em `books\/livro\.pdf`: cap\. 1, Começo \(p\. 12\)\. Por que ler\.$/m);
  assert.match(small, /^- \[Outro Livro\]\(https:\/\/example\.com\/livro\), Autor \(inglês\)\. Referência\.$/m);
  assert.match(small, /^- \[ \] \*\*Sub 1\.\*\* O que estudar\. \*Prova de domínio:\* Como provar\. \*Leitura:\* Livro: Um Guia, cap\. 2 \(p\. 40 do PDF\)\.$/m);

  const markdown = roadmapToMarkdown(ROADMAP, CATALOG);
  const sections = markdown.split(/^<a id="/m).slice(1);
  assert.equal(sections.length, ROADMAP.topics.length);
  const reference = String.raw`\[.+\]\(https:\/\/\S+\), .+ \((inglês|português)\)$`;
  for (const section of sections) {
    const id = section.slice(0, section.indexOf('"'));
    const block = (title, next) => section.slice(section.indexOf(`**${title}**`), section.indexOf(`**${next}**`));
    assert.match(section, /^- \*\*Importância:\*\* ★+ (Essencial|Importante|Diferencial) · nota (\d|10)\/10$/m, id);
    assert.match(section, /^- \*\*Por que essa nota:\*\* .{10,100}$/m, id);
    assert.match(section, /^- \*\*Estudo escrito por IA:\*\* \[.+\]\(dev-senior\/topics\/[\w-]+\.estudo\.md\): artigo de \d+ min, resumo de 5 minutos e \d+ flashcards$/m, id);
    assert.ok(block('Artigos', 'Cursos').match(new RegExp(String.raw`^\d+\. ${reference}`, 'gm'))?.length >= 2, `${id}: artigos`);
    const courses = block('Cursos', 'Fontes primárias').match(new RegExp(`^- ${reference}`, 'gm')) ?? [];
    assert.ok(courses.some((line) => line.endsWith('(inglês)')) && courses.some((line) => line.endsWith('(português)')), `${id}: cursos`);
    assert.ok(block('Fontes primárias', 'Livros').match(new RegExp(`^- ${reference}`, 'gm'))?.length >= 1, `${id}: fontes`);
    assert.ok(block('Livros', 'Subtópicos').match(/^- (\*\*|\[)/gm)?.length >= 1, `${id}: livros`);
    assert.ok(block('Subtópicos', 'Briefing').match(/^- \[ \] \*\*.+\.\*\* .+ \*Prova de domínio:\* .+/gm)?.length >= 8, `${id}: subtópicos`);
    const briefing = section.slice(section.indexOf('**Briefing**') + '**Briefing**'.length).split(/^## /m)[0];
    assert.ok(briefing.split('\n').filter((line) => line.trim()).length >= 50, `${id}: briefing com menos de 50 linhas`);
  }
  const file = path.join(dataDir, 'roadmaps', 'roadmap-dev-senior.md');
  // Com core.autocrlf, o Git pode entregar o arquivo com CRLF: a comparação ignora o fim de linha.
  // Só a primeira linha diferente: o Markdown inteiro tem 700 KB.
  const current = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const line = markdown.split('\n').findIndex((text, index) => text !== current[index]);
  const clip = (text) => String(text).slice(0, 200);
  assert.ok(line < 0 && current.length === markdown.split('\n').length, `rode "npm run roadmap:md" para atualizar o arquivo. Linha ${line + 1}: ${clip(current[line])} ≠ ${clip(markdown.split('\n')[line])}`);
});
