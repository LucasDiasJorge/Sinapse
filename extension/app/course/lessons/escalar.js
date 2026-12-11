import { cache, flow, lb, link, roundTrip, scene, server, user } from '../kit.js';

const fans = (sub, extra = {}) => user(90, 200, 'Compradores', { sub, ...extra });
const pool = (loads = {}, extra = {}) => ({
  a: server(500, 90, 'Servidor A', { load: loads.a ?? 0.35, ...extra.a }),
  b: server(500, 200, 'Servidor B', { load: loads.b ?? 0.35, ...extra.b }),
  c: server(500, 310, 'Servidor C', { load: loads.c ?? 0.35, ...extra.c }),
});
const behindLb = (extra = {}) => ({
  la: link('lb', 'a', extra.la),
  lb2: link('lb', 'b', extra.lb2),
  lc: link('lb', 'c', extra.lc),
});

export default {
  id: 'escalar',
  title: 'Quando um servidor não aguenta',
  summary: 'A venda abriu e o site travou. Máquina maior ou mais máquinas? E quem distribui os pedidos entre elas?',
  minutes: 12,
  level: 'iniciante',
  metrics: [
    { key: 'usuarios', label: 'Pessoas ao mesmo tempo', unit: '' },
    { key: 'p95', label: 'Resposta (p95)', unit: 'ms', better: 'low' },
    { key: 'cpu', label: 'CPU média', unit: '%', better: 'low' },
    { key: 'erros', label: 'Erros', unit: '%', better: 'low' },
  ],
  goals: [
    { text: 'Por que a resposta piora muito antes de a CPU chegar a 100%', step: 1 },
    { text: 'O que a escala vertical resolve, e onde ela para', step: 2 },
    { text: 'Como um balanceador divide os pedidos entre servidores', step: 5 },
    { text: 'Health check: tirar do ar quem caiu sem ninguém perceber', step: 7 },
    { text: 'Por que o estado precisa sair da memória do servidor', step: 8 },
  ],
  projects: [
    { title: 'Site que aguenta a fila', what: 'Uma loja de mentira que passa de um para três servidores, com um teste de carga medindo cada mudança.', steps: ['Meça quantos pedidos um servidor aguenta', 'Ponha um balanceador na frente de três', 'Tire a sessão da memória dos servidores'], done: 'Derrubar um dos três não derruba a loja nem o carrinho.', hours: 6, terms: ['balanceador', 'servidor', 'escala', 'sessão', 'estado'] },
    { title: 'Conta do crescimento', what: 'Uma planilha que diz quantos servidores e quanto por mês cada mil usuários a mais custam.', steps: ['Meça o limite de um servidor', 'Levante os preços de uma nuvem', 'Compare crescer para cima e para os lados'], done: 'Você sabe dizer em quantos usuários o plano muda.', hours: 3, terms: ['custo', 'vertical', 'horizontal', 'limite'] },
  ],
  steps: [
    {
      short: 'No ar',
      chapter: 'contexto',
      title: 'Uma loja de ingressos, um servidor',
      body: [
        'Uma produtora vende ingressos pela internet. Tudo roda numa máquina só: a aplicação e o banco de dados, lado a lado.',
        'Num dia comum, umas <b>300 pessoas</b> navegam ao mesmo tempo. A página abre em pouco mais de um décimo de segundo, e a CPU passa o dia folgada.',
      ],
      callout: { kind: 'insight', text: '<b>p95</b> é o tempo em que 95% das respostas ficam prontas. A média esconde os lentos; o p95 mostra o que boa parte das pessoas sente.' },
      metrics: { usuarios: 300, p95: 120, cpu: 25, erros: 0 },
      scene: scene({
        nodes: { users: fans('300 agora'), srv: server(470, 200, 'Servidor', { sub: 'app + banco', load: 0.25 }) },
        links: { u: link('users', 'srv') },
        flows: roundTrip('u', { n: 2 }),
      }),
    },
    {
      short: 'Pico',
      chapter: 'problema',
      title: 'Abriram as vendas do show',
      body: [
        'Às 10h em ponto, <b>8 mil pessoas</b> chegam juntas. Cada pedido precisa de um pouco de CPU; quando eles chegam mais rápido do que a máquina consegue atender, formam fila <i>dentro</i> do servidor.',
        'O detalhe que pega muita gente: a fila não cresce aos poucos. Perto de 80% de uso, cada pedido a mais espera atrás de todos os outros, e o tempo de resposta dispara. Os pedidos que esperam demais estouram o tempo e viram erro.',
      ],
      callout: { kind: 'alerta', text: 'Servidor a 70–80% de CPU já está perto do limite. Não espere os 100% para agir.' },
      changes: ['+ 7.700 pessoas a mais', '~ Fila de pedidos dentro do servidor', '− Pedidos que esperaram demais viram erro'],
      metrics: { usuarios: 8000, p95: 2400, cpu: 98, erros: 7 },
      scene: scene({
        nodes: { users: fans('8 mil agora', { tone: 'warn' }), srv: server(470, 200, 'Servidor', { sub: 'app + banco', load: 0.98, hot: true, tone: 'danger', badge: 'fila' }) },
        links: { u: link('users', 'srv', { label: '2,4 s para responder' }) },
        flows: [flow('u', { n: 6, dur: 1.2 }), flow('u', { back: true, tone: 'danger', n: 1, dur: 3 })],
      }),
    },
    {
      short: 'Vertical',
      chapter: 'tecnica',
      title: 'Escalar na vertical: uma máquina maior',
      body: [
        'O primeiro passo costuma ser o mais simples: trocar a máquina por uma maior. Mais núcleos, mais memória, disco mais rápido. É a <span class="term">escala vertical</span>.',
        'Nada muda no código, e a equipe resolve isso numa tarde. Com quatro vezes mais CPU, a fila some e o site volta a responder rápido.',
      ],
      callout: { kind: 'dica', text: 'Comece por aqui. Uma máquina grande bem usada leva longe, e é bem mais simples de operar do que várias.' },
      changes: ['~ 8 vCPU → 32 vCPU', '~ 16 GB → 64 GB de memória'],
      metrics: { usuarios: 8000, p95: 180, cpu: 45, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), srv: server(470, 200, 'Servidor grande', { sub: '32 vCPU · 64 GB', load: 0.45, tone: 'accent', badge: '4× maior', w: 168, h: 66 }) },
        links: { u: link('users', 'srv') },
        flows: roundTrip('u', { n: 4 }),
      }),
    },
    {
      short: 'Teto',
      chapter: 'tradeoff',
      title: 'O teto da escala vertical',
      body: [
        'Só que a vertical tem limites. O preço cresce mais rápido do que a capacidade: a máquina duas vezes maior costuma custar mais do que o dobro. E existe a maior máquina que dá para comprar; depois dela, acabou.',
        'Pior: continua sendo <b>uma</b> máquina. Uma atualização do sistema, um disco que falha ou um erro de configuração e a loja inteira sai do ar.',
      ],
      callout: { kind: 'insight', text: 'Uma peça cuja falha derruba tudo é um <b>ponto único de falha</b>. Achar e eliminar esses pontos é metade do trabalho de quem projeta sistemas.' },
      changes: ['− Servidor caiu', '− 100% dos pedidos falham'],
      metrics: { usuarios: 8000, p95: null, cpu: 0, erros: 100 },
      scene: scene({
        nodes: { users: fans('8 mil agora', { tone: 'danger' }), srv: server(470, 200, 'Servidor grande', { sub: '32 vCPU · 64 GB', down: true, w: 168, h: 66 }) },
        links: { u: link('users', 'srv', { style: 'fail', label: 'sem resposta' }) },
        flows: [flow('u', { tone: 'danger', n: 3 })],
      }),
    },
    {
      short: 'Horizontal',
      chapter: 'tecnica',
      title: 'Escalar na horizontal: mais máquinas',
      body: [
        'A alternativa é a <span class="term">escala horizontal</span>: em vez de uma máquina enorme, várias máquinas comuns rodando a mesma aplicação. Se uma cair, as outras seguem.',
        'Mas surge uma pergunta. As pessoas acessam <code>ingressos.com.br</code>, um endereço só. Se ele aponta para o servidor A, os outros dois ficam parados, e o A continua sozinho com tudo.',
      ],
      changes: ['+ Servidores B e C', '~ Banco vai para uma máquina própria', '− O endereço ainda leva todo mundo ao A'],
      metrics: { usuarios: 8000, p95: 2100, cpu: 40, erros: 5 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), ...pool({ a: 0.97, b: 0.02, c: 0.02 }, { a: { hot: true, tone: 'danger' }, b: { dim: true }, c: { dim: true } }) },
        links: { ua: link('users', 'a', { label: 'ingressos.com.br' }) },
        flows: [flow('ua', { n: 6, dur: 1.2 })],
      }),
    },
    {
      short: 'Balanceador',
      chapter: 'solucao',
      title: 'Um balanceador na porta',
      body: [
        'Coloca-se um <span class="term">balanceador de carga</span> na frente. Ele vira o único endereço público: recebe cada pedido, escolhe um servidor, repassa e devolve a resposta.',
        'Para quem compra, nada mudou. Por trás, os três servidores dividem o trabalho, e dá para colocar ou tirar máquinas sem ninguém perceber.',
      ],
      callout: { kind: 'insight', text: 'O conjunto de servidores atrás do balanceador é o <b>pool</b>. Nas nuvens, aparece como target group ou backend.' },
      changes: ['+ Balanceador de carga', '~ O endereço aponta para o balanceador', '~ CPU de cada servidor: 97% → 35%'],
      metrics: { usuarios: 8000, p95: 140, cpu: 35, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), lb: lb(300, 200, 'Balanceador', { tone: 'accent' }), ...pool() },
        links: { u: link('users', 'lb'), ...behindLb() },
        flows: [flow('u', { n: 5 }), flow('la', { n: 2 }), flow('lb2', { n: 2 }), flow('lc', { n: 2 })],
      }),
    },
    {
      short: 'Escolha',
      chapter: 'tecnica',
      title: 'Como o balanceador escolhe',
      body: [
        'A regra mais simples é o <span class="term">round robin</span>: A, B, C, A de novo. Funciona bem quando os servidores são iguais e os pedidos custam mais ou menos o mesmo.',
        'Só que o checkout é bem mais pesado do que abrir a página do show. Se o A pegou três checkouts seguidos, mandar mais um para ele só porque “é a vez dele” piora tudo. A regra de <span class="term">menos conexões</span> manda o próximo pedido para quem está com menos pedidos em andamento.',
      ],
      callout: { kind: 'dica', text: 'Na dúvida, “menos conexões” é um bom padrão. Round robin é ótimo quando todo pedido é rápido e parecido.' },
      changes: ['~ Regra: round robin → menos conexões', '~ O A, ocupado com checkouts, recebe menos'],
      metrics: { usuarios: 8000, p95: 125, cpu: 38, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), lb: lb(300, 200, 'Balanceador', { tone: 'accent', badge: 'menos conexões' }), ...pool({ a: 0.75, b: 0.3, c: 0.3 }, { a: { sub: '3 checkouts', tone: 'warn' } }) },
        links: { u: link('users', 'lb'), ...behindLb({ la: { style: 'faint' } }) },
        flows: [flow('u', { n: 5 }), flow('la', { n: 1, dur: 2.4 }), flow('lb2', { n: 3 }), flow('lc', { n: 3 })],
      }),
    },
    {
      short: 'Health check',
      chapter: 'solucao',
      title: 'Health check: tirar quem caiu',
      body: [
        'De poucos em poucos segundos, o balanceador chama um endereço de saúde em cada servidor, como <code>GET /health</code>. Quem não responde, ou responde com erro, algumas vezes seguidas, sai da roda.',
        'O servidor B travou. Em segundos, ele para de receber pedidos e os outros dois absorvem o trabalho. Quando ele voltar a responder, entra de novo sozinho.',
      ],
      callout: { kind: 'alerta', text: 'O health check deve testar o que importa (a app consegue falar com o banco?), mas ser leve. Um /health que faz consultas pesadas vira, ele próprio, carga.' },
      changes: ['− Servidor B caiu', '~ Balanceador para de mandar pedidos para ele', '~ A e C: 35% → 52% de CPU'],
      metrics: { usuarios: 8000, p95: 160, cpu: 52, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), lb: lb(300, 200, 'Balanceador', { tone: 'accent' }), ...pool({ a: 0.52, b: 0, c: 0.52 }, { b: { down: true, badge: 'fora da roda' } }) },
        links: { u: link('users', 'lb'), ...behindLb({ lb2: { style: 'fail', label: '/health falhou' } }) },
        flows: [flow('u', { n: 5 }), flow('la', { n: 3 }), flow('lc', { n: 3 })],
      }),
    },
    {
      short: 'Estado',
      chapter: 'insight',
      title: 'O carrinho sumiu: estado fora do servidor',
      body: [
        'Um problema novo aparece. A aplicação guardava o carrinho na memória do servidor. A pessoa escolhe dois ingressos (no A), clica em pagar, e o pedido cai no C, que nunca ouviu falar desse carrinho.',
        'A saída é deixar os servidores <span class="term">sem estado</span>: o que precisa sobreviver entre um pedido e outro (sessão, carrinho) vai para um armazenamento compartilhado, como um Redis. Assim qualquer servidor atende qualquer pedido, e trocar máquinas deixa de ser arriscado.',
      ],
      callout: { kind: 'insight', text: 'A “sessão grudada” (sticky session), que manda sempre a mesma pessoa ao mesmo servidor, até resolve. Mas quando ele cai, a sessão cai junto. Prefira servidores sem estado.' },
      changes: ['+ Armazenamento de sessões', '~ Carrinho sai da memória dos servidores'],
      metrics: { usuarios: 8000, p95: 145, cpu: 36, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora'), lb: lb(300, 200, 'Balanceador', { tone: 'accent' }), ...pool(), store: cache(660, 200, 'Sessões', { sub: 'Redis', tone: 'violet' }) },
        links: { u: link('users', 'lb'), ...behindLb(), sa: link('a', 'store', { style: 'dashed' }), sb: link('b', 'store', { style: 'dashed' }), sc: link('c', 'store', { style: 'dashed' }) },
        flows: [flow('u', { n: 4 }), flow('la', { n: 2 }), flow('lb2', { n: 2 }), flow('lc', { n: 2 }), flow('sc', { tone: 'violet', n: 1, dur: 1.4 })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Do servidor único ao pool',
      body: [
        'Saímos de uma máquina que travava no pico para três servidores atrás de um balanceador, sem estado e com health check. A loja aguenta o pico e sobrevive à queda de uma máquina.',
        `<ul class="takeaways">
          <li>A resposta piora <b>antes</b> dos 100% de CPU: a fila cresce rápido perto do limite.</li>
          <li><b>Vertical</b> é simples e vale como primeiro passo, mas tem teto e é um ponto único de falha.</li>
          <li><b>Horizontal</b> pede um <b>balanceador</b>; a regra de escolha importa quando os pedidos têm custos diferentes.</li>
          <li><b>Health check</b> tira do ar quem caiu, sem intervenção.</li>
          <li>Servidores <b>sem estado</b>: sessão e carrinho moram fora deles.</li>
        </ul>`,
      ],
      check: {
        q: 'O servidor está a 78% de CPU e a resposta piorou muito. Qual é a explicação mais provável?',
        options: ['O servidor está com defeito, porque ainda sobram 22% de CPU', 'Perto do limite, os pedidos começam a esperar uns pelos outros e a fila cresce rápido', 'O balanceador está usando round robin'],
        answer: 1,
        why: 'A espera cresce de forma não linear perto da capacidade: cada pedido a mais espera atrás de todos os outros. Por isso se age bem antes dos 100%.',
      },
      callout: { kind: 'proxima', text: 'Os servidores dão conta, mas todos ainda perguntam as mesmas coisas ao banco. A seguir: <b>cache</b>.' },
      metrics: { usuarios: 8000, p95: 145, cpu: 36, erros: 0 },
      scene: scene({
        nodes: { users: fans('8 mil agora', { tone: 'ok' }), lb: lb(300, 200, 'Balanceador', { tone: 'accent' }), ...pool(), store: cache(660, 200, 'Sessões', { sub: 'Redis', tone: 'violet' }) },
        links: { u: link('users', 'lb'), ...behindLb(), sa: link('a', 'store', { style: 'dashed' }), sb: link('b', 'store', { style: 'dashed' }), sc: link('c', 'store', { style: 'dashed' }) },
        flows: [flow('u', { n: 4 }), flow('la', { n: 2 }), flow('lb2', { n: 2 }), flow('lc', { n: 2 })],
      }),
    },
  ],
};
