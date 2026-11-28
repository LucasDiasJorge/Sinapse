import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '../extension/lib/classifier.js';
import { DEFAULT_CATEGORIES } from '../extension/lib/taxonomy.js';
import { buildOrganizePrompt, cleanDescription, describeFromSaved, parseOrganizeAnswer, planItems, planLinks, shortText } from '../extension/lib/organize.js';

const cls = (input) => classify(input, DEFAULT_CATEGORIES, {});
const item = (over) => ({ id: 'i', title: 'Estudo', url: 'https://example.com/a', type: 'article', status: 'todo', category: 'outros', categorySource: 'auto', subcategories: [], description: '', notes: '', summary: '', updatedAt: 1, ...over });

test('organizar: a descrição perde a propaganda do patrocinador, os links de cursos e o texto genérico do site', () => {
  const sponsor =
    '🪑 Cadeira é Elements, e o desconto pra vocês tá liberado. Acesse e garanta a sua: https://loja.elements.com.br/?utm_source=youtube\n\n💼 Curso de System Design: https://pay.hub.la/x?coupon=SDYOUTUBE\n\n📚 Recomendações de livros: https://www.augustogalego.com/books\n\ncontato: algoritmos.galego@gmail.com';
  assert.deepEqual(cleanDescription(sponsor), { text: '', junk: true });
  const mixed = '🟢 Vem pra AUVP, a melhor escola de investimentos do Brasil: 🎁 Quando se matricular, fala\n\nNeste vídeo explico como a pilha e o heap guardam as variáveis de um programa em C.\n\nhttps://instagram.com/x';
  assert.deepEqual(cleanDescription(mixed), { text: 'Neste vídeo explico como a pilha e o heap guardam as variáveis de um programa em C.', junk: true });
  assert.deepEqual(cleanDescription("Claude is Anthropic's AI, built for problem solvers. Tackle complex challenges."), { text: '', junk: true });
  assert.deepEqual(cleanDescription('Your All-in-One Learning Portal', { shared: true }), { text: '', junk: true });
  assert.deepEqual(cleanDescription('L2 redis', { title: 'L2 redis' }), { text: '', junk: true });
  const good = 'Learn how to use the Saga design pattern to help ensure data consistency on distributed transactions.';
  assert.deepEqual(cleanDescription(good), { text: good, junk: false });
  assert.equal(shortText('a '.repeat(200), 50).length <= 51, true);
});

test('organizar: sem descrição boa, ela vem das notas ou do artigo, nunca de título de seção, código, capa de PDF ou conversa', () => {
  assert.equal(describeFromSaved(item({ notes: '## Cap. 1: Aplicações Confiáveis, Escaláveis e Manuteníveis\nApps modernos são data-intensive: o gargalo é volume, complexidade e velocidade.' })), 'Apps modernos são data-intensive: o gargalo é volume, complexidade e velocidade.');
  assert.equal(describeFromSaved(item({}), { article: { text: '+ 2 +using Dapper; 4 +using System;\nLast Updated : 23 Jul, 2025\nGiven a team of N players, how many minimum games are required to find the second best player?' } }), 'Given a team of N players, how many minimum games are required to find the second best player?');
  assert.equal(describeFromSaved(item({ url: 'https://claude.ai/chat/1' }), { article: { text: 'Como abrir uma API do meu computador para a internet com segurança e sem custo?' } }), '');
  assert.equal(describeFromSaved(item({}), { pdfText: { pages: ['Boston Farnham Sebastopol Tokyo Beijing Boston Farnham Sebastopol Tokyo'] } }), '');
});

test('organizar: o plano troca a descrição ruim, completa as subcategorias e só tira da área "Outros"; a área escolhida fica', () => {
  const items = [
    item({ id: 'a', title: 'Como Fazer um Bom Design de APIs', type: 'video', category: 'arquitetura', subcategories: ['APIs (REST, GraphQL, gRPC)'], description: '💸 Aproveite o Pix com taxa zero: https://x.com/?cupom=A' }),
    item({ id: 'b', title: 'Ponteiros e malloc na linguagem C', category: 'outros', description: 'Ponteiros e malloc na linguagem C' }),
    item({ id: 'c', title: 'Testes automatizados', category: 'engenharia', subcategories: ['Roadmap Dev Sênior'], description: 'Ter uma suíte de testes unitários e de integração que prova o comportamento e roda rápido.' }),
    item({ id: 'd', title: 'Kafka', category: 'dados', categorySource: 'user', subcategories: ['Mensageria & Eventos'], description: 'Um texto bom sobre o Kafka e as garantias de entrega das mensagens.' }),
  ];
  const plan = new Map(planItems(items, { classify: cls }).map((p) => [p.id, p]));
  assert.equal(plan.get('a').after.description, '');
  assert.equal(plan.get('a').after.category, 'arquitetura', 'a área não muda sem ser "Outros"');
  assert.ok(plan.get('a').needsAi, 'sem descrição: fica para a IA');
  assert.equal(plan.get('b').after.category, 'linguagens', 'saiu de "Outros"');
  assert.ok(plan.get('c').after.subcategories.includes('Testes') && plan.get('c').after.subcategories.includes('Roadmap Dev Sênior'), JSON.stringify(plan.get('c').after.subcategories));
  assert.equal(plan.has('d'), false, 'nada a mudar');
});

test('organizar: os projetos ganham os estudos do mesmo assunto, sem passar de 5 e sem ligar só pela linguagem', () => {
  const items = [
    item({ id: 'ddd', title: 'Domain-Driven Design', category: 'arquitetura', subcategories: ['DDD', 'C# / .NET'] }),
    item({ id: 'csharp', title: 'C# a fundo', category: 'linguagens', subcategories: ['C# / .NET'] }),
    item({ id: 'old', title: 'Descartado', status: 'discarded', subcategories: ['DDD'] }),
  ];
  const projects = [
    { id: 'p1', name: 'DDD-CSharp', description: 'Domain-Driven Design com C#', goal: '', itemIds: [], repo: { analysis: { languages: [{ name: 'C#' }], stack: [] } } },
    { id: 'p2', name: 'Hello-CSharp', description: 'Olá mundo em C#', goal: '', itemIds: [], repo: { analysis: { languages: [{ name: 'C#' }], stack: [] } } },
    { id: 'p3', name: 'Cheio', description: 'Domain-Driven Design', goal: '', itemIds: ['a', 'b', 'c', 'd', 'e'], repo: null },
  ];
  const links = planLinks(projects, items, { classify: cls, categories: DEFAULT_CATEGORIES });
  assert.deepEqual(links, [{ projectId: 'p1', name: 'DDD-CSharp', add: ['ddd'] }]);
  // Um estudo já ligado a projetos demais não ganha mais um.
  const busy = Array.from({ length: 3 }, (_, i) => ({ id: `x${i}`, name: `x${i}`, description: '', goal: '', itemIds: ['ddd'], repo: null }));
  assert.deepEqual(planLinks([...busy, projects[0]], items, { classify: cls, categories: DEFAULT_CATEGORIES, perItem: 3 }), []);
});

test('organizar com IA: o pedido leva as áreas e os estudos; a resposta só vale para refs e áreas conhecidas', () => {
  const prompt = buildOrganizePrompt({ entries: [{ ref: '1', title: 'L2 redis', host: 'google.com', type: 'article', category: 'dados', subcategories: ['Redis'], description: '', excerpt: '', notes: 'Níveis de cache, L1 e L2' }], categories: DEFAULT_CATEGORIES });
  assert.match(prompt, /\[1\] L2 redis\n {3}site: google\.com · tipo: article · área: dados · subcategorias: Redis\n {3}minhas notas: Níveis de cache, L1 e L2/);
  assert.match(prompt, /- dados \(Bancos de Dados\)|- dados \(/);
  const answer = '```json\n{"itens": [{"r": "1", "categoria": "dados", "subcategorias": ["Redis", "Cache & CDN"], "descricao": "Cache em dois níveis: L1 na memória da aplicação e L2 no Redis, e como manter os dois coerentes. https://x.com"}, {"r": "9", "categoria": "dados"}, {"r": "1b", "categoria": "inventada"}]}\n```';
  const parsed = parseOrganizeAnswer(answer, { refs: new Map([['1', 'id-1']]), categoryIds: DEFAULT_CATEGORIES.map((c) => c.id) });
  assert.deepEqual([...parsed], [['id-1', { category: 'dados', subcategories: ['Redis', 'Cache & CDN'], description: 'Cache em dois níveis: L1 na memória da aplicação e L2 no Redis, e como manter os dois coerentes.' }]]);
});
