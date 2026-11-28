import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCodeReviewPrompt, parseReviewAnswer, pickReviewAnswer, reviewMarkdown } from '../extension/lib/code-review.js';
import { analyzeRepo } from '../extension/lib/repo-analysis.js';
import { DIRECT_ANSWER } from '../extension/lib/prompt.js';

const orders = [
  'export function processOrder(order) {',
  '  let total = 0;',
  ...Array.from({ length: 80 }, (_, i) => `  if (order.items[${i}]) total += order.items[${i}].price * ${i + 1};`),
  '  return total;',
  '}',
].join('\n');
const db = ['export function findUser(db, id) {', '  return db.query("SELECT * FROM users WHERE id = " + id);', '}'].join('\n');
const spec = ["import { processOrder } from '../src/orders.js';", "test('soma', () => {", '  expect(processOrder({ items: [] })).toBe(0);', '});'].join('\n');

const data = {
  repo: { fullName: 'lucas/api', name: 'api', description: 'Uma API de pedidos', private: false, archived: false, fork: false, topics: [], defaultBranch: 'main', license: '', stars: 0, forks: 0, openIssues: 0, sizeKb: 10 },
  languages: { JavaScript: 5000 },
  files: [
    { path: 'src/orders.js', size: orders.length },
    { path: 'src/db.js', size: db.length },
    { path: 'test/orders.test.js', size: spec.length },
    { path: 'README.md', size: 30 },
  ],
  truncated: false,
  readme: '# api\nTexto do README que não vai para a revisão do código.',
  commits: [],
  manifests: [],
  sources: [
    { path: 'src/orders.js', text: orders },
    { path: 'src/db.js', text: db },
    { path: 'test/orders.test.js', text: spec },
  ],
};

test('o pedido da revisão leva as medidas, os achados, a estrutura e os trechos de código numerados, e não o README', () => {
  const analysis = analyzeRepo(data, Date.UTC(2026, 0, 1));
  const prompt = buildCodeReviewPrompt({ data, analysis, maxChars: 30000 });
  assert.match(prompt, /Repositório: lucas\/api \(público\), branch main/);
  assert.match(prompt, new RegExp(`Análise automática do código \\(${analysis.score}/100\\):`));
  assert.match(prompt, /- \[alta\] src\/db\.js:2: SQL montado concatenando valores/);
  assert.match(prompt, /Estrutura \(arquivos de código\):\nsrc\/db\.js\nsrc\/orders\.js\ntest\/orders\.test\.js/);
  assert.match(prompt, /### src\/orders\.js \(linhas 1 a \d+: processOrder, a mais longa\)\n```js\n {1,2}1 \| export function processOrder\(order\) \{/);
  assert.match(prompt, /### test\/orders\.test\.js \(um dos testes\)\n```js\n1 \| import \{ processOrder \}/);
  assert.ok(prompt.includes(DIRECT_ANSWER));
  assert.doesNotMatch(prompt, /Texto do README/);
  // Pouco espaço: os trechos encolhem, as medidas ficam.
  const short = buildCodeReviewPrompt({ data, analysis, maxChars: 5000 });
  assert.ok(short.length < 5200, `tamanho ${short.length}`);
  assert.match(short, /Análise automática do código/);
  assert.match(short, /### src\/orders\.js/);
});

const ANSWER = `Segue a revisão:
\`\`\`json
{"nota": 71.5, "resumo": "Código direto, com uma função longa.", "dimensoes": [{"id": "organização", "nota": 80, "comentario": "camadas simples"}, {"id": "seguranca", "nota": "40"}, {"id": "outra", "nota": 50}, {"id": "testes"}], "achados": [{"arquivo": "src/db.js", "linha": "2", "gravidade": "ALTA", "problema": "SQL concatenado", "sugestao": "Use parâmetros"}, {"arquivo": "x.js", "problema": ""}]}
\`\`\`
## Visão geral do código
Texto da revisão.`;

test('a resposta da revisão vira a nota, as dimensões (com os nomes da análise) e os achados; o Markdown fica sem o JSON', () => {
  const review = parseReviewAnswer(ANSWER);
  assert.equal(review.score, 72);
  assert.equal(review.summary, 'Código direto, com uma função longa.');
  assert.deepEqual(
    review.dimensions.map((d) => [d.id, d.score, d.comment, d.label]),
    [['design', 80, 'camadas simples', 'Organização e arquitetura'], ['security', 40, '', 'Segurança no código']],
  );
  assert.deepEqual(review.findings, [{ file: 'src/db.js', line: 2, severity: 'alta', text: 'SQL concatenado', fix: 'Use parâmetros' }]);
  assert.equal(reviewMarkdown(ANSWER), 'Segue a revisão:\n\n## Visão geral do código\nTexto da revisão.');
  assert.equal(parseReviewAnswer('{"overall": 70}'), null);
  assert.equal(parseReviewAnswer('sem json'), null);
  // Na leitura da página, a revisão só conta depois que o bloco JSON chegou.
  assert.equal(pickReviewAnswer({ answer: '## Visão geral do código\nAinda escrevendo…' }), '');
  assert.equal(pickReviewAnswer({ answer: ANSWER }), ANSWER);
});

test('a revisão para mostrar não leva o JSON, com ou sem as cercas (a página da IA pode trazer o bloco sem elas, com o rótulo "json")', () => {
  const json = JSON.stringify({ nota: 52, resumo: 'Script de 13 linhas.', dimensoes: [{ id: 'organizacao', nota: 45, comentario: 'Sem guarda `if __name__ == "__main__"`, então importar já dispara.' }], achados: [{ arquivo: 'src/a.py', linha: 4, gravidade: 'media', problema: 'Caminho fixo', sugestao: 'Usar argumento' }] }, null, 2);
  const explanation = '## Visão geral\nTexto da revisão, com um {objeto} que não é JSON.';
  const outputs = [
    `Segue:\n\n\`\`\`json\n${json}\n\`\`\`\n\n${explanation}`,
    `Segue:\n\njson\n${json}\n\n${explanation}`,
    `json\n${json}\n${explanation}`,
    `\`\`\`\n${json}\n\`\`\`\n${explanation}`,
  ];
  for (const text of outputs) {
    assert.ok(parseReviewAnswer(text), 'a nota ainda é lida');
    const shown = reviewMarkdown(text);
    assert.ok(!shown.includes('"nota"') && !shown.includes('organizacao') && !/^json$/m.test(shown) && !shown.includes('```'), shown);
    assert.ok(shown.endsWith(explanation), shown);
  }
  // Um JSON que não é a revisão (ou um texto sem JSON) fica como está.
  assert.equal(reviewMarkdown('Veja {"a": 1} no texto.'), 'Veja {"a": 1} no texto.');
  assert.equal(reviewMarkdown(''), '');
});
