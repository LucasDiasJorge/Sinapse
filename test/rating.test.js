import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_RATING_TEMPLATE,
  LEGACY_RATING_TEMPLATE,
  PREVIOUS_RATING_TEMPLATE,
  MAX_RATINGS,
  attributeDeltas,
  buildRatingPrompt,
  latestRating,
  matchProjectScores,
  mergeRatings,
  normalizeRating,
  parseRatingAnswer,
  pickRatingAnswer,
  previousRating,
  upgradeRatingTemplate,
} from '../extension/lib/rating.js';

const ANSWER = {
  overall: 71.6,
  posicao: 'Dev Backend',
  nivel: 'júnior',
  dimensoes: [
    { sigla: 'ARQ', nome: 'Arquitetura', nota: 70 },
    { sigla: 'cod', nome: 'Código', nota: '76' },
    { sigla: 'DAD', nome: 'Dados', nota: 66 },
    { sigla: 'TST', nome: 'Testes', nota: 52 },
    { sigla: 'Cpx.', nome: 'Complexidade', nota: 140 },
    { sigla: 'SEG', nome: 'Segurança', nota: 50 },
    { sigla: 'ERR', nome: 'Erros', nota: 61 },
    { sigla: 'XXX', nome: 'Sem nota', nota: 'muito boa' },
    { sigla: 'EXT', nome: 'Oitava', nota: 90 },
    { sigla: 'SOB', nome: 'Sobrando', nota: 80 },
  ],
  projetos: [{ nome: 'TxChainJava', nota: 72.4, comentario: ' Camadas   claras. ' }, { nome: '', nota: 50 }, { nome: 'Sem nota' }],
  resumo: '  Base boa\n em APIs. ',
  fortes: ['APIs REST', 'Docker', '', 'a', 'b', 'c', 'd'],
  fracos: ['Testes'],
  proximos: ['Testes de integração'],
  evolucao: '',
};

test('a nota sai do bloco JSON da resposta: arredondada, limitada, com até 8 dimensões e a nota de cada projeto', () => {
  const rating = parseRatingAnswer(`Aqui está:\n\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\`\nExplicação: …`);
  assert.equal(rating.overall, 72);
  assert.deepEqual(
    rating.attributes.map((a) => [a.code, a.score]),
    [['ARQ', 70], ['COD', 76], ['DAD', 66], ['TST', 52], ['CPX', 100], ['SEG', 50], ['ERR', 61], ['EXT', 90]],
  );
  assert.deepEqual(rating.projectScores, [{ id: '', name: 'TxChainJava', score: 72, comment: 'Camadas claras.' }]);
  assert.equal(rating.summary, 'Base boa em APIs.');
  assert.deepEqual(rating.strengths, ['APIs REST', 'Docker', 'a', 'b', 'c']);
  assert.equal(parseRatingAnswer('{"overall": 130}').overall, 100);
  // As respostas no formato de antes ("atributos") continuam valendo.
  assert.deepEqual(parseRatingAnswer('{"overall": 60, "atributos": [{"sigla": "OPS", "nota": 40}]}').attributes, [{ code: 'OPS', name: '', score: 40 }]);
});

test('o exemplo dos pedidos (o de agora e o de antes), um JSON qualquer ou sem overall não viram nota; vale o último JSON de nota', () => {
  assert.equal(parseRatingAnswer(DEFAULT_RATING_TEMPLATE), null);
  assert.equal(parseRatingAnswer(LEGACY_RATING_TEMPLATE), null);
  assert.equal(parseRatingAnswer('{"nota": 70, "dimensoes": []}'), null);
  assert.equal(parseRatingAnswer('{"overall": "muito bom"}'), null);
  assert.equal(parseRatingAnswer('sem json'), null);
  assert.equal(parseRatingAnswer('{"overall": 60} e depois, corrigindo: {"overall": 64}').overall, 64);
  // A leitura da página: só a última resposta; a página inteira (com o pedido) só sem ela.
  assert.equal(JSON.parse(pickRatingAnswer({ answer: `Pronto: ${JSON.stringify(ANSWER)}`, blocks: [DEFAULT_RATING_TEMPLATE] })).overall, 72);
  assert.equal(pickRatingAnswer({ answer: 'Pensando…', blocks: [DEFAULT_RATING_TEMPLATE] }), '');
});

test('os modelos padrão de antes (a carta do FIFA e o com projeto concluído) viram o novo; um modelo editado fica como está', () => {
  assert.equal(upgradeRatingTemplate(LEGACY_RATING_TEMPLATE), DEFAULT_RATING_TEMPLATE);
  assert.equal(upgradeRatingTemplate(PREVIOUS_RATING_TEMPLATE), DEFAULT_RATING_TEMPLATE);
  assert.match(PREVIOUS_RATING_TEMPLATE, /Projetos pesam mais que estudos/);
  assert.equal(upgradeRatingTemplate(`${LEGACY_RATING_TEMPLATE.replace(/\n/g, '\r\n')}\n`), DEFAULT_RATING_TEMPLATE);
  assert.equal(upgradeRatingTemplate(''), DEFAULT_RATING_TEMPLATE);
  assert.equal(upgradeRatingTemplate('Meu modelo: {{projetos}}'), 'Meu modelo: {{projetos}}');
  assert.equal(upgradeRatingTemplate(LEGACY_RATING_TEMPLATE.replace('franqueza', 'carinho')).includes('carinho'), true);
});

test('a nota de cada projeto é ligada ao projeto avaliado pelo nome, sem diferença de acentos, pontuação e dono', () => {
  const evaluated = [
    { id: 'a', name: 'JWT-token-in-Spring' },
    { id: 'b', name: 'Arquitetura Hexagonal C#' },
    { id: 'c', name: 'API' },
  ];
  const matched = matchProjectScores(
    [
      { name: 'lucas/JWT-token-in-Spring', score: 70, comment: '' },
      { name: 'arquitetura-hexagonal-c#', score: 60, comment: '' },
      { name: 'Outro projeto', score: 50, comment: '' },
    ],
    evaluated,
  );
  assert.deepEqual(
    matched.map((m) => [m.id, m.name]),
    [['a', 'JWT-token-in-Spring'], ['b', 'Arquitetura Hexagonal C#'], ['', 'Outro projeto']],
  );
});

test('a avaliação guardada volta igual ao ser lida de novo (backup e outra máquina), com os projetos avaliados, e precisa de id', () => {
  const fields = parseRatingAnswer(JSON.stringify(ANSWER));
  const evaluated = [
    { id: 'tx', name: 'TxChainJava', code: 64.4 },
    { id: 'ui', name: 'Painel', code: null },
    { id: '', name: 'sem id' },
  ];
  const stored = normalizeRating({ ...fields, projectScores: matchProjectScores(fields.projectScores, evaluated), evaluated, id: 'rat_1', at: 1000, question: 'Como me saio?', provider: 'claude', projects: 2 });
  assert.deepEqual(stored.evaluated, [
    { id: 'tx', name: 'TxChainJava', code: 64 },
    { id: 'ui', name: 'Painel', code: null },
  ]);
  assert.deepEqual(stored.projectScores, [{ id: 'tx', name: 'TxChainJava', score: 72, comment: 'Camadas claras.' }]);
  assert.deepEqual(normalizeRating(JSON.parse(JSON.stringify(stored))), stored);
  assert.equal(normalizeRating({ ...stored, id: '' }), null);
  // As avaliações de antes (sem os projetos avaliados) continuam legíveis.
  const old = normalizeRating({ id: 'old', at: 5, overall: 62, projects: 330, atributos: [{ sigla: 'OPS', nota: 40 }] });
  assert.deepEqual([old.evaluated, old.projectScores, old.projects], [[], [], 330]);
});

test('a mesma pergunta sem diferença de pontuação e a evolução das dimensões', () => {
  const make = (id, at, overall, question, arq) => normalizeRating({ id, at, overall, question, dimensoes: [{ sigla: 'ARQ', nota: arq }, { sigla: 'TST', nota: 50 }] });
  const ratings = [make('a', 1, 60, 'Como me saio como dev backend??', 55), make('b', 2, 80, 'E como frontend?', 70), make('c', 3, 66, 'como me saio como Dev Backend', 61)];
  assert.equal(latestRating(ratings, 'Como me saio como dev backend?').id, 'c');
  assert.equal(previousRating(ratings, ratings[2]).id, 'a');
  assert.equal(previousRating(ratings, ratings[1]), null);
  assert.deepEqual([...attributeDeltas(ratings[2], ratings[0])], [['ARQ', 6], ['TST', 0]]);
});

test('históricos de duas máquinas se juntam pelo id, sem as excluídas, em ordem e com limite', () => {
  const r = (id, at, overall) => normalizeRating({ id, at, overall });
  const merged = mergeRatings([r('a', 1, 60), r('c', 3, 70)], [r('b', 2, 65), r('a', 1, 99), r('x', 4, 50)], ['x']);
  assert.deepEqual(merged.map((m) => [m.id, m.overall]), [['a', 60], ['b', 65], ['c', 70]]);
  const many = Array.from({ length: MAX_RATINGS + 5 }, (_, i) => r(`r${i}`, i + 1, 50));
  assert.equal(mergeRatings(many).length, MAX_RATINGS);
  assert.equal(mergeRatings(many)[0].id, 'r5');
});

const project = (over) => ({ id: 'p', name: 'Projeto', description: '', goal: '', status: 'idea', repoUrl: '', repo: null, itemIds: [], tasks: [], updatedAt: 0, ...over });
const item = (over) => ({ id: 'i', title: 'Estudo', category: 'back', status: 'todo', studiedAt: null, updatedAt: 0, ...over });
const ANALYSIS = {
  version: 2,
  score: 64,
  summary: 'Java (90%). Código 64/100.',
  languages: [
    { name: 'Java', pct: 90 },
    { name: 'Kotlin', pct: 10 },
  ],
  stack: ['Spring Boot', 'JPA'],
  stats: {},
  ref: 'main',
  lowConfidence: false,
  dimensions: [
    { id: 'design', label: 'Organização', score: 70, detail: 'camadas controller, service e repository' },
    { id: 'functions', label: 'Funções', score: 55, detail: '90% com até 40 linhas' },
    { id: 'tests', label: 'Testes', score: null, detail: 'projeto pequeno: testes não avaliados' },
  ],
  metrics: { sourceFiles: 48, sampledFiles: 30, estimatedLines: 3200 },
  findings: [
    { id: 'f1', dim: 'security', severity: 'alta', file: 'src/main/resources/application.properties', line: 3, text: 'Senha em application.properties:3', fix: 'Tirar a senha' },
    { id: 'f2', dim: 'functions', severity: 'media', file: 'src/Order.java', line: 12, text: 'Função process com 140 linhas', fix: 'Quebrar process' },
  ],
  hotspots: [{ file: 'src/Order.java', line: 12, end: 151, name: 'process', why: 'longa' }],
};

test('o pedido leva só os projetos escolhidos, com a análise do código, os achados, a revisão da IA, os trechos e o que mudou desde a anterior', () => {
  const items = [item({ id: 'saga', title: 'The Saga Pattern', status: 'done', studiedAt: 5 }), item({ id: 'k', title: 'Kafka na prática', status: 'doing' })];
  const projects = [
    project({ id: 'idea', name: 'Ideia solta', updatedAt: 9 }),
    project({
      id: 'tx',
      name: 'TxChainJava',
      status: 'active',
      description: 'Transações distribuídas com Saga',
      repo: { fullName: 'lucas/TxChainJava', private: false, analysis: ANALYSIS, ai: { text: '```json\n{"nota": 68}\n```\nBoa separação.', provider: 'claude', at: Date.UTC(2026, 4, 2, 12), score: 68, summary: 'Camadas claras; falta tratar erros.' } },
      tasks: [{ text: 'Outbox', done: true }, { text: 'Métricas', done: false }],
      itemIds: ['saga'],
    }),
    project({ id: 'old', name: 'Legado', status: 'done', repo: { fullName: 'lucas/legado', analysis: { version: 1, score: null, summary: '', languages: [{ name: 'C#', pct: 100 }], stack: [], stats: {} } } }),
  ];
  const excerpts = new Map([['tx', [{ file: 'src/Order.java', name: 'process', why: 'longa', code: '  12 | void process() {' }]]]);
  const previous = normalizeRating({
    id: 'prev',
    at: Date.UTC(2026, 10, 12, 12),
    provider: 'claude',
    question: 'q',
    overall: 68,
    posicao: 'Dev Backend',
    nivel: 'júnior',
    dimensoes: [{ sigla: 'ARQ', nome: 'Arquitetura', nota: 65 }],
    projectScores: [{ id: 'tx', name: 'TxChainJava', score: 60 }],
    evaluated: [
      { id: 'tx', name: 'TxChainJava' },
      { id: 'gone', name: 'Projeto antigo' },
    ],
    fracos: ['Testes'],
    proximos: ['Tratar erros'],
  });
  const prompt = buildRatingPrompt({ question: 'Como me saio como dev backend??', projects, excerpts, items, categoryName: () => 'Backend', previous, goal: 'Ser pleno', focusSeconds: 7200 });
  assert.match(prompt, /Pergunta: Como me saio como dev backend\?\?/);
  assert.match(prompt, /Projetos avaliados \(3\):/);
  // O projeto com o código analisado vem primeiro; a ideia sem repositório, por último. Sem "concluído" ou "em
  // andamento": vale o código como está, e repositório de estudo conta como projeto.
  assert.match(prompt, /2\. Legado · /);
  assert.match(prompt, /3\. Ideia solta\r?\n/);
  assert.match(prompt, /1\. TxChainJava · github\.com\/lucas\/TxChainJava/);
  assert.match(prompt, /codebase de estudo, exercício, laboratório ou prova de conceito conta tanto quanto um projeto "real"/);
  assert.doesNotMatch(prompt.slice(prompt.indexOf('Projetos avaliados')), /\((em andamento|concluído|ideia)\)|Tarefas:/);
  assert.match(prompt, /Código \(análise automática: 64\/100; 30 de 48 arquivo\(s\) lidos, ~3\.200 linhas\): Java 90%, Kotlin 10%; stack: Spring Boot, JPA/);
  assert.match(prompt, / {3}- Organização 70: camadas controller, service e repository/);
  assert.doesNotMatch(prompt, / {3}- Testes/);
  assert.match(prompt, /Achados: \[alta\] Senha em application\.properties:3; \[média\] Função process com 140 linhas \(src\/Order\.java:12\)/);
  assert.match(prompt, /Revisão da IA do código \(Claude, 02\/05\/2026\): 68\/100\. Camadas claras; falta tratar erros\./);
  assert.match(prompt, /Trecho de src\/Order\.java \(process, longa\):\n```java\n {2}12 \| void process\(\) \{\n```/);
  assert.match(prompt, /Legado · github\.com\/lucas\/legado\n {3}Código: ainda sem a análise do código \(linguagens: C#\)\./);
  assert.match(prompt, /Ideia solta\n {3}Código: sem repositório no GitHub; só a descrição\./);
  assert.match(prompt, /Estudos ligados: The Saga Pattern/);
  assert.match(prompt, /1 concluído\(s\) e 1 em andamento; 2 h de foco registradas\./);
  assert.match(prompt, /Minha avaliação anterior, de 12\/11\/2026 \(pelo Claude\): nota geral 68, Dev Backend \(júnior\)\./);
  assert.match(prompt, /Dimensões: ARQ 65 \(Arquitetura\)\./);
  assert.match(prompt, /Os projetos avaliados mudaram desde ela: entraram Ideia solta, Legado; saíram Projeto antigo\./);
  assert.match(prompt, /Notas por projeto: TxChainJava 60\./);
  assert.match(prompt, /Use as mesmas 1 dimensões \(as mesmas siglas, na mesma ordem\)/);
  assert.match(prompt, /Objetivo principal: Ser pleno/);
  assert.doesNotMatch(prompt, /\{\{\w+\}\}/);
  assert.doesNotMatch(prompt, /FIFA|README, licença e CI contam/);
  // Primeira avaliação, modelo próprio e pergunta vazia (vale a padrão).
  const custom = buildRatingPrompt({ template: 'Minha pergunta: {{pergunta}} | {{anterior}} | {{qtd_projetos}} | {{desconhecida}}', projects });
  assert.equal(custom, 'Minha pergunta: Como eu me saio de 0 a 100 como dev backend? | Esta é a minha primeira avaliação. | 3 | {{desconhecida}}');
});

test('com muitos projetos, o pedido cabe no limite: todos entram resumidos e os de mais evidência ganham detalhe', () => {
  const projects = Array.from({ length: 60 }, (_, i) =>
    project({
      id: `p${i}`,
      name: `Projeto ${i}`,
      status: i < 5 ? 'active' : 'idea',
      description: 'x'.repeat(300),
      goal: 'y'.repeat(200),
      repo: i < 5 ? { fullName: `l/p${i}`, analysis: ANALYSIS, ai: { text: 'r'.repeat(2000), provider: 'claude', at: 1, score: 60, summary: '' } } : null,
    }),
  );
  const prompt = buildRatingPrompt({ projects, maxChars: 9000 });
  assert.ok(prompt.length <= 9000 + 200, `tamanho ${prompt.length}`);
  assert.match(prompt, /1\. Projeto 0 ·[^\n]*\n {3}Descrição: x{10}/);
  for (const i of [4, 30, 59]) assert.match(prompt, new RegExp(`\\. Projeto ${i}\\b`));
  // Sem espaço nem para todos resumidos: os de menos evidência ficam só com o nome.
  const tight = buildRatingPrompt({ projects, maxChars: 4900 });
  assert.ok(tight.length <= 4900 + 200, `tamanho ${tight.length}`);
  assert.match(tight, /\(e mais \d+ projeto\(s\), com menos dados: /);
});
