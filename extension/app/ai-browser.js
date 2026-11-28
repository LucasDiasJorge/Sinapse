// Perguntar às IAs no navegador ao lado: o Claude ou o ChatGPT abre numa conversa nova na doca, a Sinapse escreve o
// pedido no campo de mensagem, envia, acompanha a resposta na tela e devolve o texto em Markdown quando ela termina
// (para virar a resposta de uma anotação ou o TL;DR de um estudo). Tudo fica à vista: se o site pedir login ou uma
// verificação, a pessoa resolve ali mesmo e a Sinapse continua sozinha. Uma pergunta por vez (o navegador é um só): as
// outras esperam na fila. "Usar a resposta" pega o que já está na tela, sem esperar a IA terminar.
import * as store from './store.js';
import { injectPrompt, isLoginUrl, probeAiPage, providerOf, readAiAnswer, waitForAiAnswer } from '../lib/ai.js';
import { pickNoteReply } from '../lib/prompt.js';
import { copyText } from '../lib/dom.js';
import { toast } from './ui.js';
import { dock, onDockToggle } from './web-dock.js';

// Quanto esperar o site abrir, a pessoa entrar na conta (ou passar pela verificação) e a resposta chegar.
const OPEN_TIMEOUT_MS = 60_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const ANSWER_TIMEOUT_MS = 10 * 60_000;
const POLL_MS = 1500;
// Enviado e, depois disso, nem resposta nem o botão de parar: o envio não pegou (o site mudou?).
const STALL_MS = 20_000;
const THINKING = /^(pensando|thinking|raciocinando|reasoning|pesquisando|searching|analisando|analyzing)\b[\s.…]*$/i;

/** O endereço da conversa (/chat/<id> no Claude, /c/<id> no ChatGPT), ou '' numa conversa que ainda não começou. */
const chatPath = (url) => {
  try {
    const { pathname } = new URL(url);
    return /\/(chat|c)\/[\w-]+/.test(pathname) ? pathname : '';
  } catch {
    return '';
  }
};

/** chave → pergunta: { key, providerId, name, label, question, status, cancelled, done, answered, forced, wake, chat } */
const jobs = new Map();
const listeners = new Set();
let queue = Promise.resolve();

const changed = () => listeners.forEach((fn) => fn());

const STATUS = {
  queued: () => 'Na fila: espera a pergunta anterior terminar no navegador ao lado',
  opening: (name) => `Abrindo o ${name} no navegador ao lado…`,
  login: (name) => `Entre no ${name} no navegador ao lado: depois a Sinapse continua sozinha`,
  challenge: (name) => `O ${name} pediu uma verificação no navegador ao lado: resolva lá e a Sinapse continua`,
  sending: (name) => `Escrevendo o pedido no ${name}…`,
  'press-send': (name) => `Envie o pedido no ${name} (Enter): a Sinapse lê a resposta quando ela chegar`,
  paste: (name) => `Cole o pedido no campo do ${name} (Ctrl+V; ele já foi copiado) e envie: a Sinapse lê a resposta quando ela chegar`,
  answering: (name) => `O ${name} está respondendo…`,
  stalled: (name) => `O ${name} ainda não começou a responder: confira no navegador ao lado se o pedido foi enviado (ele foi copiado: Ctrl+V e Enter)`,
  reading: (name) => `Copiando a resposta do ${name}…`,
};

/** A pergunta em andamento com esta chave (ex.: "note:<id>", "tldr:<id>"), ou null. */
export const aiJob = (key) => jobs.get(key) || null;

/** O que mostrar sobre a pergunta: "O Claude está respondendo…", "Entre no ChatGPT…". */
export const jobStatusText = (job) => STATUS[job?.status]?.(job.name) || '';

/** Já há (ou logo haverá) resposta na tela: "Usar a resposta" faz sentido. */
export const canTakeAnswer = (job) => ['answering', 'stalled', 'reading', 'press-send', 'paste'].includes(job?.status);

/** Avisa quando alguma pergunta começa, muda de etapa ou termina. Devolve a função que para de avisar. */
export function onAiJobs(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setStatus(job, status) {
  if (job.cancelled || job.status === status) return;
  job.status = status;
  changed();
  showBanner(job);
}

/** A faixa no topo do navegador: o que a Sinapse está fazendo e, com a resposta na tela, "Usar a resposta". */
function showBanner(job) {
  if (job.cancelled || job.status === 'queued') return;
  const actions = [];
  if (canTakeAnswer(job)) actions.push({ label: '✓ Usar a resposta', primary: true, onClick: () => takeAnswerNow(job.key) });
  actions.push({ label: 'Cancelar', onClick: () => cancelAiJob(job.key) });
  dock().banner({ text: `${job.label ? `${job.label}: ` : ''}${jobStatusText(job)}`, busy: true, actions });
}

/** Para de esperar a resposta (a conversa continua no navegador, para ler lá). */
export function cancelAiJob(key) {
  const job = jobs.get(key);
  if (!job) return;
  job.cancelled = true;
  job.wake?.();
  jobs.delete(key);
  changed();
  if (!jobs.size) dock().banner(null);
}

/** "Usar a resposta": o que a IA já escreveu na tela vira a resposta agora, sem esperar ela terminar. */
export async function takeAnswerNow(key) {
  const job = jobs.get(key);
  if (!job || job.forced != null) return false;
  const read = await dock()
    .run(readAiAnswer)
    .catch(() => null);
  const value = read ? job.pick({ ...read, busy: false }) || pickNoteReply({ ...read, busy: false }) : '';
  // O "Pensando…" de quando a IA ainda nem começou não é resposta.
  if (!value || THINKING.test(value)) {
    toast(`Ainda não há resposta do ${job.name} na tela do navegador.`, { type: 'error' });
    return false;
  }
  job.forced = value;
  job.wake?.();
  return true;
}

/** Espera check() devolver algo (async), até timeoutMs; job cancelado → null. */
async function until(job, check, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (job.cancelled) return null;
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(message);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 700);
      job.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    job.wake = null;
  }
}

async function run(job) {
  const browser = dock();
  const provider = providerOf(job.providerId);
  setStatus(job, 'opening');
  browser.open();
  await browser.ready();
  // Sempre uma conversa nova: a resposta lida é a deste pedido, sem misturar com conversas antigas.
  const before = browser.commits();
  browser.navigate(provider.url);
  if (!(await until(job, async () => browser.commits() > before, OPEN_TIMEOUT_MS, `O ${job.name} não abriu no navegador ao lado.`))) return null;
  // O campo de mensagem aparece; antes dele, talvez o login ou uma verificação, que a pessoa resolve ali.
  const ready = await until(
    job,
    async () => {
      const probe = await browser.run(probeAiPage, [], 8000).catch(() => null);
      const url = probe?.url || browser.currentUrl();
      if (probe?.editor && provider.origin.test(url)) return true;
      if (probe?.challenge) setStatus(job, 'challenge');
      else if (probe?.login || isLoginUrl(url) || (url && !provider.origin.test(url))) setStatus(job, 'login');
      return false;
    },
    LOGIN_TIMEOUT_MS,
    `Não achei o campo de mensagem do ${job.name} no navegador ao lado (você entrou na sua conta?).`,
  );
  if (!ready) return null;
  setStatus(job, 'sending');
  const sent = await browser.run(injectPrompt, [job.prompt, true], 45_000).catch(() => null);
  if (job.cancelled) return null;
  if (sent?.ok) setStatus(job, sent.sent ? 'answering' : 'press-send');
  else {
    // Sem conseguir escrever no campo (o site mudou?): o pedido vai para a área de transferência, a pessoa cola e
    // envia, e a leitura da resposta segue igual.
    await copyText(job.prompt);
    setStatus(job, 'paste');
  }
  const sentAt = Date.now();
  let started = false;
  return waitForAiAnswer(
    browser.target(),
    (read) => {
      const value = job.pick(read);
      return value ? { value, key: value } : null;
    },
    job,
    {
      pollMs: POLL_MS,
      timeoutMs: ANSWER_TIMEOUT_MS,
      onRead: (read) => {
        if (read.url && !provider.origin.test(read.url)) throw new Error(`O navegador saiu do ${job.name} antes da resposta.`);
        // A conversa nova ganha um endereço próprio (/chat/… no Claude, /c/… no ChatGPT): outra conversa aberta no
        // meio da resposta seria lida no lugar desta.
        const chat = chatPath(read.url);
        if (chat) job.chat ||= chat;
        if (chat && chat !== job.chat) throw new Error(`Outra conversa do ${job.name} foi aberta no navegador ao lado antes da resposta.`);
        started ||= !!(read.busy || read.answer.trim() || read.markdown);
        if (read.busy) setStatus(job, 'answering');
        else if (started) setStatus(job, 'reading');
        else if (job.status === 'answering' && Date.now() - sentAt > STALL_MS) {
          copyText(job.prompt);
          setStatus(job, 'stalled');
        }
      },
    },
  );
}

/**
 * Pergunta à IA no navegador ao lado e devolve a resposta (texto em Markdown), ou null se a pessoa cancelou.
 * key: identifica a pergunta (uma nova com a mesma chave substitui a anterior); pick(leitura) → a resposta lida na tela
 * ('' enquanto não há); label: do que se trata, na faixa do navegador; question: a pergunta da pessoa, para mostrar.
 * Erros (site que não abriu, campo não encontrado, tempo esgotado) chegam como exceção, com uma mensagem legível.
 */
export function askInBrowser({ key, providerId, prompt, pick, label = '', question = '' }) {
  cancelAiJob(key);
  const provider = providerOf(providerId || store.settings().aiProvider);
  const job = { key, providerId: provider.id, name: provider.name, prompt, pick, label, question, status: 'queued', cancelled: false, done: false, answered: false, forced: null, wake: null, chat: '' };
  jobs.set(key, job);
  changed();
  const result = queue
    .then(() => (job.cancelled ? null : run(job)))
    .then((value) => {
      job.answered = value != null && !job.cancelled;
      return job.answered ? value : null;
    });
  queue = result.catch(() => {});
  return result.finally(() => {
    job.done = true;
    if (jobs.get(key) === job) {
      jobs.delete(key);
      changed();
    }
    if (!jobs.size) dock().banner(null);
  });
}

// Fechar o navegador no meio de uma pergunta cancela as perguntas: sem ele, não há como ler a resposta.
onDockToggle((open) => {
  if (open || !jobs.size) return;
  const names = [...jobs.values()].map((job) => job.name);
  for (const key of [...jobs.keys()]) cancelAiJob(key);
  toast(`Pergunta ao ${names[0]} cancelada: o navegador ao lado foi fechado.`, { timeout: 6000 });
});
