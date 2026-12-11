import { db, flow, index, link, scene, server, table } from '../kit.js';

const app = (extra = {}) => server(90, 200, 'Aplicação', { sub: 'meus pedidos', ...extra });
const engine = (extra = {}) => db(300, 200, 'Banco', { sub: 'PostgreSQL', ...extra });
const orders = (extra = {}) => table(580, 290, 'pedidos', { sub: '5 milhões de linhas', w: 168, ...extra });
const idx = (label, extra = {}) => index(580, 100, label, { tone: 'accent', w: 196, ...extra });

export default {
  id: 'indices',
  title: 'Índices: a consulta de dois segundos',
  summary: 'A mesma consulta pode levar 2 segundos ou 2 milissegundos. A diferença é o banco saber onde procurar.',
  minutes: 12,
  level: 'iniciante',
  metrics: [
    { key: 'tempo', label: 'Tempo da consulta', unit: 'ms', better: 'low' },
    { key: 'linhas', label: 'Linhas lidas', unit: '', better: 'low' },
    { key: 'escrita', label: 'Custo de um INSERT', unit: 'ms', better: 'low' },
  ],
  goals: [
    { text: 'O que é uma varredura completa e por que ela cresce com a tabela', step: 1 },
    { text: 'Como a árvore B acha uma linha em poucos saltos', step: 3 },
    { text: 'Índice composto: a ordem das colunas importa', step: 4 },
    { text: 'O preço de cada índice nas escritas', step: 6 },
    { text: 'Ler um EXPLAIN para conferir', step: 7 },
  ],
  projects: [
    { title: 'Busca em um milhão', what: 'Uma tabela com um milhão de pedidos e dez consultas lentas, para você deixar cada uma rápida.', steps: ['Gere um milhão de linhas', 'Leia o plano de cada consulta', 'Crie o menor número de índices que resolve'], done: 'As dez consultas levam menos de 20 ms.', hours: 4, terms: ['índice', 'consulta', 'plano', 'busca'] },
    { title: 'O preço do índice', what: 'Um gráfico de quanto cada índice a mais deixa as gravações lentas.', steps: ['Meça dez mil gravações sem índice', 'Crie um índice por vez e meça de novo', 'Desenhe o gráfico'], done: 'Você sabe quantos por cento cada índice custa.', hours: 2, terms: ['escrita', 'gravação', 'custo', 'insert', 'composto'] },
  ],
  steps: [
    {
      short: 'A consulta',
      chapter: 'contexto',
      title: '“Meus pedidos” ficou lento',
      body: [
        'A tela “Meus pedidos” faz uma consulta simples:',
        '<pre><code>SELECT * FROM pedidos\nWHERE cliente_id = 42\nORDER BY criado_em DESC\nLIMIT 20;</code></pre>',
        'No lançamento a tabela tinha alguns milhares de linhas, e a tela abria na hora. Três anos depois, são <b>5 milhões</b> de pedidos, e ela leva quase dois segundos.',
      ],
      metrics: { tempo: 1900, linhas: null, escrita: 0.3 },
      scene: scene({
        nodes: { app: app(), db: engine(), t: orders() },
        links: { q: link('app', 'db', { label: 'cliente_id = 42' }), s: link('db', 't') },
        flows: [flow('q', { n: 2 }), flow('s', { n: 2 })],
      }),
    },
    {
      short: 'Varredura',
      chapter: 'problema',
      title: 'Ler a tabela inteira para achar 20 linhas',
      body: [
        'Sem nada que diga onde estão os pedidos do cliente 42, o banco faz a única coisa possível: lê <b>todas</b> as linhas e confere uma a uma. É a <span class="term">varredura completa</span> (full table scan).',
        'O custo cresce com a tabela, não com a resposta. Ela vai devolver 20 linhas, mas leu 5 milhões; ano que vem vão ser 10 milhões, e a tela vai levar quatro segundos.',
      ],
      callout: { kind: 'insight', text: 'Consulta lenta que piora com o tempo, sem mudança no código, quase sempre é varredura numa tabela que cresceu.' },
      changes: ['− 5.000.000 de linhas lidas para devolver 20'],
      metrics: { tempo: 1900, linhas: 5000000, escrita: 0.3 },
      scene: scene({
        nodes: { app: app(), db: engine({ load: 0.9, hot: true, tone: 'warn' }), t: orders({ tone: 'warn', badge: 'lendo tudo' }) },
        links: { q: link('app', 'db'), s: link('db', 't', { label: 'Seq Scan' }) },
        flows: [flow('q', { n: 1 }), flow('s', { n: 9, tone: 'warn', dur: 0.8 })],
      }),
    },
    {
      short: 'Índice',
      chapter: 'tecnica',
      title: 'Um índice é um sumário ordenado',
      body: [
        'Um <span class="term">índice</span> é uma estrutura à parte, mantida pelo banco, com os valores de uma coluna em ordem e, ao lado de cada um, onde a linha está. É como o índice remissivo de um livro.',
        '<pre><code>CREATE INDEX ix_pedidos_cliente\n    ON pedidos (cliente_id);</code></pre>',
        'Agora o banco vai direto ao trecho do 42, lê só as linhas dele e busca cada uma na tabela. Dois segundos viram alguns milissegundos.',
      ],
      changes: ['+ Índice em cliente_id', '~ Linhas lidas: 5 milhões → algumas centenas'],
      metrics: { tempo: 6, linhas: 340, escrita: 0.4 },
      scene: scene({
        nodes: { app: app(), db: engine({ load: 0.15 }), ix: idx('ix (cliente_id)'), t: orders() },
        links: { q: link('app', 'db'), i: link('db', 'ix', { label: '1. procura o 42' }), p: link('ix', 't', { label: '2. busca as linhas', style: 'dashed' }) },
        flows: [flow('q', { n: 2 }), flow('i', { n: 1, tone: 'accent' }), flow('p', { n: 3, tone: 'accent' })],
      }),
    },
    {
      short: 'Árvore B',
      chapter: 'insight',
      title: 'Por que tão poucos saltos',
      body: [
        'A estrutura mais comum é a <span class="term">árvore B</span> (B-tree). Cada nó é uma página do disco, com centenas de chaves. A raiz diz em que faixa seguir, o nó do meio refina, e a folha aponta as linhas.',
        'Com uns 500 valores por página, três níveis já cobrem 500 × 500 × 500 = <b>125 milhões</b> de valores. Achar o 42 custa três ou quatro leituras de página, e as do topo quase sempre já estão em memória.',
      ],
      callout: { kind: 'insight', text: 'Busca na árvore B cresce com o logaritmo do tamanho: dobrar a tabela quase não muda o tempo.' },
      metrics: { tempo: 6, linhas: 340, escrita: 0.4 },
      scene: scene({
        nodes: {
          app: app(),
          db: engine({ load: 0.15 }),
          ix: idx('raiz: 1 … 9 mi', { sub: 'nível 1' }),
          mid: index(580, 200, '1 … 30 mil', { sub: 'nível 2', w: 160 }),
          t: orders({ sub: 'folha → linhas do 42' }),
        },
        links: { q: link('app', 'db'), i: link('db', 'ix'), m: link('ix', 'mid'), p: link('mid', 't') },
        flows: [flow('q', { n: 1 }), flow('i', { n: 1, tone: 'accent' }), flow('m', { n: 1, tone: 'accent' }), flow('p', { n: 1, tone: 'accent' })],
      }),
    },
    {
      short: 'Composto',
      chapter: 'tecnica',
      title: 'Índice composto: a ordem das colunas',
      body: [
        'O cliente 42 tem 340 pedidos, e a tela quer os 20 mais recentes. Com o índice só em <code>cliente_id</code>, o banco busca os 340 e ainda ordena. Um índice em <b>duas colunas</b> já entrega tudo na ordem:',
        '<pre><code>CREATE INDEX ix_pedidos_cliente_data\n    ON pedidos (cliente_id, criado_em DESC);</code></pre>',
        'A ordem importa. Ele é ordenado por cliente e, dentro de cada cliente, por data. Serve para “cliente = 42” e para “cliente = 42 ordenado por data”, mas <b>não</b> para filtrar só por data: é como procurar um sobrenome na lista telefônica sabendo só o primeiro nome.',
      ],
      callout: { kind: 'dica', text: 'Regra prática: primeiro as colunas comparadas com igualdade, depois a do intervalo ou da ordenação.' },
      changes: ['~ Índice: (cliente_id) → (cliente_id, criado_em)', '− Sem ordenação extra', '~ Linhas lidas: 340 → 20'],
      metrics: { tempo: 2, linhas: 20, escrita: 0.4 },
      scene: scene({
        nodes: { app: app(), db: engine({ load: 0.08 }), ix: idx('ix (cliente_id, criado_em)', { w: 236 }), t: orders() },
        links: { q: link('app', 'db'), i: link('db', 'ix', { label: 'já em ordem' }), p: link('ix', 't', { label: 'só 20 linhas', style: 'dashed' }) },
        flows: [flow('q', { n: 2 }), flow('i', { n: 1, tone: 'accent' }), flow('p', { n: 1, tone: 'accent' })],
      }),
    },
    {
      short: 'Cobertura',
      chapter: 'tecnica',
      title: 'Índice de cobertura: nem ir à tabela',
      body: [
        'A lista mostra só número, data, total e status. Se essas colunas também estiverem no índice, o banco responde lendo <b>só o índice</b>, sem ir buscar cada linha na tabela.',
        '<pre><code>CREATE INDEX ix_pedidos_lista\n    ON pedidos (cliente_id, criado_em DESC)\n    INCLUDE (numero, total, status);</code></pre>',
        'É o <span class="term">index-only scan</span>. Funciona bem para consultas muito frequentes e com poucas colunas. Não vale para <code>SELECT *</code>.',
      ],
      changes: ['+ numero, total, status dentro do índice', '− Ida à tabela'],
      metrics: { tempo: 1, linhas: 20, escrita: 0.5 },
      scene: scene({
        nodes: { app: app(), db: engine({ load: 0.05 }), ix: idx('ix_pedidos_lista', { sub: '+ numero, total, status', w: 220 }), t: orders({ dim: true }) },
        links: { q: link('app', 'db'), i: link('db', 'ix', { label: 'responde daqui' }), p: link('ix', 't', { style: 'faint' }) },
        flows: [flow('q', { n: 2 }), flow('i', { n: 1, tone: 'accent' }), flow('i', { back: true, tone: 'ok', n: 1 })],
      }),
    },
    {
      short: 'Custo',
      chapter: 'tradeoff',
      title: 'Todo índice cobra na escrita',
      body: [
        'Animada, a equipe cria um índice para cada tela. Agora são sete. Só que cada <code>INSERT</code> em pedidos precisa atualizar a tabela <b>e os sete índices</b>; cada <code>UPDATE</code> numa coluna indexada também.',
        'As escritas ficam mais lentas, o disco ocupado pelos índices passa o da própria tabela, e alguns índices nunca são usados por consulta nenhuma.',
      ],
      callout: { kind: 'alerta', text: 'Índice é para as consultas que importam. De tempos em tempos, procure os que ninguém usa (no PostgreSQL, idx_scan = 0 em pg_stat_user_indexes) e remova.' },
      changes: ['+ 6 índices a mais', '~ INSERT: 0,5 ms → 2,8 ms', '~ Disco dos índices > disco da tabela'],
      metrics: { tempo: 1, linhas: 20, escrita: 2.8 },
      scene: scene({
        nodes: {
          app: server(90, 200, 'Aplicação', { sub: 'novo pedido' }),
          db: engine({ load: 0.5, tone: 'warn' }),
          ix: idx('7 índices', { sub: 'todos atualizados', tone: 'warn', badge: '×7' }),
          t: orders(),
        },
        links: { q: link('app', 'db', { label: 'INSERT' }), i: link('db', 'ix'), s: link('db', 't') },
        flows: [flow('q', { n: 2 }), flow('i', { n: 7, tone: 'warn', dur: 1 }), flow('s', { n: 1 })],
      }),
    },
    {
      short: 'EXPLAIN',
      chapter: 'insight',
      title: 'Pergunte ao banco: EXPLAIN',
      body: [
        'Não adivinhe. <code>EXPLAIN ANALYZE</code> roda a consulta e mostra o plano que o banco escolheu, com tempos reais:',
        `<pre><code>Limit  (actual time=0.03..0.09 rows=20)
  ->  Index Only Scan using ix_pedidos_lista on pedidos
        Index Cond: (cliente_id = 42)
        Heap Fetches: 0
Execution Time: 0.12 ms</code></pre>`,
        'Procure <b>Seq Scan</b> em tabela grande (varredura), um <b>Sort</b> caro que um índice evitaria e uma distância grande entre as linhas estimadas e as reais. Esta última indica estatísticas velhas (rode <code>ANALYZE</code>).',
      ],
      metrics: { tempo: 1, linhas: 20, escrita: 0.5 },
      scene: scene({
        nodes: { app: app({ sub: 'EXPLAIN ANALYZE' }), db: engine({ load: 0.05, badge: 'plano' }), ix: idx('Index Only Scan', { tone: 'ok' }), t: orders({ dim: true }) },
        links: { q: link('app', 'db'), i: link('db', 'ix'), p: link('ix', 't', { style: 'faint' }) },
        flows: [flow('q', { n: 1 }), flow('i', { n: 1, tone: 'ok' })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Procurar onde a resposta está',
      body: [
        'A tela “Meus pedidos” saiu de 1,9 s para 1 ms, e vai continuar rápida com o dobro de pedidos.',
        `<ul class="takeaways">
          <li>Sem índice, o banco <b>varre a tabela</b>: o custo cresce com ela, não com a resposta.</li>
          <li>A <b>árvore B</b> acha um valor em 3 ou 4 saltos, mesmo com milhões de linhas.</li>
          <li>Em índices compostos, <b>a ordem das colunas importa</b>: igualdade primeiro, depois intervalo ou ordenação.</li>
          <li>Índice de <b>cobertura</b> responde sem tocar na tabela.</li>
          <li>Cada índice <b>cobra nas escritas</b>. Confira com <b>EXPLAIN</b> antes e depois.</li>
        </ul>`,
      ],
      check: {
        q: 'Há um índice em (cliente_id, criado_em). Qual consulta ele NÃO ajuda?',
        options: ['WHERE cliente_id = 42', 'WHERE cliente_id = 42 ORDER BY criado_em', 'WHERE criado_em > \'2026-01-01\''],
        answer: 2,
        why: 'O índice é ordenado primeiro por cliente. Sem o cliente, as datas estão espalhadas por todo o índice, como os primeiros nomes numa lista telefônica ordenada por sobrenome.',
      },
      callout: { kind: 'proxima', text: 'Com consultas rápidas, falta dar conta do volume de leituras e sobreviver à queda do banco. Na próxima aula: <b>réplicas</b>.' },
      metrics: { tempo: 1, linhas: 20, escrita: 0.5 },
      scene: scene({
        nodes: { app: app({ tone: 'ok' }), db: engine({ load: 0.05 }), ix: idx('ix_pedidos_lista', { tone: 'ok' }), t: orders({ dim: true }) },
        links: { q: link('app', 'db'), i: link('db', 'ix'), p: link('ix', 't', { style: 'faint' }) },
        flows: [flow('q', { n: 2 }), flow('i', { n: 1, tone: 'ok' })],
      }),
    },
  ],
};
