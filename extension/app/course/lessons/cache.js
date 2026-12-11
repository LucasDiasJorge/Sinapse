import { cache, db, flow, link, scene, server, user } from '../kit.js';

const base = (extra = {}) => ({
  users: user(90, 200, 'Visitantes', { sub: '5 mil pedidos/s', ...extra.users }),
  app: server(310, 200, 'Aplicação', { load: 0.4, ...extra.app }),
  db: db(560, 300, 'Banco', { sub: 'PostgreSQL', load: 0.3, ...extra.db }),
});
const withCache = (extra = {}) => ({ ...base(extra), cache: cache(560, 100, 'Cache', { sub: 'Redis · memória', tone: 'violet', ...extra.cache }) });
const links = (extra = {}) => ({
  u: link('users', 'app', extra.u),
  c: link('app', 'cache', extra.c),
  d: link('app', 'db', extra.d),
});

export default {
  id: 'cache',
  title: 'Cache: a resposta que já estava pronta',
  summary: 'Quase todo mundo pede as mesmas poucas coisas. Guardar essas respostas perto alivia o banco, desde que você saiba quando elas envelhecem.',
  minutes: 13,
  level: 'iniciante',
  metrics: [
    { key: 'p95', label: 'Resposta (p95)', unit: 'ms', better: 'low' },
    { key: 'banco', label: 'Consultas no banco', unit: '/s', better: 'low' },
    { key: 'acerto', label: 'Acertos no cache', unit: '%', better: 'high' },
  ],
  goals: [
    { text: 'Por que poucas chaves concentram quase todo o tráfego', step: 1 },
    { text: 'O padrão cache-aside, passo a passo', step: 2 },
    { text: 'Dado velho: TTL e invalidação na escrita', step: 4 },
    { text: 'O estouro de boiada quando uma chave popular expira', step: 6 },
    { text: 'O que acontece quando a memória acaba', step: 8 },
  ],
  projects: [
    { title: 'Cache à mostra', what: 'Uma página lenta que mostra, a cada visita, se a resposta veio do cache ou do banco e quanto tempo levou.', steps: ['Faça uma consulta que leva um segundo', 'Guarde a resposta por 30 segundos', 'Mostre os acertos e o tempo na página'], done: 'A segunda visita é dez vezes mais rápida, e a página mostra por quê.', hours: 3, terms: ['cache', 'acerto', 'ttl', 'redis'] },
    { title: 'Estouro de boiada', what: 'Cem pedidos chegam no segundo em que o cache vence. Faça o banco cair e, depois, receber um pedido só.', steps: ['Simule cem visitas ao mesmo tempo', 'Conte as consultas quando a chave vence', 'Deixe só um pedido buscar, e os outros esperarem'], done: 'As cem visitas geram uma consulta.', hours: 4, terms: ['boiada', 'expira', 'invalida', 'simultâne'] },
  ],
  steps: [
    {
      short: 'Hoje',
      chapter: 'contexto',
      title: 'Cada visita, uma consulta ao banco',
      body: [
        'A loja de ingressos agora tem servidores de sobra. Cada página de show monta a resposta consultando o banco: dados do evento, setores, preços, lugares disponíveis.',
        'São <b>5 mil pedidos por segundo</b>, e cada um vira uma consulta de uns 40 ms. O banco está a 85% e é a próxima peça a travar.',
      ],
      metrics: { p95: 220, banco: 5000, acerto: null },
      scene: scene({
        nodes: base({ db: { load: 0.85, tone: 'warn' } }),
        links: { u: link('users', 'app'), d: link('app', 'db', { label: '40 ms por consulta' }) },
        flows: [flow('u', { n: 4 }), flow('d', { n: 4 }), flow('d', { back: true, tone: 'ok', n: 2 })],
      }),
    },
    {
      short: 'Repetição',
      chapter: 'problema',
      title: 'Todo mundo pergunta a mesma coisa',
      body: [
        'Olhando os registros, aparece o padrão: o show da semana responde por quase metade das visitas, e os 20 eventos mais vistos, por <b>80%</b>. O banco recalcula a mesma resposta milhares de vezes por segundo.',
        'Essa concentração é comum em quase todo sistema: poucos itens muito populares e uma cauda longa de itens raros. É ela que faz o cache funcionar tão bem.',
      ],
      callout: { kind: 'insight', text: 'Se 80% dos pedidos caem em 1% das chaves, um cache pequeno resolve a maior parte do problema.' },
      metrics: { p95: 220, banco: 5000, acerto: null },
      scene: scene({
        nodes: base({ db: { load: 0.85, tone: 'warn', badge: 'mesma consulta ×4.000' } }),
        links: { u: link('users', 'app'), d: link('app', 'db') },
        flows: [flow('u', { n: 4 }), flow('d', { n: 5, tone: 'warn' })],
      }),
    },
    {
      short: 'Cache-aside',
      chapter: 'tecnica',
      title: 'Cache-aside: olhe na memória primeiro',
      body: [
        'Coloca-se um <span class="term">cache</span> em memória ao lado da aplicação. O padrão mais usado, <span class="term">cache-aside</span>, deixa a aplicação no comando:',
        `<pre><code>valor = cache.get("show:42")
se valor não existe:            # miss
    valor = banco.buscar(42)
    cache.set("show:42", valor, ttl = 60 s)
devolve valor                   # hit: menos de 1 ms</code></pre>`,
        'Na primeira vez, é um <span class="term">miss</span>: a resposta vem do banco e fica guardada. As próximas visitas são <span class="term">hits</span>, servidas da memória.',
      ],
      changes: ['+ Cache em memória (Redis)', '~ A aplicação olha o cache antes do banco'],
      metrics: { p95: 120, banco: 2500, acerto: 50 },
      scene: scene({
        nodes: withCache({ db: { load: 0.5 } }),
        links: links({ c: { label: '1. get' }, d: { label: '2. se faltar' } }),
        flows: [flow('u', { n: 4 }), flow('c', { n: 3, tone: 'violet' }), flow('c', { back: true, tone: 'ok', n: 2 }), flow('d', { n: 2 })],
      }),
    },
    {
      short: 'Acertos',
      chapter: 'solucao',
      title: 'Quase tudo vem da memória',
      body: [
        'Em poucos minutos, as chaves populares estão no cache. <b>92% dos pedidos</b> são acertos; o banco passa a receber só os 8% que faltam, e respira.',
        'A resposta típica cai de 220 ms para menos de 20 ms. E o banco folgado também responde mais rápido às consultas que não estão no cache.',
      ],
      callout: { kind: 'dica', text: 'Acompanhe a <b>taxa de acerto</b>. Se ela cai de repente, algo mudou: chaves mal montadas, TTL curto demais ou memória insuficiente.' },
      changes: ['~ Acertos: 50% → 92%', '~ Banco: 2.500 → 400 consultas/s'],
      metrics: { p95: 18, banco: 400, acerto: 92 },
      scene: scene({
        nodes: withCache({ db: { load: 0.08, tone: 'ok' }, cache: { badge: '92% de acertos' } }),
        links: links({ d: { style: 'faint' } }),
        flows: [flow('u', { n: 5 }), flow('c', { n: 4, tone: 'violet' }), flow('c', { back: true, tone: 'ok', n: 4 }), flow('d', { n: 1, dur: 2.6 })],
      }),
    },
    {
      short: 'Dado velho',
      chapter: 'problema',
      title: 'O preço mudou e o cache não sabe',
      body: [
        'A produtora abre o lote 2: o preço sobe de R$ 180 para R$ 220. O banco já tem o preço novo, mas o cache continua entregando a página antiga até a chave expirar.',
        'Por até 60 segundos (o TTL), parte das pessoas vê R$ 180 e se assusta no checkout. Todo cache troca um pouco de atualidade por velocidade. A pergunta é <i>quanto</i> atraso cada dado tolera.',
      ],
      callout: { kind: 'insight', text: 'O <b>TTL</b> (tempo de vida) é o atraso máximo que você aceita. Descrição do show: horas. Lugares disponíveis: segundos, ou nada de cache.' },
      changes: ['~ Banco: preço R$ 220', '− Cache: ainda R$ 180, por até 60 s'],
      metrics: { p95: 18, banco: 400, acerto: 92 },
      scene: scene({
        nodes: withCache({ db: { load: 0.08, sub: 'preço: R$ 220', tone: 'ok' }, cache: { sub: 'preço: R$ 180', tone: 'warn', badge: 'desatualizado' } }),
        links: links({ d: { style: 'faint' } }),
        flows: [flow('u', { n: 4 }), flow('c', { n: 3, tone: 'violet' }), flow('c', { back: true, tone: 'warn', n: 3 })],
      }),
    },
    {
      short: 'Invalidar',
      chapter: 'tecnica',
      title: 'Apagar a chave quando o dado muda',
      body: [
        'Quem altera o preço também apaga a chave: grava no banco e, logo depois, <code>cache.delete("show:42")</code>. A próxima visita é um miss, busca o valor novo e guarda de novo.',
        'Apagar é mais seguro do que reescrever a chave com o valor novo: duas escritas quase simultâneas podem chegar ao cache fora de ordem e deixar o valor errado lá dentro. Apagando, o próximo leitor sempre busca a verdade no banco.',
      ],
      callout: { kind: 'alerta', text: 'Mantenha o TTL mesmo invalidando na escrita. Ele é a rede de proteção para o dia em que um delete se perder.' },
      changes: ['+ Painel da produtora', '~ Escrita: grava no banco, depois apaga a chave no cache'],
      metrics: { p95: 19, banco: 420, acerto: 91 },
      scene: scene({
        nodes: { ...withCache({ db: { load: 0.1, sub: 'preço: R$ 220' }, cache: { sub: 'show:42 apagada' } }), admin: user(690, 200, 'Produtora', { sub: 'muda o preço', tone: 'accent' }) },
        links: { ...links(), w: link('admin', 'db', { label: '1. grava' }), x: link('admin', 'cache', { label: '2. apaga', style: 'dashed' }) },
        flows: [flow('u', { n: 3 }), flow('c', { n: 2, tone: 'violet' }), flow('w', { n: 1, tone: 'accent', dur: 1.6 }), flow('x', { n: 1, tone: 'danger', dur: 1.6 })],
      }),
    },
    {
      short: 'Estouro',
      chapter: 'problema',
      title: 'A chave popular expira e todos correm ao banco',
      body: [
        'Às 10h, com 3 mil pessoas por segundo na página do show principal, a chave dele expira. No mesmo instante, <b>centenas de pedidos</b> dão miss juntos, e todos vão ao banco calcular a mesmíssima resposta.',
        'O banco, que estava folgado, recebe um pico de uma vez. As consultas ficam lentas, mais pedidos chegam enquanto isso, e o pico se alimenta. É o <span class="term">cache stampede</span> (estouro de boiada).',
      ],
      changes: ['− Chave show:42 expirou', '− 2.000 consultas iguais no banco ao mesmo tempo'],
      metrics: { p95: 900, banco: 2000, acerto: 60 },
      scene: scene({
        nodes: withCache({ db: { load: 0.97, hot: true, tone: 'danger' }, cache: { badge: 'show:42 expirou', tone: 'warn' } }),
        links: links({ d: { label: 'todos ao mesmo tempo' } }),
        flows: [flow('u', { n: 5 }), flow('c', { n: 2, tone: 'violet' }), flow('d', { n: 8, tone: 'danger', dur: 0.9 })],
      }),
    },
    {
      short: 'Uma busca',
      chapter: 'solucao',
      title: 'Um só busca, os outros esperam',
      body: [
        'Três ideias, que se combinam:',
        `<ul>
          <li><b>Uma busca por chave</b>: no miss, só quem pegar um lock curto (<code>SET show:42:lock NX</code>) vai ao banco; os outros esperam alguns milissegundos e leem o resultado do cache.</li>
          <li><b>TTL com variação</b>: 60 s ± 10 s, para que chaves criadas juntas não expirem juntas.</li>
          <li><b>Renovar antes de vencer</b>: chaves muito quentes são recalculadas em segundo plano pouco antes de expirar.</li>
        </ul>`,
      ],
      changes: ['+ Lock por chave no miss', '~ TTL: 60 s → 50 a 70 s'],
      metrics: { p95: 24, banco: 410, acerto: 91 },
      scene: scene({
        nodes: withCache({ db: { load: 0.1 }, cache: { badge: 'lock: 1 busca' } }),
        links: links(),
        flows: [flow('u', { n: 5 }), flow('c', { n: 4, tone: 'violet' }), flow('c', { back: true, tone: 'ok', n: 4 }), flow('d', { n: 1, dur: 2.4 })],
      }),
    },
    {
      short: 'Despejo',
      chapter: 'tradeoff',
      title: 'Memória é finita: quem sai?',
      body: [
        'O cache mora em memória, e memória é cara. Quando ela enche, algo precisa sair. A política mais comum, <span class="term">LRU</span> (usada há mais tempo), despeja o que ninguém pede há mais tempo, e o show da semana fica.',
        'Se o cache for pequeno demais para o conjunto de chaves quentes, ele despeja o que vai ser pedido de novo daqui a pouco: a taxa de acerto despenca e o banco volta a sofrer.',
      ],
      callout: { kind: 'dica', text: 'Dimensione o cache pelo conjunto de dados quentes, não pelo banco inteiro. Monitore os despejos (evictions) junto com a taxa de acerto.' },
      changes: ['~ Memória do cache cheia', '− Despejos frequentes', '~ Acertos: 91% → 70%'],
      metrics: { p95: 70, banco: 1500, acerto: 70 },
      scene: scene({
        nodes: withCache({ db: { load: 0.32, tone: 'warn' }, cache: { load: 1, badge: 'memória cheia · LRU', tone: 'warn' } }),
        links: links(),
        flows: [flow('u', { n: 4 }), flow('c', { n: 3, tone: 'violet' }), flow('d', { n: 3 })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Respostas prontas, com prazo de validade',
      body: [
        'O banco caiu de 5 mil para cerca de 400 consultas por segundo e as páginas saem em menos de 20 ms. O preço disso: decidir quanto atraso cada dado tolera e cuidar dos momentos em que o cache falha.',
        `<ul class="takeaways">
          <li>Poucas chaves concentram o tráfego; por isso um cache pequeno rende tanto.</li>
          <li><b>Cache-aside</b>: olhe no cache, no miss busque no banco e guarde.</li>
          <li><b>TTL</b> é o atraso máximo aceitável; <b>apague a chave</b> ao escrever.</li>
          <li>Proteja as chaves quentes do <b>estouro</b>: lock por chave e TTL com variação.</li>
          <li>Acompanhe <b>acertos</b> e <b>despejos</b>; memória curta derruba a taxa de acerto.</li>
        </ul>`,
      ],
      check: {
        q: 'Ao mudar o preço, por que apagar a chave do cache em vez de gravar o valor novo nela?',
        options: ['Porque apagar é mais rápido do que gravar', 'Porque duas escritas quase simultâneas podem chegar fora de ordem e deixar o valor errado no cache', 'Porque o Redis não permite sobrescrever chaves'],
        answer: 1,
        why: 'Apagando, o próximo leitor sempre busca o valor atual no banco. Gravando, uma escrita mais antiga que chegue por último fica no cache até o TTL vencer.',
      },
      callout: { kind: 'proxima', text: 'E as consultas que não podem ir para o cache? Na trilha <b>Banco de Dados</b>, a aula de <b>índices</b> mostra por que a mesma consulta leva 2 s ou 2 ms.' },
      metrics: { p95: 18, banco: 400, acerto: 92 },
      scene: scene({
        nodes: withCache({ db: { load: 0.08, tone: 'ok' }, cache: { badge: '92% de acertos' } }),
        links: links({ d: { style: 'faint' } }),
        flows: [flow('u', { n: 5 }), flow('c', { n: 4, tone: 'violet' }), flow('c', { back: true, tone: 'ok', n: 4 }), flow('d', { n: 1, dur: 2.6 })],
      }),
    },
  ],
};
