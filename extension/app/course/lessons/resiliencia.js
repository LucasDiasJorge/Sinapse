import { flow, link, queue, scene, server, service, user } from '../kit.js';

const buyers = (extra = {}) => user(90, 200, 'Compradores', { sub: 'no checkout', ...extra });
const checkout = (extra = {}) => server(320, 200, 'Checkout', { load: 0.3, ...extra });
const pay = (extra = {}) => service(600, 200, 'Pagamentos', { sub: 'serviço do parceiro', w: 168, ...extra });
const base = (extra = {}) => ({ buyers: buyers(extra.buyers), co: checkout(extra.co), pay: pay(extra.pay) });
const links = (extra = {}) => ({ u: link('buyers', 'co', extra.u), c: link('co', 'pay', extra.c) });

export default {
  id: 'resiliencia',
  title: 'Timeouts, retentativas e disjuntor',
  summary: 'Chamar um serviço que está sofrendo sem afundar junto: desistir a tempo, tentar de novo com cuidado e saber a hora de parar.',
  minutes: 12,
  level: 'intermediario',
  metrics: [
    { key: 'p99', label: 'Resposta (p99)', unit: 'ms', better: 'low' },
    { key: 'ocupadas', label: 'Conexões ocupadas', unit: '%', better: 'low' },
    { key: 'erros', label: 'Erros no checkout', unit: '%', better: 'low' },
  ],
  goals: [
    { text: 'Como um parceiro lento derruba quem o chama', step: 1 },
    { text: 'Timeout: escolher quanto esperar', step: 2 },
    { text: 'Retentativas que não viram avalanche', step: 4 },
    { text: 'Disjuntor: parar de bater em quem está caído', step: 5 },
    { text: 'O que é seguro repetir', step: 7 },
  ],
  projects: [
    { title: 'Serviço que falha bem', what: 'Uma tela que depende de três serviços instáveis e continua útil quando qualquer um deles cai.', steps: ['Faça três serviços que falham às vezes', 'Ponha limite de tempo e um plano B em cada um', 'Derrube um por vez e olhe a tela'], done: 'Nenhuma queda deixa a tela em branco.', hours: 4, terms: ['timeout', 'fallback', 'degrada', 'cai'] },
    { title: 'Disjuntor com luzinha', what: 'Um circuit breaker escrito por você, com um painel que mostra quando ele abre, testa e fecha.', steps: ['Conte as falhas seguidas e abra o circuito', 'Deixe passar um teste depois de um tempo', 'Mostre o estado num painel'], done: 'O painel abre, testa e fecha sozinho quando o serviço cai e volta.', hours: 4, terms: ['circuit', 'disjuntor', 'retry', 'tentativa', 'backoff'] },
  ],
  steps: [
    {
      short: 'Normal',
      chapter: 'contexto',
      title: 'O checkout chama o parceiro',
      body: [
        'Para cobrar, o checkout chama a API de pagamentos de um parceiro. Num dia normal ela responde em 120 ms e quase nunca falha.',
        'O checkout tem um conjunto fixo de conexões (threads, workers) para atender as pessoas. Cada chamada ao parceiro ocupa uma delas até a resposta chegar.',
      ],
      metrics: { p99: 300, ocupadas: 20, erros: 0 },
      scene: scene({
        nodes: base(),
        links: links({ c: { label: '120 ms' } }),
        flows: [flow('u', { n: 3 }), flow('c', { n: 3 }), flow('c', { back: true, tone: 'ok', n: 3 })],
      }),
    },
    {
      short: 'Lentidão',
      chapter: 'problema',
      title: 'O parceiro ficou lento',
      body: [
        'Numa sexta à noite, o parceiro passa a levar <b>30 segundos</b> para responder. O checkout, sem limite de espera, fica pendurado: cada compra prende uma conexão por 30 s.',
        'Em menos de um minuto, todas as conexões estão esperando o parceiro. O checkout para de responder, inclusive para quem só queria ver o carrinho. A lentidão de um serviço virou a queda de outro: uma <span class="term">falha em cascata</span>.',
      ],
      callout: { kind: 'insight', text: 'Um serviço lento é mais perigoso do que um serviço fora do ar: o que caiu responde erro na hora; o lento prende os seus recursos.' },
      changes: ['~ Pagamentos: 120 ms → 30 s', '− Todas as conexões do checkout presas', '− Checkout fora do ar'],
      metrics: { p99: 30000, ocupadas: 100, erros: 64 },
      scene: scene({
        nodes: base({ co: { load: 1, hot: true, tone: 'danger', badge: 'sem conexões livres' }, pay: { tone: 'warn', badge: '30 s', load: 0.95 } }),
        links: links({ c: { label: 'esperando…' } }),
        flows: [flow('u', { n: 6, dur: 1 }), flow('u', { back: true, tone: 'danger', n: 2 }), flow('c', { n: 6, dur: 6 })],
      }),
    },
    {
      short: 'Timeout',
      chapter: 'tecnica',
      title: 'Timeout: desistir a tempo',
      body: [
        'Toda chamada pela rede precisa de um <span class="term">timeout</span>. O parceiro costuma responder em até 400 ms no p99; acima de <b>1 segundo</b> não vale mais esperar.',
        'Com o limite, cada conexão fica presa no máximo 1 s. A compra falha com uma mensagem clara (“tente de novo em instantes”), mas o resto do checkout continua de pé.',
      ],
      callout: { kind: 'dica', text: 'Escolha o timeout a partir do p99 real do serviço, com folga. E lembre: o timeout de quem chama precisa ser menor do que o de quem está esperando por ele.' },
      changes: ['+ Timeout de 1 s na chamada ao parceiro', '~ Conexões ocupadas: 100% → 45%'],
      metrics: { p99: 1100, ocupadas: 45, erros: 30 },
      scene: scene({
        nodes: base({ co: { load: 0.45, badge: 'timeout 1 s' }, pay: { tone: 'warn', badge: '30 s', load: 0.95 } }),
        links: links({ c: { label: 'desiste em 1 s' } }),
        flows: [flow('u', { n: 4 }), flow('u', { back: true, tone: 'warn', n: 2 }), flow('c', { n: 3 }), flow('c', { back: true, tone: 'danger', n: 1 })],
      }),
    },
    {
      short: 'Avalanche',
      chapter: 'problema',
      title: 'Tentar de novo… todos ao mesmo tempo',
      body: [
        'Para diminuir os erros, alguém adiciona “se der timeout, tente mais 3 vezes, na hora”. Cada compra agora vira até <b>quatro</b> chamadas ao parceiro, que já estava sofrendo.',
        'E todas as retentativas saem no mesmo ritmo, em ondas sincronizadas. O parceiro, que talvez se recuperasse sozinho, recebe o quádruplo da carga e não levanta mais.',
      ],
      callout: { kind: 'alerta', text: 'Retentativa imediata e ilimitada transforma uma lentidão em um ataque contra o próprio parceiro.' },
      changes: ['+ 3 retentativas imediatas', '− Carga no parceiro ×4'],
      metrics: { p99: 4200, ocupadas: 95, erros: 70 },
      scene: scene({
        nodes: base({ co: { load: 0.95, hot: true, tone: 'warn', badge: '×4 chamadas' }, pay: { tone: 'danger', hot: true, load: 1, badge: 'sobrecarregado' } }),
        links: links({ c: { label: 'tenta, tenta, tenta' } }),
        flows: [flow('u', { n: 4 }), flow('c', { n: 10, tone: 'danger', dur: 0.8 })],
      }),
    },
    {
      short: 'Backoff',
      chapter: 'solucao',
      title: 'Esperar mais a cada tentativa, com sorteio',
      body: [
        'Retentativa boa tem três regras:',
        `<ul>
          <li><b>Poucas</b>: duas, talvez três.</li>
          <li><b>Espera crescente</b> (backoff exponencial): 200 ms, 400 ms, 800 ms… dando tempo ao parceiro.</li>
          <li><b>Com sorteio</b> (jitter): cada cliente espera um tempo aleatório até o limite, para que as tentativas não cheguem em ondas.</li>
        </ul>`,
        '<pre><code>espera = aleatorio(0, min(2 s, 200 ms × 2^tentativa))</code></pre>',
      ],
      changes: ['~ Retentativas: 3 imediatas → 2 com backoff e jitter', '~ Carga extra no parceiro: ×4 → ×1,2'],
      metrics: { p99: 1900, ocupadas: 50, erros: 22 },
      scene: scene({
        nodes: base({ co: { load: 0.5, badge: 'backoff + jitter' }, pay: { tone: 'warn', load: 0.7 } }),
        links: links(),
        flows: [flow('u', { n: 4 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('c', { n: 3, dur: 2 }), flow('c', { back: true, tone: 'ok', n: 2 })],
      }),
    },
    {
      short: 'Disjuntor',
      chapter: 'tecnica',
      title: 'Disjuntor: parar de bater em quem caiu',
      body: [
        'Quando quase toda chamada falha, nem vale a pena tentar. O <span class="term">disjuntor</span> (circuit breaker) acompanha as falhas e tem três estados:',
        `<ul>
          <li><b>Fechado</b>: tudo normal, as chamadas passam.</li>
          <li><b>Aberto</b>: falhas demais (por exemplo, 50% em 10 s). As chamadas falham <i>na hora</i>, sem ir ao parceiro.</li>
          <li><b>Meio-aberto</b>: depois de um tempo, deixa passar algumas chamadas de teste. Se derem certo, fecha; se não, abre de novo.</li>
        </ul>`,
        'O checkout para de gastar conexões com um parceiro caído, e o parceiro ganha o silêncio que precisa para se recuperar.',
      ],
      changes: ['+ Disjuntor na chamada ao parceiro', '~ Estado: aberto', '~ Falha em 1 ms, sem chamar o parceiro'],
      metrics: { p99: 40, ocupadas: 15, erros: 100 },
      scene: scene({
        nodes: base({ co: { load: 0.15, badge: 'disjuntor aberto', tone: 'warn' }, pay: { tone: 'warn', load: 0.2, dim: true, sub: 'se recuperando' } }),
        links: links({ c: { style: 'fail', label: 'aberto: nem tenta' } }),
        flows: [flow('u', { n: 4 }), flow('u', { back: true, tone: 'warn', n: 4 })],
      }),
    },
    {
      short: 'Plano B',
      chapter: 'solucao',
      title: 'Degradar com elegância',
      body: [
        'Falhar rápido é melhor do que travar, mas o ideal é nem falhar. Com o disjuntor aberto, o checkout pode <b>aceitar o pedido</b> e colocar a cobrança numa fila, avisando: “estamos confirmando seu pagamento, você recebe a confirmação por e-mail”.',
        'Outros exemplos do mesmo princípio: mostrar recomendações de ontem quando o serviço de recomendações cai, ou esconder o frete estimado em vez de quebrar a página.',
      ],
      callout: { kind: 'insight', text: 'Para cada dependência, pergunte: se ela cair, o que a pessoa ainda consegue fazer? A resposta raramente é “nada”.' },
      changes: ['+ Fila de cobranças pendentes', '~ Compra aceita; cobrança quando o parceiro voltar', '~ Erros: 100% → 0%'],
      metrics: { p99: 90, ocupadas: 15, erros: 0 },
      scene: scene({
        nodes: { ...base({ co: { load: 0.2, badge: 'disjuntor aberto', tone: 'ok' }, pay: { tone: 'warn', load: 0.2, dim: true, sub: 'se recuperando' } }), q: queue(600, 340, 'Cobranças pendentes', { tone: 'violet', w: 196 }) },
        links: { ...links({ c: { style: 'fail' } }), f: link('co', 'q', { label: 'cobra depois' }), later: link('q', 'pay', { style: 'dashed' }) },
        flows: [flow('u', { n: 4 }), flow('u', { back: true, tone: 'ok', n: 4 }), flow('f', { tone: 'violet', n: 2 })],
      }),
    },
    {
      short: 'Seguro repetir',
      chapter: 'insight',
      title: 'Só repita o que é seguro repetir',
      body: [
        'Uma cobrança que deu timeout pode ter sido feita: o parceiro cobrou e a resposta se perdeu no caminho. Repetir às cegas pode cobrar duas vezes.',
        'A saída é a <span class="term">chave de idempotência</span>: o checkout gera um id único por tentativa de compra e manda em todas as repetições. O parceiro guarda o resultado por chave e, se a mesma chave chegar de novo, devolve a resposta anterior em vez de cobrar de novo.',
        '<pre><code>POST /cobrancas\nIdempotency-Key: compra-9812-7f3a\n{ "valor": 220.00, ... }</code></pre>',
      ],
      callout: { kind: 'alerta', text: 'GET e PUT costumam ser seguros para repetir. POST que cria ou cobra, só com chave de idempotência.' },
      metrics: { p99: 300, ocupadas: 20, erros: 0 },
      scene: scene({
        nodes: base({ pay: { tone: 'ok', badge: 'já vi esta chave' } }),
        links: links({ c: { label: 'Idempotency-Key' } }),
        flows: [flow('u', { n: 3 }), flow('c', { n: 2 }), flow('c', { back: true, tone: 'ok', n: 2 })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Falhar pequeno, falhar rápido',
      body: [
        'O parceiro ainda vai ficar lento de vez em quando. Agora, quando isso acontecer, o checkout continua de pé, as compras continuam entrando e ninguém é cobrado duas vezes.',
        `<ul class="takeaways">
          <li>Dependência <b>lenta</b> derruba quem chama: toda chamada pela rede tem <b>timeout</b>.</li>
          <li>Retentativas: <b>poucas</b>, com <b>backoff exponencial</b> e <b>jitter</b>.</li>
          <li>O <b>disjuntor</b> falha rápido quando o outro lado caiu e o deixa se recuperar.</li>
          <li><b>Degrade</b>: o que a pessoa ainda pode fazer sem aquela dependência?</li>
          <li>Repita só o que é <b>idempotente</b>; para o resto, chave de idempotência.</li>
        </ul>`,
      ],
      check: {
        q: 'Mil clientes recebem erro ao mesmo tempo. Qual estratégia de retentativa é mais gentil com o servidor?',
        options: ['Todos tentam de novo depois de exatamente 1 segundo', 'Cada um espera um tempo aleatório que cresce a cada tentativa', 'Todos tentam de novo imediatamente, até 5 vezes'],
        answer: 1,
        why: 'O backoff dá tempo ao servidor; o jitter espalha as tentativas, para que elas não cheguem em ondas sincronizadas.',
      },
      callout: { kind: 'proxima', text: 'Escolha outra trilha, ou crie uma aula a partir de um dos seus estudos: o Claude Code escreve, e ela aparece aqui.' },
      metrics: { p99: 300, ocupadas: 20, erros: 0 },
      scene: scene({
        nodes: base({ buyers: { tone: 'ok' }, co: { badge: 'timeout · retry · disjuntor', tone: 'ok', w: 168 } }),
        links: links(),
        flows: [flow('u', { n: 3 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('c', { n: 3 }), flow('c', { back: true, tone: 'ok', n: 3 })],
      }),
    },
  ],
};
