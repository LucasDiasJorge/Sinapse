import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lessonTakeaways, practiceTaskText, projectsForLesson, studiesForTheme, themeOfFinding, themesOfFindings, themesOfLesson } from '../extension/lib/practice.js';
import { contentToText, htmlToText, makeDoc, searchDocs, snippetAt } from '../extension/lib/search.js';

const finding = (text, dim = 'design', severity = 'media') => ({ text, dim, severity, fix: '' });

test('cada achado da análise cai num tema pelo texto ou, sem padrão, pela dimensão', () => {
  assert.equal(themeOfFinding(finding('Nenhum teste encontrado', 'tests')), 'testes');
  assert.equal(themeOfFinding(finding('Senha ou chave no arquivo de configuração em application.properties:5', 'security')), 'segredos');
  assert.equal(themeOfFinding(finding('Erro engolido (catch vazio ou except: pass) em a.py:3', 'errors')), 'erros');
  assert.equal(themeOfFinding(finding('9 capturas genéricas (Exception) em User.cs', 'errors')), 'erros');
  assert.equal(themeOfFinding(finding('SQL montado com template string em task.js', 'security')), 'sql');
  assert.equal(themeOfFinding(finding('Verificação de certificado TLS desligada', 'security')), 'tls');
  assert.equal(themeOfFinding(finding('menuByRole com complexidade 16 (muitos caminhos)', 'complexity')), 'complexidade');
  assert.equal(themeOfFinding(finding('Função publicRoute com 303 linhas', 'functions')), 'funcoes');
  assert.equal(themeOfFinding(finding('Trecho de 24 linhas repetido em ItemModel.cs', 'duplication')), 'duplicacao');
  assert.equal(themeOfFinding(finding('Algo novo e estranho', 'readability')), 'legibilidade');
  assert.equal(themeOfFinding(finding('Algo novo e estranho', 'outra')), null);
});

test('os temas vêm do mais pesado ao mais leve (gravidade somada)', () => {
  const groups = themesOfFindings([finding('Nenhum teste encontrado', 'tests', 'baixa'), finding('Senha no .env', 'security', 'alta'), finding('Arquivo de segredo versionado em .env', 'security', 'alta')]);
  assert.deepEqual(
    groups.map((g) => [g.theme.id, g.findings.length]),
    [
      ['segredos', 2],
      ['testes', 1],
    ],
  );
});

test('um tema puxa aulas e estudos da biblioteca; estudo com aula sai, descartado também', () => {
  const items = [
    { id: 'a', title: 'Testes automatizados', subcategories: ['Testes'], status: 'todo' },
    { id: 'b', title: 'Redis', subcategories: ['Cache'], status: 'todo' },
    { id: 'c', title: 'TDD na prática', subcategories: [], status: 'discarded' },
    { id: 'd', title: 'Complexidade ciclomática', subcategories: ['Clean Code'], status: 'doing' },
  ];
  const lessons = [{ id: 'l1', title: 'Complexidade ciclomática: quantos testes', topic: 'Clean Code', summary: '', source: { itemId: 'd' } }];
  const testes = studiesForTheme('testes', { items, lessons });
  assert.deepEqual(
    testes.map((s) => `${s.kind}:${s.id}`),
    ['item:a', 'lesson:l1'],
  );
  assert.deepEqual(
    studiesForTheme('complexidade', { items, lessons }).map((s) => s.id),
    ['l1'],
  );
  assert.deepEqual(studiesForTheme('inexistente', { items, lessons }), []);
});

test('as lições da aula saem do resumo; sem elas, dos objetivos', () => {
  const lesson = {
    title: 'Sagas',
    goals: [{ text: 'O que é compensação', step: 2 }],
    steps: [
      { chapter: 'contexto', body: ['<ul class="takeaways"><li>não é esta</li></ul>'] },
      { chapter: 'recap', body: ['<p>Resumo.</p>', '<ul class="takeaways"><li>Cada passo tem a sua <b>compensação</b></li><li>Idempotência &amp; retry</li></ul>'] },
    ],
  };
  assert.deepEqual(lessonTakeaways(lesson), ['Cada passo tem a sua compensação', 'Idempotência & retry']);
  assert.deepEqual(lessonTakeaways({ ...lesson, steps: [{ chapter: 'recap', body: ['<p>só texto</p>'] }] }), ['O que é compensação']);
  assert.equal(practiceTaskText(lesson, 'Idempotência'), 'Aplicar: Idempotência (aula “Sagas”)');
});

test('a aula sugere primeiro o projeto do estudo de origem, depois os com achados do mesmo tema', () => {
  const lesson = { title: 'Tratamento de erros e resiliência', topic: 'Resiliência', summary: '', source: { itemId: 'itm1' }, steps: [] };
  assert.ok(themesOfLesson(lesson).includes('erros'));
  const projects = [
    { id: 'p1', name: 'Com achado', status: 'active', itemIds: [], updatedAt: 1, repo: { analysis: { findings: [finding('Erro engolido em a.js', 'errors')] } } },
    { id: 'p2', name: 'Ligado', status: 'idea', itemIds: ['itm1'], updatedAt: 2 },
    { id: 'p3', name: 'Sem relação', status: 'active', itemIds: [], updatedAt: 3, repo: { analysis: { findings: [finding('Nenhum teste', 'tests')] } } },
    { id: 'p4', name: 'Concluído', status: 'done', itemIds: ['itm1'], updatedAt: 4 },
  ];
  const out = projectsForLesson(lesson, projects);
  assert.deepEqual(
    out.map((s) => s.project.id),
    ['p2', 'p1'],
  );
  assert.match(out[1].why, /1 achado\(s\) de tratamento de erros/);
});

test('busca em tudo: texto de conteúdo, frase acima de palavras soltas, sem acento, com trecho', () => {
  assert.equal(htmlToText('<p>Olá&nbsp;<b>mundo</b></p><script>x()</script>'), 'Olá mundo');
  assert.equal(contentToText({ content: { transcript: { segments: [{ s: 0, t: 'um' }, { s: 1, t: 'dois' }] }, article: { html: '<p>três</p>' } } }), 'um dois três');
  assert.equal(contentToText({ pdfText: { pages: ['p1', 'p2'] } }), 'p1 p2');
  const docs = [
    makeDoc({ kind: 'content', id: 'a', title: 'Livro', text: `${'x '.repeat(100)}a invalidação de cache é difícil ${'y '.repeat(100)}` }),
    makeDoc({ kind: 'note', id: 'b', title: 'Nota', text: 'cache aqui e invalidacao ali' }),
    makeDoc({ kind: 'task', id: 'c', title: 'Tarefa', text: 'nada a ver' }),
  ];
  const found = searchDocs(docs, 'Invalidacao de CACHE');
  assert.deepEqual(
    found.map((r) => r.doc.id),
    ['a'],
  );
  assert.match(found[0].snippet, /^….*a invalidação de cache é difícil.*…$/);
  assert.deepEqual(
    searchDocs(docs, 'cache invalidação').map((r) => r.doc.id).sort(),
    ['a', 'b'],
  );
  assert.deepEqual(searchDocs(docs, 'x'), []);
  assert.equal(snippetAt('abc', 1, 1), 'abc');
});
