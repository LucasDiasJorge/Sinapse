import { db, flow, link, queue, scene, server, user, worker } from '../kit.js';

const buyers = (extra = {}) => user(90, 200, 'Compradores', { sub: 'pagamento aprovado', ...extra });
const api = (extra = {}) => server(280, 200, 'API', { ...extra });
const mq = (extra = {}) => queue(470, 200, 'Fila', { sub: 'ingressos a emitir', tone: 'violet', ...extra });
const workers = (extra = {}) => ({
  w1: worker(660, 90, 'Worker 1', { load: 0.6, ...extra.w1 }),
  w2: worker(660, 200, 'Worker 2', { load: 0.6, ...extra.w2 }),
  w3: worker(660, 310, 'Worker 3', { load: 0.6, ...extra.w3 }),
});
const pulls = (extra = {}) => ({
  p1: link('mq', 'w1', extra.p1),
  p2: link('mq', 'w2', extra.p2),
  p3: link('mq', 'w3', extra.p3),
});
const base = (extra = {}) => ({ buyers: buyers(extra.buyers), api: api(extra.api), mq: mq(extra.mq), ...workers(extra) });
const baseLinks = (extra = {}) => ({ u: link('buyers', 'api', extra.u), e: link('api', 'mq', { label: 'publica', ...extra.e }), ...pulls(extra) });
const busy = () => [flow('u', { n: 4 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('e', { tone: 'violet', n: 3 }), flow('p1', { tone: 'violet', n: 1 }), flow('p2', { tone: 'violet', n: 1 }), flow('p3', { tone: 'violet', n: 1 })];

export default {
  id: 'filas',
  title: 'Filas: responder agora, trabalhar depois',
  summary: 'Nem todo trabalho precisa acontecer enquanto a pessoa espera. Uma fila no meio, sem perder nem repetir tarefas.',
  minutes: 13,
  level: 'iniciante',
  metrics: [
    { key: 'resposta', label: 'Resposta ao comprador', unit: 'ms', better: 'low' },
    { key: 'fila', label: 'Tarefas na fila', unit: '', better: 'low' },
    { key: 'perdidas', label: 'Tarefas perdidas', unit: '', better: 'low' },
  ],
  goals: [
    { text: 'Separar o que precisa de resposta agora do que pode esperar', step: 2 },
    { text: 'Como a fila absorve picos', step: 3 },
    { text: 'Confirmação (ack): por que nenhuma tarefa se perde', step: 5 },
    { text: 'Idempotência: aguentar a mesma tarefa duas vezes', step: 6 },
    { text: 'Mensagens venenosas e a fila de mensagens mortas', step: 7 },
  ],
  projects: [
    { title: 'Ingressos sem espera', what: 'Uma venda de ingressos que responde na hora e gera os PDFs depois, com o andamento na tela.', steps: ['Faça a compra lenta, com tudo junto', 'Passe o PDF para um worker', 'Mostre quando cada ingresso fica pronto'], done: 'A compra responde em menos de 200 ms, mesmo com cem de uma vez.', hours: 5, terms: ['resposta', 'espera', 'pico', 'worker'] },
    { title: 'Mensagem que não se perde', what: 'Derrube o worker no meio do trabalho, de propósito, e prove que nada some e nada se repete.', steps: ['Publique mil tarefas', 'Derrube o worker três vezes', 'Ignore as que já foram feitas'], done: 'Mil tarefas, mil resultados.', hours: 4, terms: ['confirma', 'ack', 'duplicad', 'idempot', 'perd'] },
  ],
  steps: [
    {
      short: 'Tudo junto',
      chapter: 'contexto',
      title: 'Pagou, agora espere',
      body: [
        'Quando o pagamento é aprovado, a API faz tudo de uma vez: grava o pedido, gera o PDF de cada ingresso com QR code, manda o e-mail e atualiza o painel da produtora.',
        'Gravar o pedido leva 30 ms. O resto leva uns <b>6 segundos</b>, e a pessoa fica olhando um botão girando.',
      ],
      metrics: { resposta: 6000, fila: null, perdidas: 0 },
      scene: scene({
        nodes: { buyers: buyers(), api: api({ load: 0.7, sub: 'grava + PDF + e-mail', w: 196 }), db: db(520, 200, 'Banco') },
        links: { u: link('buyers', 'api', { label: '6 s esperando' }), d: link('api', 'db') },
        flows: [flow('u', { n: 3, dur: 3 }), flow('d', { n: 2 })],
      }),
    },
    {
      short: 'Pico',
      chapter: 'problema',
      title: 'No pico, todo mundo espera junto',
      body: [
        'Na abertura das vendas, milhares de pagamentos são aprovados por minuto. Cada um prende uma conexão da API por 6 segundos. As conexões acabam, novos pedidos esperam ou recebem erro.',
        'E se o serviço de e-mail estiver lento, a compra inteira fica lenta, ou falha, por causa de algo que o comprador nem precisava esperar.',
      ],
      changes: ['− Conexões da API esgotadas', '− E-mail lento derruba a compra'],
      metrics: { resposta: 14000, fila: null, perdidas: 0 },
      scene: scene({
        nodes: { buyers: buyers({ sub: 'pico de compras', tone: 'warn' }), api: api({ load: 1, hot: true, tone: 'danger', sub: 'grava + PDF + e-mail', w: 196 }), db: db(520, 200, 'Banco') },
        links: { u: link('buyers', 'api', { label: 'esgotou' }), d: link('api', 'db') },
        flows: [flow('u', { n: 7, dur: 1 }), flow('u', { back: true, tone: 'danger', n: 1, dur: 3 }), flow('d', { n: 2 })],
      }),
    },
    {
      short: 'Fila',
      chapter: 'tecnica',
      title: 'Uma fila no meio',
      body: [
        'A API faz só o essencial: grava o pedido e publica uma mensagem numa <span class="term">fila</span>, como “emitir ingressos do pedido 9812”. Responde na hora: “compra confirmada, seus ingressos chegam por e-mail”.',
        'Do outro lado, <span class="term">workers</span> tiram mensagens da fila, uma por vez, e fazem o trabalho pesado no ritmo deles. O comprador espera 80 ms em vez de 6 segundos.',
      ],
      callout: { kind: 'insight', text: 'A fila separa quem <b>pede</b> de quem <b>faz</b>: cada lado tem a própria velocidade e pode cair sem derrubar o outro.' },
      changes: ['+ Fila (RabbitMQ, SQS…)', '+ 3 workers', '~ A API responde depois de gravar e publicar'],
      metrics: { resposta: 80, fila: 40, perdidas: 0 },
      scene: scene({ nodes: base(), links: baseLinks(), flows: busy() }),
    },
    {
      short: 'Amortecer',
      chapter: 'insight',
      title: 'A fila absorve o pico',
      body: [
        'Às 10h chegam 3 mil compras por minuto, e os workers dão conta de 1.000. A fila cresce: <b>8 mil tarefas</b> esperando. Ninguém recebe erro; os ingressos só chegam alguns minutos depois.',
        'Passado o pico, a fila esvazia. E o tamanho dela vira o melhor sinal para escalar: fila crescendo há minutos → sobe mais workers.',
      ],
      callout: { kind: 'dica', text: 'Monitore a <b>idade da mensagem mais antiga</b>, não só o tamanho da fila. É ela que diz quanto o comprador espera pelo e-mail.' },
      changes: ['~ Fila: 40 → 8.000 tarefas', '+ Workers 4 a 6 (autoescala pela fila)'],
      metrics: { resposta: 85, fila: 8000, perdidas: 0 },
      scene: scene({
        nodes: base({ mq: { load: 0.9, badge: '8 mil esperando', tone: 'warn' }, w1: { load: 0.95 }, w2: { load: 0.95 }, w3: { load: 0.95, badge: '+3 subindo' } }),
        links: baseLinks(),
        flows: [flow('u', { n: 7, dur: 1 }), flow('u', { back: true, tone: 'ok', n: 5, dur: 1 }), flow('e', { tone: 'violet', n: 7, dur: 1 }), flow('p1', { tone: 'violet', n: 2 }), flow('p2', { tone: 'violet', n: 2 }), flow('p3', { tone: 'violet', n: 2 })],
      }),
    },
    {
      short: 'Queda',
      chapter: 'problema',
      title: 'O worker morreu no meio',
      body: [
        'O worker 2 pegou a tarefa do pedido 9812, começou a gerar os PDFs e a máquina foi reiniciada. Se a fila apagou a mensagem no momento em que a entregou, esses ingressos <b>nunca</b> vão ser emitidos, e ninguém vai saber.',
        'Máquinas caem, são substituídas e reiniciadas o tempo todo. A fila precisa partir do princípio de que isso vai acontecer.',
      ],
      callout: { kind: 'alerta', text: 'Entregar uma tarefa não é o mesmo que terminá-la.' },
      changes: ['− Worker 2 caiu', '− Tarefa 9812 sumiu'],
      metrics: { resposta: 80, fila: 120, perdidas: 1 },
      scene: scene({
        nodes: base({ w2: { down: true, badge: 'pedido 9812' } }),
        links: baseLinks({ p2: { style: 'fail' } }),
        flows: [flow('u', { n: 3 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('e', { tone: 'violet', n: 3 }), flow('p1', { tone: 'violet', n: 2 }), flow('p3', { tone: 'violet', n: 2 })],
      }),
    },
    {
      short: 'Ack',
      chapter: 'solucao',
      title: 'Confirmar só no fim',
      body: [
        'A fila não apaga a mensagem ao entregar: ela fica <b>invisível</b> por um tempo (visibility timeout no SQS, mensagem sem ack no RabbitMQ). O worker só manda o <span class="term">ack</span>, “terminei, pode apagar”, depois de enviar o e-mail.',
        'Se o ack não chega a tempo, porque o worker caiu, a mensagem reaparece e outro worker a pega. Nenhuma tarefa se perde.',
      ],
      callout: { kind: 'insight', text: 'O efeito colateral: se o worker caiu <i>depois</i> de mandar o e-mail e <i>antes</i> do ack, a tarefa roda de novo. Isso é entrega <b>pelo menos uma vez</b> (at-least-once).' },
      changes: ['+ Ack depois do trabalho', '~ Mensagem sem ack volta para a fila em 60 s', '~ Pedido 9812 refeito pelo worker 3'],
      metrics: { resposta: 80, fila: 120, perdidas: 0 },
      scene: scene({
        nodes: base({ w2: { down: true }, w3: { badge: 'refez o 9812', tone: 'ok' } }),
        links: baseLinks({ p2: { style: 'fail' }, p3: { label: 'ack' } }),
        flows: [flow('u', { n: 3 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('e', { tone: 'violet', n: 3 }), flow('p1', { tone: 'violet', n: 2 }), flow('p3', { tone: 'violet', n: 2 }), flow('p3', { back: true, tone: 'ok', n: 1 })],
      }),
    },
    {
      short: 'Idempotência',
      chapter: 'tecnica',
      title: 'Aguentar a mesma tarefa duas vezes',
      body: [
        'Com entrega pelo menos uma vez, o comprador pode receber dois e-mails, ou pior, dois ingressos com QR codes diferentes. A saída é tornar o worker <span class="term">idempotente</span>: fazer a tarefa duas vezes deixa o mundo igual a fazer uma.',
        `<pre><code>se já existe emissao(pedido = 9812):
    ack e termina           # já foi feito
emite os ingressos e grava emissao(9812)
envia o e-mail
ack</code></pre>`,
        'A chave (o id do pedido) e uma restrição de unicidade no banco garantem que só uma emissão vale, mesmo com dois workers ao mesmo tempo.',
      ],
      changes: ['+ Tabela de emissões, com o pedido como chave única', '~ Repetição detectada e ignorada'],
      metrics: { resposta: 80, fila: 100, perdidas: 0 },
      scene: scene({
        nodes: { ...base(), done: db(470, 340, 'Emissões', { sub: 'pedido único', tone: 'accent' }) },
        links: { ...baseLinks(), k3: link('w3', 'done', { style: 'dashed', label: 'já existe?' }) },
        flows: [...busy(), flow('k3', { tone: 'accent', n: 1, dur: 1.6 })],
      }),
    },
    {
      short: 'DLQ',
      chapter: 'tecnica',
      title: 'Mensagens venenosas',
      body: [
        'Um pedido tem um nome com caracteres que quebram o gerador de PDF. O worker falha, a mensagem volta, outro worker falha, ela volta… Para sempre, ocupando workers e atrasando os outros.',
        'Por isso: cada nova tentativa espera mais (1 s, 4 s, 16 s…) e, depois de N falhas, a mensagem vai para uma <span class="term">fila de mensagens mortas</span> (DLQ). Lá ela espera alguém olhar, sem atrapalhar ninguém.',
      ],
      callout: { kind: 'dica', text: 'Alerte quando algo chegar na DLQ. Uma DLQ que ninguém olha é só um lugar mais organizado para perder tarefas.' },
      changes: ['+ Fila de mensagens mortas (DLQ)', '~ Até 5 tentativas, com espera crescente'],
      metrics: { resposta: 80, fila: 100, perdidas: 0 },
      scene: scene({
        nodes: { ...base({ w3: { tone: 'warn', badge: 'falhou 5×' } }), dlq: queue(470, 340, 'DLQ', { sub: 'para alguém olhar', tone: 'danger' }) },
        links: { ...baseLinks(), x: link('w3', 'dlq', { label: 'desiste', style: 'dashed' }) },
        flows: [flow('u', { n: 3 }), flow('u', { back: true, tone: 'ok', n: 3 }), flow('e', { tone: 'violet', n: 3 }), flow('p1', { tone: 'violet', n: 1 }), flow('p2', { tone: 'violet', n: 1 }), flow('x', { tone: 'danger', n: 1, dur: 2 })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Responder agora, trabalhar depois',
      body: [
        'A compra responde em 80 ms em vez de 6 s, o pico vira uma fila que esvazia sozinha, e nenhuma tarefa se perde ou se repete.',
        `<ul class="takeaways">
          <li>Responda só com o essencial; o resto vai para uma <b>fila</b>.</li>
          <li>A fila <b>amortece picos</b>; escale os workers pela idade das mensagens.</li>
          <li><b>Ack</b> só depois de terminar: nada se perde, mas tarefas podem repetir.</li>
          <li>Workers <b>idempotentes</b> tornam a repetição inofensiva.</li>
          <li>Tentativas com espera crescente e <b>DLQ</b> para as que nunca vão dar certo.</li>
        </ul>`,
      ],
      check: {
        q: 'O worker mandou o e-mail e caiu antes do ack. O que acontece?',
        options: ['A tarefa se perde', 'A mensagem volta para a fila e outro worker repete a tarefa', 'A fila percebe que o e-mail foi enviado e apaga a mensagem'],
        answer: 1,
        why: 'Sem ack, a fila não sabe que terminou. Ela entrega de novo: por isso o worker precisa ser idempotente.',
      },
      callout: { kind: 'proxima', text: 'E quando o serviço que você chama fica lento? Na próxima aula: <b>timeouts, retentativas e disjuntor</b>.' },
      metrics: { resposta: 80, fila: 40, perdidas: 0 },
      scene: scene({ nodes: base({ buyers: { tone: 'ok' } }), links: baseLinks(), flows: busy() }),
    },
  ],
};
