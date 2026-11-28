// ✨ TL;DR no navegador ao lado: o Claude ou o ChatGPT abre na doca (ai-browser.js) com o conteúdo do estudo e o pedido
// de explicação enxuta; quando a IA termina, a Sinapse copia a resposta da tela, em Markdown, para o Resumo IA do estudo
// (que também abre na aba ✨ TL;DR, ao lado da Leitura). Um resumo que já existia é substituído, com "Desfazer" no aviso.
import * as store from './store.js';
import { copyText } from '../lib/dom.js';
import { providerOf } from '../lib/ai.js';
import { pickTldrAnswer, withDirectAnswer } from '../lib/prompt.js';
import { aiJob, askInBrowser, canTakeAnswer, cancelAiJob, jobStatusText, onAiJobs, takeAnswerNow } from './ai-browser.js';
import { dock } from './web-dock.js';
import { toast } from './ui.js';

const keyOf = (id) => `tldr:${id}`;
const short = (text, max = 48) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** O TL;DR em andamento do estudo, ou null: { provider, name, text (a etapa), canTake }. */
export function tldrJob(id) {
  const job = aiJob(keyOf(id));
  return job ? { provider: job.providerId, name: job.name, text: jobStatusText(job), canTake: canTakeAnswer(job) } : null;
}

/** Avisa quando um pedido à IA começa, muda de etapa ou termina. */
export const onTldrChange = (fn) => onAiJobs(fn);

/** Para de esperar o TL;DR (a conversa continua no navegador ao lado). */
export const cancelTldr = (id) => cancelAiJob(keyOf(id));

/** "✓ Usar a resposta": o que a IA já escreveu vira o TL;DR agora. */
export const takeTldrNow = (id) => takeAnswerNow(keyOf(id));

/** Um trecho para a IA explicar, ali no navegador ao lado (a resposta fica na conversa, não vai para o estudo). */
export const explainInBrowser = (prompt, providerId) => dock().ask(prompt, providerId || store.settings().aiProvider);

/** Pede o TL;DR (prompt: o pedido já montado) e o guarda no Resumo IA do estudo quando a IA termina. */
export async function askTldr(id, prompt, providerId) {
  const item = store.getItem(id);
  if (!item) return;
  const provider = providerOf(providerId || store.settings().aiProvider);
  try {
    const text = await askInBrowser({ key: keyOf(id), providerId: provider.id, prompt: withDirectAnswer(prompt), pick: pickTldrAnswer, label: `TL;DR de “${short(item.title)}”` });
    if (text == null) return;
    const current = store.getItem(id);
    if (!current) {
      await copyText(text);
      toast('O estudo foi excluído enquanto a IA respondia. O TL;DR foi copiado.', { type: 'error', timeout: 9000 });
      return;
    }
    const previous = current.summary;
    await store.updateItem(id, { summary: text }, 'summary-ai');
    const here = location.hash.startsWith(`#/item/${id}`);
    const actions = [];
    if (!here) actions.push({ label: 'Ver', onClick: () => (location.hash = `#/item/${id}?tab=summary`) });
    if (previous.trim() && previous.trim() !== text.trim()) actions.push({ label: 'Desfazer', onClick: () => store.updateItem(id, { summary: previous }, 'summary-ai') });
    toast(`✨ TL;DR do ${provider.name} guardado no Resumo IA${here ? '' : ` de “${short(current.title)}”`}${previous.trim() ? ' (no lugar do anterior)' : ''}.`, { type: 'ok', timeout: 10000, actions });
  } catch (error) {
    toast(`${error.message} Se o TL;DR estiver no navegador ao lado, copie e cole no Resumo IA.`, { type: 'error', timeout: 0 });
  }
}