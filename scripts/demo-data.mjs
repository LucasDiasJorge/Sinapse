// Gera o arquivo de demonstração da Sinapse: estudos, anotações e projetos fictícios, com datas relativas a hoje.
//
//   node scripts/demo-data.mjs [saida.json]      (padrão: demo/sinapse-demo.json)
//
// Para ver o app cheio sem um repositório de dados: carregue a extensão, abra Configurações → Importar/Exportar e
// escolha o arquivo gerado (modo "substituir"). Nada aqui é real: os títulos são de materiais públicos conhecidos e o
// progresso, as anotações e os projetos são inventados.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || resolve(root, 'demo/sinapse-demo.json'));

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (days, hour = 20) => {
  const d = new Date(NOW - days * DAY);
  d.setHours(hour, (days * 7) % 60, 0, 0);
  return d.getTime();
};
const dayKey = (days) => new Date(NOW - days * DAY).toLocaleDateString('sv-SE');

let seq = 0;
const id = (prefix) => `${prefix}_demo${String(++seq).padStart(3, '0')}`;

const lessons = (...titles) => titles.map(([title, done]) => ({ id: id('lsn'), title, done }));

/** Um estudo. `d` = quantos dias atrás foi salvo; `s` = quantos dias atrás foi estudado (se foi). */
function item({ key, d, s = null, type, title, url, category, subs = [], status = 'todo', percent = 0, min = null, notes = '', summary = '',
  highlights = [], lessonList = [], important = false, score = null, reason = '', review = null, links = [], author = '', site = '' }) {
  return {
    key,
    id: id('itm'),
    url,
    title,
    description: '',
    type,
    category,
    categorySource: 'user',
    subcategories: subs,
    status,
    important,
    estimatedMinutes: min,
    progress: { percent, position: 0, scroll: 0, page: 0 },
    lessons: lessonList,
    notes,
    summary,
    highlights: highlights.map((text, i) => ({ id: id('hl'), text, source: 'article', createdAt: ago(s ?? d, 19 + i) })),
    links,
    source: { siteName: site, author },
    aiPriority: score == null ? null : { score, reason, goal: 'Virar engenheiro de software sênior', at: ago(d) },
    review: review == null ? null : { stage: review.stage, nextAt: NOW + review.inDays * DAY },
    timeSpentSec: Math.round(percent * min * 0.6) || 0,
    openedAt: s == null ? null : ago(s, 18),
    studiedAt: status === 'done' ? ago(s ?? d, 21) : null,
    createdAt: ago(d),
    updatedAt: ago(s ?? d),
  };
}

const items = [
  item({ key: 'ddia', d: 70, s: 3, type: 'book', title: 'Designing Data-Intensive Applications', url: 'https://dataintensive.net/', category: 'dados', subs: ['Bancos de Dados'], status: 'doing', percent: 62, min: 1200, important: true, score: 10, reason: 'Base para sistemas distribuídos e dados em escala.', author: 'Martin Kleppmann', site: 'O’Reilly', notes: '## Replicação\n- Líder e seguidores: o atraso de replicação quebra a leitura do que acabei de escrever.\n- Quórum (w + r > n) não garante linearizabilidade.\n\n**Para revisar:** diferença entre log de transações e CDC.', highlights: ['Um sistema só é confiável se continua correto quando algo dá errado.'], review: { stage: 1, inDays: 2 } }),
  item({ key: 'sysdesign', d: 52, s: 5, type: 'course', title: 'System Design Primer', url: 'https://github.com/donnemartin/system-design-primer', category: 'arquitetura', subs: ['System Design'], status: 'doing', percent: 45, min: 600, important: true, score: 9, reason: 'Entrevistas e arquitetura do dia a dia.', site: 'GitHub', lessonList: lessons(['Escalabilidade', true], ['Cache e CDN', true], ['Balanceamento de carga', true], ['Filas e mensageria', false], ['Sharding', false], ['Teorema CAP', false]) }),
  item({ key: 'rustbook', d: 45, s: 1, type: 'docs', title: 'The Rust Programming Language', url: 'https://doc.rust-lang.org/book/', category: 'linguagens', subs: ['Rust'], status: 'doing', percent: 71, min: 900, score: 8, reason: 'Linguagem de sistemas com ownership; amplia a visão de memória.', site: 'rust-lang.org', notes: 'Ownership → borrowing → lifetimes. O erro mais comum meu: devolver referência para dado local.', lessonList: lessons(['Ownership', true], ['Structs e enums', true], ['Erros com Result', true], ['Traits e genéricos', true], ['Lifetimes', false], ['Concorrência', false]), links: [] }),
  item({ key: 'raft', d: 40, s: 12, type: 'paper', title: 'In Search of an Understandable Consensus Algorithm (Raft)', url: 'https://raft.github.io/raft.pdf', category: 'arquitetura', subs: ['Sistemas Distribuídos'], status: 'done', percent: 100, min: 90, score: 8, reason: 'Consenso é a base de bancos e orquestradores modernos.', author: 'Ongaro, Ousterhout', summary: 'Raft separa o consenso em eleição de líder, replicação do log e segurança. A ideia central é um líder forte: só ele aceita escritas e as entrega aos seguidores, e o log do líder nunca é sobrescrito.', highlights: ['A leader election needs a majority of servers.'], review: { stage: 2, inDays: 9 } }),
  item({ key: 'cleanarch', d: 38, s: 20, type: 'article', title: 'The Clean Architecture', url: 'https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html', category: 'arquitetura', subs: ['Clean & Hexagonal Architecture'], status: 'done', percent: 100, min: 15, author: 'Robert C. Martin', site: 'Clean Coder Blog', summary: 'As dependências apontam sempre para dentro: regras de negócio não conhecem banco, framework nem UI.', review: { stage: 3, inDays: 30 } }),
  item({ key: 'k8s', d: 33, s: 8, type: 'docs', title: 'Kubernetes Basics', url: 'https://kubernetes.io/docs/tutorials/kubernetes-basics/', category: 'devops', subs: ['Kubernetes'], min: 240, site: 'kubernetes.io', lessonList: lessons(['Criar um cluster', true], ['Fazer deploy de um app', true], ['Explorar os pods', false], ['Expor o app', false], ['Escalar', false]) }),
  item({ key: 'nand', d: 30, s: 15, type: 'course', title: 'Nand to Tetris', url: 'https://www.nand2tetris.org/', category: 'sistemas', subs: ['Arquitetura de Computadores'], min: 1800, score: 7, reason: 'Do transistor ao compilador: fecha o ciclo de fundamentos.', site: 'nand2tetris.org' }),
  item({ key: 'bigo', d: 28, s: 25, type: 'video', title: 'Big O Notation — Full Course', url: 'https://www.youtube.com/watch?v=Mo4vesaut8g', category: 'fundamentos', subs: ['Complexidade (Big O)'], status: 'done', percent: 100, min: 60, site: 'YouTube', summary: 'Contar operações em função de n e ignorar constantes. O(1) < O(log n) < O(n) < O(n log n) < O(n²).', review: { stage: 4, inDays: 55 } }),
  item({ key: 'dp', d: 26, s: 10, type: 'course', title: 'Dynamic Programming — Patterns', url: 'https://leetcode.com/explore/', category: 'fundamentos', subs: ['Programação Dinâmica'], status: 'doing', percent: 40, min: 300, lessonList: lessons(['Fibonacci e memoização', true], ['Mochila 0/1', true], ['Subsequência comum', false], ['Distância de edição', false]), notes: 'Padrão: definir o estado, a transição e o caso base. Só depois otimizar a memória.' }),
  item({ key: 'pgidx', d: 24, s: 6, type: 'article', title: 'Use The Index, Luke', url: 'https://use-the-index-luke.com/', category: 'dados', subs: ['Bancos de Dados'], status: 'done', percent: 100, min: 120, score: 8, reason: 'Índices são a otimização que mais aparece no trabalho.', site: 'use-the-index-luke.com', summary: 'Um índice B-Tree acelera quando a consulta usa o prefixo das colunas, na ordem em que foram definidas. Funções sobre a coluna anulam o índice.', highlights: ['The order of columns in a concatenated index matters.'], review: { stage: 2, inDays: 4 } }),
  item({ key: 'async', d: 22, s: 2, type: 'docs', title: 'Asynchronous programming with async and await', url: 'https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/', category: 'linguagens', subs: ['C# & .NET'], status: 'done', percent: 100, min: 45, site: 'Microsoft Learn', notes: 'await não cria thread: devolve o controle ao chamador e retoma na continuação.' }),
  item({ key: 'ddd', d: 20, s: null, type: 'book', title: 'Domain-Driven Design Distilled', url: 'https://www.informit.com/store/domain-driven-design-distilled-9780134434421', category: 'arquitetura', subs: ['DDD'], percent: 0, min: 360, important: true, score: 8, reason: 'Linguagem ubíqua e contextos delimitados para o time fiscal.', author: 'Vaughn Vernon' }),
  item({ key: 'tcp', d: 19, s: 14, type: 'video', title: 'How the Internet Works: TCP/IP', url: 'https://www.youtube.com/results?search_query=tcp+ip', category: 'sistemas', subs: ['Redes'], status: 'done', percent: 100, min: 40, site: 'YouTube', summary: 'Handshake de três vias, janela deslizante e controle de congestionamento.' }),
  item({ key: 'kafka', d: 17, s: 4, type: 'docs', title: 'Apache Kafka — Introduction', url: 'https://kafka.apache.org/intro', category: 'arquitetura', subs: ['Mensageria & Eventos'], status: 'doing', percent: 50, min: 90, score: 8, reason: 'Eventos são o assunto de várias vagas.', site: 'kafka.apache.org', notes: 'Partição = unidade de paralelismo e de ordem. Consumer group divide as partições.' }),
  item({ key: 'cppmem', d: 16, type: 'video', title: 'C++ Memory Model and Atomics', url: 'https://www.youtube.com/results?search_query=cpp+memory+model', category: 'linguagens', subs: ['C & C++'], min: 70, site: 'YouTube' }),
  item({ key: 'llm', d: 15, s: 1, type: 'course', title: 'Building Systems with the ChatGPT API', url: 'https://www.deeplearning.ai/short-courses/', category: 'ia', subs: ['LLMs & IA Generativa'], status: 'doing', percent: 60, min: 120, score: 9, reason: 'Aplicar LLMs em produtos reais.', site: 'DeepLearning.AI', notes: 'Prompt em etapas + validação da saída vale mais que um prompt gigante.' }),
  item({ key: 'embed', d: 14, s: 1, type: 'article', title: 'What are embeddings?', url: 'https://github.com/pgvector/pgvector', category: 'ia', subs: ['LLMs & IA Generativa'], status: 'done', percent: 100, min: 30, site: 'GitHub', summary: 'Vetores de texto: frases parecidas ficam perto no espaço. Busca semântica = vizinhos mais próximos (cosseno).', review: { stage: 1, inDays: 1 }, links: ['llm'] }),
  item({ key: 'agents', d: 13, type: 'topic', title: 'Agentes de IA: como avaliar uma ferramenta nova', category: 'ia', subs: ['Agentes de IA'], min: 30, notes: 'Pesquisar: MCP, function calling, como medir o acerto do agente.', score: 7, reason: 'Tema em alta.' }),
  item({ key: 'tdd', d: 12, s: 7, type: 'book', title: 'Test-Driven Development: By Example', url: 'https://www.oreilly.com/library/view/test-driven-development/0321146530/', category: 'engenharia', subs: ['Testes'], min: 300, author: 'Kent Beck', site: 'O’Reilly' }),
  item({ key: 'refactoring', d: 11, s: 9, type: 'book', title: 'Refactoring (2nd Edition)', url: 'https://martinfowler.com/books/refactoring.html', category: 'engenharia', subs: ['Boas Práticas'], status: 'done', percent: 100, min: 480, author: 'Martin Fowler', site: 'martinfowler.com', summary: 'Pequenos passos que preservam o comportamento, sempre com testes verdes entre eles.', review: { stage: 2, inDays: 14 }, important: true, score: 9, reason: 'Aparece em toda revisão de código.' }),
  item({ key: 'git', d: 10, s: 30, type: 'docs', title: 'Pro Git', url: 'https://git-scm.com/book/en/v2', category: 'ferramentas', subs: ['Git'], status: 'done', percent: 100, min: 300, site: 'git-scm.com' }),
  item({ key: 'linuxpipes', d: 9, s: 3, type: 'article', title: 'The Linux Programming Interface — Pipes and FIFOs', url: 'https://man7.org/tlpi/', category: 'sistemas', subs: ['Linux'], min: 180, author: 'Michael Kerrisk', site: 'man7.org' }),
  item({ key: 'sec', d: 8, type: 'docs', title: 'OWASP Top 10', url: 'https://owasp.org/www-project-top-ten/', category: 'seguranca', subs: ['Segurança de Aplicações'], min: 60, site: 'owasp.org', score: 7, reason: 'Conhecimento mínimo esperado de qualquer sênior.' }),
  item({ key: 'cap', d: 7, s: 2, type: 'article', title: 'CAP Twelve Years Later: How the "Rules" Have Changed', url: 'https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/', category: 'arquitetura', subs: ['Sistemas Distribuídos'], status: 'done', percent: 100, min: 25, author: 'Eric Brewer', site: 'InfoQ', summary: 'CAP não é “escolha dois de três”: a partição é rara, mas quando acontece é preciso decidir entre disponibilidade e consistência.', review: { stage: 1, inDays: 0 } }),
  item({ key: 'obs', d: 6, type: 'video', title: 'Observability: logs, métricas e traces', url: 'https://www.youtube.com/results?search_query=observability', category: 'devops', subs: ['Observabilidade'], min: 50, site: 'YouTube' }),
  item({ key: 'lc', d: 5, s: 0, type: 'repo', title: 'NeetCode 150', url: 'https://neetcode.io/roadmap', category: 'fundamentos', subs: ['Programação Competitiva'], status: 'doing', percent: 28, min: 900, site: 'neetcode.io' }),
  item({ key: 'vue', d: 4, type: 'docs', title: 'Vue 3 — Composition API FAQ', url: 'https://vuejs.org/guide/extras/composition-api-faq.html', category: 'web', subs: ['Vue'], min: 40, site: 'vuejs.org' }),
  item({ key: 'cqrs', d: 3, type: 'article', title: 'CQRS', url: 'https://martinfowler.com/bliki/CQRS.html', category: 'arquitetura', subs: ['DDD'], min: 15, author: 'Martin Fowler', site: 'martinfowler.com', links: ['kafka'] }),
  item({ key: 'wasm', d: 2, type: 'topic', title: 'WebAssembly: quando vale a pena fora do navegador', category: 'web', subs: [], min: 30, notes: 'Pesquisar: WASI, Wasmtime, casos de plugins seguros.' }),
  item({ key: 'cmu', d: 1, s: 0, type: 'course', title: 'CMU Database Systems (15-445)', url: 'https://15445.courses.cs.cmu.edu/', category: 'dados', subs: ['Bancos de Dados'], status: 'doing', percent: 12, min: 2400, important: true, score: 9, reason: 'Aprofunda o que o DDIA apresenta.', site: 'cmu.edu', links: ['ddia'] }),
];

// Ligações entre estudos (o grafo): por chave, depois trocadas pelo id.
const byKey = Object.fromEntries(items.map((it) => [it.key, it]));
const extraLinks = [['ddia', 'raft'], ['ddia', 'pgidx'], ['sysdesign', 'cap'], ['sysdesign', 'kafka'], ['raft', 'cap'], ['cleanarch', 'ddd'], ['cqrs', 'ddd'],
  ['k8s', 'obs'], ['rustbook', 'cppmem'], ['rustbook', 'nand'], ['llm', 'agents'], ['tdd', 'refactoring'], ['async', 'rustbook'], ['bigo', 'dp'], ['bigo', 'lc'], ['dp', 'lc']];
for (const [a, b] of extraLinks) byKey[a].links.push(b);
for (const it of items) it.links = [...new Set(it.links)].filter((k) => byKey[k]).map((k) => byKey[k].id);
for (const it of items) delete it.key;
const contents = {};


// Texto de leitura de alguns estudos (notas escritas para a demonstração, não cópias dos originais).
const articles = {
  ddia: ['Notas de leitura: replicação', 'Replicar dados serve a três coisas: manter a cópia perto do usuário, continuar de pé quando um nó cai e dividir a carga de leitura.\n\nNo modelo líder e seguidores, só o líder aceita escritas. Os seguidores aplicam o mesmo log, quase sempre com algum atraso. Esse atraso é a raiz de vários bugs sutis: o usuário grava, recarrega a página, cai num seguidor atrasado e não vê o que acabou de escrever.\n\nDuas defesas comuns: ler do líder o que a própria pessoa alterou há pouco, ou guardar o carimbo da última escrita e só ler de uma réplica que já passou dele.\n\nSem líder (quórum), uma escrita vale quando w réplicas confirmam e uma leitura consulta r réplicas; com w + r > n as duas se encontram em pelo menos um nó. Mesmo assim, relógios e escritas concorrentes ainda podem devolver valores velhos.'],
  raft: ['Raft em resumo', 'O consenso resolve um problema simples de enunciar: vários servidores precisam concordar com a mesma sequência de comandos, mesmo que alguns falhem.\n\nO Raft divide o problema em partes. Primeiro, a eleição: se um seguidor fica sem notícias do líder por um tempo aleatório, vira candidato e pede votos; quem reúne a maioria assume o termo seguinte. Depois, a replicação: o líder anexa comandos ao próprio log e só os considera efetivados quando a maioria os guardou.\n\nA garantia de segurança vem de uma regra de voto: ninguém vota em candidato cujo log esteja mais atrasado que o seu. Assim, o novo líder sempre carrega tudo o que já foi efetivado.'],
  cap: ['CAP sem o “escolha dois”', 'A frase “escolha dois entre consistência, disponibilidade e tolerância a partição” simplifica demais. Partições são raras; o que importa é o que o sistema faz durante uma delas e como se recupera depois.\n\nNa prática, o projeto passa por três perguntas: como detectar que há partição, que operações continuam permitidas enquanto ela dura e como reconciliar os dois lados quando ela termina.\n\nPor isso muitos sistemas dão opções por operação: aceitar uma escrita e reconciliar depois para o carrinho de compras, mas recusar para o saldo da conta.'],
};
for (const [key, [title, text]] of Object.entries(articles)) {
  byKey[key].hasArticle = true;
  contents[byKey[key].id] = { article: { title, text, wordCount: text.split(/\s+/).length, byline: 'Anotações de demonstração' } };
}

const notes = [
  { text: 'Por que Raft elege um líder em vez de aceitar escritas em qualquer nó?\nPesquisar: o que acontece quando dois nós acham que são líderes (termo / term).', category: 'arquitetura', subcategories: ['Sistemas Distribuídos'], source: 'typed', createdAt: ago(1, 22) },
  { text: 'Ideia de projeto: indexar as anotações com embeddings e buscar por significado, não só por palavra.', category: 'ia', subcategories: ['LLMs & IA Generativa'], source: 'typed', createdAt: ago(3, 21) },
  { text: 'Comparar B-Tree e LSM-Tree: leitura vs escrita, amplificação de escrita.', category: 'dados', subcategories: ['Bancos de Dados'], source: 'typed', createdAt: ago(6, 20) },
  { text: 'Revisar a diferença entre concorrência e paralelismo antes da próxima entrevista.', category: 'fundamentos', subcategories: [], source: 'typed', createdAt: ago(9, 19) },
].map((n) => ({ id: id('nte'), ...n, updatedAt: n.createdAt, replies: [] }));

const projects = [
  { name: 'Mini Redis em Rust', status: 'active', description: 'Servidor de chave-valor em memória, com protocolo RESP e expiração de chaves.', goal: 'Praticar ownership e concorrência com um projeto real.', repoUrl: 'https://github.com/exemplo/mini-redis', itemIds: [byKey.rustbook.id, byKey.cppmem.id, byKey.raft.id], important: true,
    tasks: [['Parser do protocolo RESP', true], ['Comandos GET, SET e DEL', true], ['Expiração com TTL', false], ['Persistência em disco (AOF)', false]], notes: 'Começar sem async; só depois trocar para Tokio.' },
  { name: 'Busca semântica das minhas anotações', status: 'idea', description: 'Gerar embeddings das anotações e consultar por similaridade usando pgvector.', goal: 'Aplicar LLMs e bancos vetoriais num caso pessoal.', repoUrl: '', itemIds: [byKey.embed.id, byKey.llm.id, byKey.pgidx.id],
    tasks: [['Escolher o modelo de embeddings', false], ['Modelar a tabela com pgvector', false], ['Tela de busca', false]], notes: '' },
  { name: 'API de pedidos com Saga', status: 'done', description: 'Orquestrador de saga em C# para um fluxo de pedido, com compensação em caso de falha.', goal: 'Entender consistência eventual na prática.', repoUrl: 'https://github.com/exemplo/saga-orchestrator', itemIds: [byKey.cleanarch.id, byKey.cqrs.id, byKey.kafka.id], important: false,
    tasks: [['Fluxo feliz', true], ['Compensação', true], ['Testes de falha', true]], notes: 'Aprendi que idempotência vem antes de tudo.' },
].map((p, i) => ({ id: id('prj'), ...p, tasks: p.tasks.map(([text, done]) => ({ id: id('tsk'), text, done })), createdAt: ago(60 - i * 15), updatedAt: ago(4 + i * 6) }));

// Dias de estudo (segundos): quase todos os dias das últimas 5 semanas, com algumas folgas.
const studyLog = {};
for (let day = 0; day < 36; day++) {
  if ([6, 13, 20, 27].includes(day) || day === 17) continue;
  studyLog[dayKey(day)] = 900 + ((day * 937) % 4200);
}

const data = {
  app: 'estudoteca',
  schemaVersion: 1,
  exportedAt: new Date(NOW).toISOString(),
  meta: { settings: { focusMinutes: 25, breakMinutes: 5, wipLimit: 8, font: 'system' }, studyLog },
  items,
  projects,
  notes,
  contents,
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(data, null, 2)}\n`);
console.log(`${out}: ${items.length} estudos, ${projects.length} projetos, ${notes.length} anotações, ${Object.keys(studyLog).length} dias de estudo`);
