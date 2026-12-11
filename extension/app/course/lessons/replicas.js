import { db, flow, link, scene, server } from '../kit.js';

const app = (extra = {}) => server(110, 200, 'Aplicação', { sub: '90% leituras', ...extra });
const primary = (extra = {}) => db(440, 80, 'Primário', { sub: 'leituras e escritas', ...extra });
const r1 = (extra = {}) => db(440, 200, 'Réplica 1', { sub: 'só leitura', tone: 'violet', ...extra });
const r2 = (extra = {}) => db(440, 320, 'Réplica 2', { sub: 'só leitura', tone: 'violet', ...extra });
const replication = (extra = {}) => ({
  l1: link('p', 'r1', { bend: 70, style: 'dashed', label: 'log', ...extra.l1 }),
  l2: link('p', 'r2', { bend: 150, style: 'dashed', ...extra.l2 }),
});
const reads = (extra = {}) => ({
  w: link('app', 'p', { label: 'escritas', ...extra.w }),
  q1: link('app', 'r1', { label: 'leituras', ...extra.q1 }),
  q2: link('app', 'r2', extra.q2),
});
const logFlows = (extra = {}) => [flow('l1', { tone: 'violet', n: 2, ...extra }), flow('l2', { tone: 'violet', n: 2, ...extra })];

export default {
  id: 'replicas',
  title: 'Réplicas: mais leituras e um plano B',
  summary: 'Cópias do banco em outras máquinas: dividem as leituras e assumem quando o principal cai, com atrasos que a aplicação precisa entender.',
  minutes: 12,
  level: 'intermediario',
  metrics: [
    { key: 'primario', label: 'CPU do primário', unit: '%', better: 'low' },
    { key: 'atraso', label: 'Atraso das réplicas', unit: 'ms', better: 'low' },
    { key: 'escrita', label: 'Tempo de uma escrita', unit: 'ms', better: 'low' },
  ],
  goals: [
    { text: 'Primário e réplicas: quem recebe o quê', step: 1 },
    { text: '“Escrevi e não vi”: o atraso da replicação', step: 3 },
    { text: 'Replicação síncrona x assíncrona', step: 5 },
    { text: 'Failover: promover uma réplica sem perder a cabeça', step: 7 },
  ],
  projects: [
    { title: 'Leitura atrasada', what: 'Um banco e a cópia dele, com a cópia atrasada de propósito, para ver o comentário recém-publicado sumir.', steps: ['Suba um Postgres com uma réplica', 'Atrase a réplica em cinco segundos', 'Leia do principal logo depois de escrever'], done: 'Quem escreve sempre vê o que escreveu.', hours: 5, terms: ['réplica', 'atraso', 'leitura', 'lag'] },
    { title: 'Troca de líder ao vivo', what: 'Derrube o banco principal durante as gravações e meça o que se perdeu e quanto tempo ficou fora.', steps: ['Grave uma linha por segundo', 'Derrube o principal e promova a réplica', 'Conte as linhas que faltam'], done: 'Você sabe quantos segundos e quantas linhas uma queda custa.', hours: 6, terms: ['failover', 'líder', 'queda', 'promov', 'síncron'] },
  ],
  steps: [
    {
      short: 'Hoje',
      chapter: 'contexto',
      title: 'Um banco para tudo',
      body: [
        'Mesmo com cache e índices, o banco da loja continua com muito trabalho: nove em cada dez consultas são leituras (shows, pedidos, perfis) e todas vão para a mesma máquina.',
        'Ele está a 85% de CPU. E, como no começo da aula sobre escala, continua sendo uma máquina só: se ela cair, ninguém compra nada.',
      ],
      metrics: { primario: 85, atraso: null, escrita: 4 },
      scene: scene({
        nodes: { app: app(), p: primary({ load: 0.85, tone: 'warn' }) },
        links: { w: link('app', 'p', { label: 'tudo' }) },
        flows: [flow('w', { n: 6 })],
      }),
    },
    {
      short: 'Réplicas',
      chapter: 'tecnica',
      title: 'Um primário, várias cópias',
      body: [
        'Na <span class="term">replicação</span>, um banco é o <b>primário</b>: só ele aceita escritas. Cada alteração vai para um registro (o log, como o WAL do PostgreSQL ou o binlog do MySQL), e as <b>réplicas</b> leem esse log e aplicam as mesmas mudanças, em ordem.',
        'As réplicas ficam com uma cópia quase idêntica dos dados e podem responder leituras. A aplicação passa a ter dois endereços: um para escrever, outro para ler.',
      ],
      changes: ['+ Réplicas 1 e 2', '+ Log de replicação, do primário para as réplicas'],
      metrics: { primario: 85, atraso: 20, escrita: 4 },
      scene: scene({
        nodes: { app: app(), p: primary({ load: 0.85 }), r1: r1({ load: 0.05 }), r2: r2({ load: 0.05 }) },
        links: { w: link('app', 'p', { label: 'tudo' }), ...replication() },
        flows: [flow('w', { n: 5 }), ...logFlows()],
      }),
    },
    {
      short: 'Dividir',
      chapter: 'solucao',
      title: 'Leituras para as réplicas',
      body: [
        'Escritas continuam no primário; leituras vão para as réplicas, divididas entre elas. O primário cai de 85% para 30% de CPU, e cada réplica fica perto dos 35%.',
        'Precisa de mais leitura? Coloca mais uma réplica. Esse é o caminho natural de sistemas que leem muito mais do que escrevem, como quase toda aplicação web.',
      ],
      callout: { kind: 'dica', text: 'Réplicas multiplicam a capacidade de <b>leitura</b>. Para escrever mais, elas não ajudam: toda escrita ainda passa pelo primário.' },
      changes: ['~ Leituras: primário → réplicas', '~ CPU do primário: 85% → 30%'],
      metrics: { primario: 30, atraso: 20, escrita: 4 },
      scene: scene({
        nodes: { app: app(), p: primary({ load: 0.3, sub: 'escritas' }), r1: r1({ load: 0.35 }), r2: r2({ load: 0.35 }) },
        links: { ...reads(), ...replication() },
        flows: [flow('w', { n: 1 }), flow('q1', { n: 3 }), flow('q2', { n: 3 }), ...logFlows()],
      }),
    },
    {
      short: 'Atraso',
      chapter: 'problema',
      title: 'Escrevi e não vi',
      body: [
        'Uma cliente troca o e-mail no perfil. O <code>UPDATE</code> vai para o primário e dá certo. A tela recarrega, a leitura cai na réplica 2… e mostra o e-mail antigo.',
        'A réplica não está errada: está <b>atrasada</b>. Ela aplica o log alguns milissegundos depois, e num pico de escritas esse atraso (replication lag) chega a segundos. Para quem acabou de salvar, parece que não salvou.',
      ],
      callout: { kind: 'insight', text: 'Réplicas assíncronas dão <b>consistência eventual</b>: em algum momento todas mostram o mesmo, mas não necessariamente agora.' },
      changes: ['~ Pico de escritas', '− Réplica 2 a 1,2 s do primário', '− A cliente vê o e-mail antigo'],
      metrics: { primario: 55, atraso: 1200, escrita: 5 },
      scene: scene({
        nodes: { app: app({ sub: 'salvou o e-mail' }), p: primary({ load: 0.55, sub: 'e-mail novo' }), r1: r1({ load: 0.35 }), r2: r2({ load: 0.4, sub: 'e-mail antigo', tone: 'warn', badge: '1,2 s atrás' }) },
        links: { ...reads({ w: { label: '1. UPDATE' }, q2: { label: '2. SELECT' }, q1: { label: '' } }), ...replication({ l2: { label: 'atrasado' } }) },
        flows: [flow('w', { n: 2 }), flow('q2', { n: 1 }), flow('q2', { back: true, tone: 'warn', n: 1 }), flow('l1', { tone: 'violet', n: 2 }), flow('l2', { tone: 'violet', n: 1, dur: 3 })],
      }),
    },
    {
      short: 'Ler o que escreveu',
      chapter: 'tecnica',
      title: 'Ler do primário logo depois de escrever',
      body: [
        'O que a cliente precisa é ver as <b>próprias</b> escritas (read-your-writes). Duas formas comuns de garantir:',
        `<ul>
          <li><b>Janela no primário</b>: depois que alguém escreve, as leituras dessa pessoa vão ao primário por alguns segundos (guarda-se a hora da última escrita na sessão).</li>
          <li><b>Posição do log</b>: a escrita devolve a posição no log; a leitura só usa uma réplica que já chegou até ela, ou cai no primário.</li>
        </ul>`,
        'As outras pessoas continuam lendo das réplicas. Para elas, ver o e-mail novo um segundo depois não faz diferença.',
      ],
      changes: ['~ Quem acabou de escrever lê do primário por 5 s'],
      metrics: { primario: 34, atraso: 1200, escrita: 5 },
      scene: scene({
        nodes: { app: app({ sub: 'sessão: escreveu há 1 s' }), p: primary({ load: 0.34, sub: 'e-mail novo' }), r1: r1({ load: 0.35 }), r2: r2({ load: 0.35, badge: '1,2 s atrás' }) },
        links: { ...reads({ w: { label: 'escrita + releitura' } }), ...replication() },
        flows: [flow('w', { n: 2 }), flow('w', { back: true, tone: 'ok', n: 1 }), flow('q1', { n: 2 }), flow('q2', { n: 2 }), ...logFlows()],
      }),
    },
    {
      short: 'Síncrona?',
      chapter: 'tradeoff',
      title: 'Esperar a réplica ou não',
      body: [
        'Quando o primário confirma uma escrita, a réplica já tem a cópia? Depende do modo:',
        `<table class="compare">
          <thead><tr><th></th><th>Confirma quando</th><th>Escrita</th><th>Se o primário cair</th></tr></thead>
          <tbody>
            <tr><td><b>Assíncrona</b></td><td>gravou no primário</td><td>rápida</td><td>perde o que não chegou às réplicas</td></tr>
            <tr><td><b>Síncrona</b></td><td>a réplica também gravou</td><td>mais lenta; trava se a réplica cair</td><td>nada se perde</td></tr>
            <tr><td><b>Semissíncrona</b></td><td>pelo menos uma réplica recebeu</td><td>um pouco mais lenta</td><td>quase nada se perde</td></tr>
          </tbody>
        </table>`,
        'Muita gente usa uma réplica síncrona (ou semissíncrona) para não perder dados e as demais assíncronas para leitura.',
      ],
      changes: ['~ Réplica 1: síncrona', '~ Escrita: 5 ms → 9 ms'],
      metrics: { primario: 34, atraso: 15, escrita: 9 },
      scene: scene({
        nodes: { app: app(), p: primary({ load: 0.34 }), r1: r1({ load: 0.35, badge: 'síncrona', tone: 'accent' }), r2: r2({ load: 0.35, badge: 'assíncrona' }) },
        links: { ...reads(), ...replication({ l1: { style: 'solid', label: 'espera a confirmação' } }) },
        flows: [flow('w', { n: 1 }), flow('q1', { n: 2 }), flow('q2', { n: 2 }), flow('l1', { tone: 'accent', n: 2 }), flow('l1', { back: true, tone: 'ok', n: 1 }), flow('l2', { tone: 'violet', n: 2 })],
      }),
    },
    {
      short: 'Queda',
      chapter: 'problema',
      title: 'O primário caiu',
      body: [
        'Madrugada de sábado: a máquina do primário perde o disco. As leituras seguem nas réplicas, mas nenhuma compra fecha, porque todas as escritas iam para ele.',
        'As réplicas têm os dados. Falta uma delas virar o novo primário, e todo mundo (aplicação e outras réplicas) passar a obedecê-la.',
      ],
      changes: ['− Primário fora do ar', '− Escritas falham'],
      metrics: { primario: null, atraso: null, escrita: null },
      scene: scene({
        nodes: { app: app({ tone: 'warn' }), p: primary({ down: true }), r1: r1({ load: 0.4 }), r2: r2({ load: 0.4 }) },
        links: { ...reads({ w: { style: 'fail', label: 'escritas falham' } }), ...replication({ l1: { style: 'faint', label: '' }, l2: { style: 'faint' } }) },
        flows: [flow('w', { n: 2, tone: 'danger' }), flow('q1', { n: 2 }), flow('q2', { n: 2 })],
      }),
    },
    {
      short: 'Failover',
      chapter: 'solucao',
      title: 'Failover: promover uma réplica',
      body: [
        'No <span class="term">failover</span>, uma ferramenta (Patroni, o RDS, um orquestrador) percebe a queda, escolhe a réplica mais adiantada (aqui, a síncrona), promove-a a primário e aponta o endereço de escrita para ela. A réplica 2 passa a seguir o novo primário.',
        'O perigo é o antigo primário voltar achando que ainda manda: dois primários aceitando escritas diferentes (split brain). Por isso o antigo é <b>isolado</b> (fencing) antes de a nova promoção valer.',
      ],
      callout: { kind: 'alerta', text: 'Failover que nunca foi testado não funciona na hora. Ensaie: derrube o primário de homologação de propósito.' },
      changes: ['~ Réplica 1 → novo primário', '~ Réplica 2 segue o novo primário', '− Antigo primário isolado'],
      metrics: { primario: 38, atraso: 20, escrita: 5 },
      scene: scene({
        nodes: {
          app: app(),
          p: primary({ down: true, label: 'Antigo primário', sub: 'isolado', dim: true }),
          r1: db(440, 200, 'Novo primário', { sub: 'promovido', tone: 'ok', load: 0.38, badge: 'era a réplica 1' }),
          r2: r2({ load: 0.35 }),
        },
        links: { q1: link('app', 'r1', { label: 'escritas e leituras' }), q2: link('app', 'r2', { label: 'leituras' }), l3: link('r1', 'r2', { bend: 70, style: 'dashed', label: 'log' }) },
        flows: [flow('q1', { n: 3 }), flow('q2', { n: 2 }), flow('l3', { tone: 'violet', n: 2 })],
      }),
    },
    {
      short: 'Resumo',
      chapter: 'recap',
      title: 'Cópias que dividem o trabalho e seguram a queda',
      body: [
        'Com réplicas, a loja lê muito mais e sobrevive à perda do primário. Em troca, a aplicação precisa saber que as cópias se atrasam.',
        `<ul class="takeaways">
          <li>Um <b>primário</b> escreve; <b>réplicas</b> aplicam o log dele e servem leituras.</li>
          <li>Réplicas escalam <b>leitura</b>, não escrita.</li>
          <li>Réplica assíncrona <b>atrasa</b>: garanta que cada pessoa leia as próprias escritas.</li>
          <li><b>Síncrona</b> não perde dados mas deixa a escrita mais lenta; misture os modos.</li>
          <li><b>Failover</b> promove uma réplica; isole o antigo primário para evitar dois chefes.</li>
        </ul>`,
      ],
      check: {
        q: 'O banco está no limite por causa das ESCRITAS. Adicionar réplicas resolve?',
        options: ['Sim: cada réplica aceita parte das escritas', 'Não: toda escrita ainda passa pelo primário, e as réplicas precisam repeti-las', 'Sim, se as réplicas forem síncronas'],
        answer: 1,
        why: 'Réplicas copiam o trabalho de escrita do primário; não o dividem. Para escalar escritas é preciso particionar os dados (sharding) ou reduzir o que se escreve.',
      },
      callout: { kind: 'proxima', text: 'Algumas tarefas não precisam acontecer enquanto a pessoa espera. Na trilha <b>Arquitetura</b>, a aula de <b>filas</b>.' },
      metrics: { primario: 30, atraso: 20, escrita: 5 },
      scene: scene({
        nodes: { app: app({ tone: 'ok' }), p: primary({ load: 0.3, sub: 'escritas' }), r1: r1({ load: 0.35 }), r2: r2({ load: 0.35 }) },
        links: { ...reads(), ...replication() },
        flows: [flow('w', { n: 1 }), flow('q1', { n: 3 }), flow('q2', { n: 3 }), ...logFlows()],
      }),
    },
  ],
};
