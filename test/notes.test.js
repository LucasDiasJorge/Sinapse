import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CATEGORIES } from '../extension/lib/taxonomy.js';
import { MAX_REPLIES, appendSpeech, categorizeNote, groupNotes, normalizeNote, searchNotes } from '../extension/lib/notes.js';
import { DIRECT_ANSWER, buildNoteReplyPrompt, pickNoteReply, pickTldrAnswer, withDirectAnswer } from '../extension/lib/prompt.js';

const meta = { categories: DEFAULT_CATEGORIES, hints: {} };
const note = (id, text, extra = {}) => normalizeNote({ id, text, createdAt: 1, ...extra });

test('os trechos ditados viram texto corrido, com maiúscula só no começo de frase', () => {
  let text = '';
  for (const chunk of [' estudar o plano de execução ', 'no postgres', '', 'depois revisar.', ' mvcc  ']) text = appendSpeech(text, chunk);
  assert.equal(text, 'Estudar o plano de execução no postgres depois revisar. Mvcc');
  assert.equal(appendSpeech('Lista:\n', 'primeiro item'), 'Lista:\nPrimeiro item');
  assert.equal(appendSpeech('Texto digitado ', 'e ditado'), 'Texto digitado e ditado');
});

test('a anotação ganha a área da biblioteca pelo texto; a escolhida pela pessoa não muda', () => {
  const auto = categorizeNote(note('a', 'Revisar o plano de execução no PostgreSQL\ne o nível de isolamento das transações'), meta);
  assert.equal(auto.category, 'dados');
  assert.ok(auto.subcategories.includes('PostgreSQL'), auto.subcategories.join(', '));
  assert.equal(categorizeNote(note('b', 'Comprar pão'), meta).category, 'outros');
  const chosen = note('c', 'Revisar índices no PostgreSQL', { category: 'carreira', categorySource: 'user' });
  assert.equal(categorizeNote(chosen, meta), chosen);
});

test('normalização: limites, origem e idioma inválidos voltam ao padrão', () => {
  const n = normalizeNote({ text: 'x'.repeat(30000), source: 'outra', lang: '<script>', subcategories: ['A', 'a', 'B'] });
  assert.equal(n.text.length, 20000);
  assert.equal(n.source, 'voice');
  assert.equal(n.lang, 'pt-BR');
  assert.deepEqual(n.subcategories, ['A', 'B']);
  assert.match(n.id, /^nte/);
  assert.equal(normalizeNote({ source: 'typed', lang: 'en-US' }).source, 'typed');
});

test('busca sem acento e grupos na ordem das áreas, a mais recente primeiro', () => {
  const notes = [
    note('1', 'Índices B-tree', { category: 'dados', createdAt: 1 }),
    note('2', 'Kafka e filas', { category: 'arquitetura', createdAt: 2 }),
    note('3', 'MVCC no Postgres', { category: 'dados', createdAt: 3 }),
    note('4', 'Área removida', { category: 'nao-existe', createdAt: 4 }),
  ];
  assert.deepEqual(searchNotes(notes, 'indices').map((n) => n.id), ['1']);
  assert.deepEqual(searchNotes(notes, 'banco', (id) => DEFAULT_CATEGORIES.find((c) => c.id === id)?.name ?? '').map((n) => n.id), ['1', '3']);
  const groups = groupNotes(notes, DEFAULT_CATEGORIES);
  assert.deepEqual(groups.map((g) => [g.category.id, g.notes.map((n) => n.id)]), [['arquitetura', ['2']], ['dados', ['3', '1']], ['outros', ['4']]]);
});

test('respostas da IA: na ordem, sem as vazias, só de quem a Sinapse conhece, as mais recentes e achadas na busca', () => {
  const n = note('a', 'Estudar índices', {
    updatedAt: 9,
    replies: [
      { id: 'r1', provider: 'claude', question: ' Por quê? ', text: ' Use um índice composto no PostgreSQL. ', createdAt: 5 },
      { id: 'r2', provider: 'outra', text: 'Resposta colada' },
      { id: 'r3', provider: 'chatgpt', text: '   ' },
    ],
  });
  assert.deepEqual(n.replies, [
    { id: 'r1', provider: 'claude', question: 'Por quê?', text: 'Use um índice composto no PostgreSQL.', createdAt: 5 },
    { id: 'r2', provider: '', question: '', text: 'Resposta colada', createdAt: 9 },
  ]);
  // A normalização se repete sem mudar nada, também numa resposta sem id.
  assert.deepEqual(normalizeNote(n), n);
  const raw = { id: 'b', text: 'x', replies: [{ text: 'sem id', createdAt: 7 }] };
  assert.equal(normalizeNote(raw).replies[0].id, normalizeNote(raw).replies[0].id);
  const many = note('c', 'x', { replies: Array.from({ length: MAX_REPLIES + 2 }, (_, i) => ({ id: `r${i}`, text: `resposta ${i}`, createdAt: i + 1 })) });
  assert.deepEqual([many.replies.length, many.replies[0].id], [MAX_REPLIES, 'r2']);
  assert.deepEqual(searchNotes([n, note('d', 'Kafka')], 'postgresql').map((found) => found.id), ['a']);
});

test('perguntar à IA: o prompt leva a anotação, a área, a pergunta e só as últimas respostas, e pede a resposta na conversa', () => {
  const replies = Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, provider: i % 2 ? 'chatgpt' : 'claude', text: `Resposta número ${i}`, question: i === 4 ? 'E no MySQL?' : '', createdAt: i + 1 }));
  const n = note('a', 'Estudar índices compostos no postgres', { subcategories: ['PostgreSQL'], replies });
  const prompt = buildNoteReplyPrompt({ note: n, categoryName: 'Banco de Dados', question: ' Quando a ordem das colunas importa? ' });
  assert.match(prompt, /O que eu quero saber: Quando a ordem das colunas importa\?\n/);
  assert.match(prompt, /Anotação \(ditada; área: Banco de Dados › PostgreSQL\):\n"""\nEstudar índices compostos no postgres\n"""/);
  assert.match(prompt, /A anotação foi ditada: se uma palavra parecer erro de transcrição/);
  // A Sinapse lê a resposta da tela, em Markdown: nada de bloco único nem de artefato à parte.
  assert.ok(prompt.includes(`- ${DIRECT_ANSWER}`));
  assert.doesNotMatch(prompt, /bloco de código markdown/);
  assert.ok(!prompt.includes('Resposta número 1'));
  assert.ok(prompt.indexOf('Resposta número 2') < prompt.indexOf('Resposta número 4'));
  assert.match(prompt, /### Resposta 3 \(Claude; pergunta: E no MySQL\?\)/);

  const plain = buildNoteReplyPrompt({ note: note('b', 'Revisar SOLID', { source: 'typed' }) });
  assert.match(plain, /Se ela for uma pergunta, responda\./);
  assert.doesNotMatch(plain, /foi ditada|Respostas anteriores|Continue a partir/);
});

test('a resposta da anotação lida na aba da IA: o bloco pedido, ou o texto todo quando os blocos são só exemplos', () => {
  const md = '## Índice composto\n\n- A ordem das colunas importa.\n\n~~~sql\nCREATE INDEX i ON t (a, b);\n~~~';
  // No ChatGPT, o texto da mensagem também tem a legenda do bloco e o "Copiar código".
  assert.equal(pickNoteReply({ answer: `markdown\nCopiar código\n${md}`, answerBlocks: [md] }), md);
  const prose = 'A ordem importa: o índice é ordenado pela primeira coluna e, dentro dela, pela segunda. Exemplo:\nCREATE INDEX i ON t (a, b);\nUma consulta só pela segunda coluna não usa o índice.';
  assert.equal(pickNoteReply({ answer: prose, answerBlocks: ['CREATE INDEX i ON t (a, b);'] }), prose);
  // Enquanto a IA escreve, o "Pensando…" não conta; parada, uma resposta curta vale.
  assert.equal(pickNoteReply({ answer: 'Pensando…', busy: true }), '');
  assert.equal(pickNoteReply({ answer: 'Sim: O(log n).', busy: false }), 'Sim: O(log n).');
  // Sem a mensagem da IA marcada na página (o site mudou), vale o bloco de código da página.
  assert.equal(pickNoteReply({ blocks: [md] }), md);
  assert.equal(pickNoteReply({}), '');
});

test('a resposta lida no navegador ao lado: o Markdown convertido da tela, ou o conteúdo do bloco que envolve tudo', () => {
  const md = '## Índice composto\n\n- A ordem das colunas importa.\n\n| Consulta | Usa o índice |\n| --- | --- |\n| a = 1 | sim |\n\n```sql\nCREATE INDEX i ON t (a, b);\n```';
  // O texto da tela perde títulos e tabela; o Markdown convertido é o que vale, mesmo com um bloco de exemplo.
  const read = { answer: 'Índice composto\nA ordem das colunas importa.\nConsulta\tUsa o índice\nCREATE INDEX i ON t (a, b);', answerBlocks: ['CREATE INDEX i ON t (a, b);'], markdown: md };
  assert.equal(pickNoteReply(read), md);
  // A IA pôs a resposta inteira num bloco markdown: vale o conteúdo do bloco, sem a cerca.
  assert.equal(pickNoteReply({ ...read, markdown: `\`\`\`markdown\n${md}\n\`\`\``, wrapped: md }), md);
  // Enquanto a IA escreve, o começo curto não conta.
  assert.equal(pickNoteReply({ markdown: '## Índ', busy: true }), '');
});

test('TL;DR no navegador ao lado: resposta curta demais ainda não é o TL;DR, e o pedido diz para responder na conversa', () => {
  assert.equal(pickTldrAnswer({ markdown: 'Claro! Vou resumir.', busy: false }), '');
  const tldr = '## 1. TL;DR\n\nÍndices compostos aceleram consultas pela primeira coluna; a ordem das colunas define quais filtros usam o índice.';
  assert.equal(pickTldrAnswer({ markdown: tldr, busy: false }), tldr);
  assert.equal(pickTldrAnswer({}), '');
  const prompt = withDirectAnswer('Explique o conteúdo abaixo.\n\n');
  assert.ok(prompt.startsWith('Explique o conteúdo abaixo.\n\n'));
  assert.ok(prompt.endsWith(DIRECT_ANSWER));
});
