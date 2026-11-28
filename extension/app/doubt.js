// ❓ "Não entendi": o trecho selecionado (pelo botão direito, em qualquer página ou na própria Sinapse) vira uma
// anotação de dúvida, com o trecho e de onde ele veio, e a IA explica no navegador ao lado; a explicação fica guardada
// na anotação (aba Anotações). O background.js deixa a dúvida no chrome.storage.session; esta tela a pega ao abrir e
// sempre que chega uma nova.
import { categorizeNote, normalizeNote } from '../lib/notes.js';
import { providerOf } from '../lib/ai.js';
import * as store from './store.js';
import { askAboutNote } from './note-ai.js';
import { toast } from './ui.js';

const KEY = 'pending-doubt';
export const DOUBT_QUESTION = 'Não entendi o trecho citado. Explique de forma simples, com um exemplo curto, e diga o que eu precisaria saber antes para entender.';

/** De onde veio o trecho: a página (title, url) ou, na própria Sinapse, o estudo aberto. */
function sourceOf(source) {
  if (source?.url) return { title: source.title || '', url: source.url };
  const [, view, id] = location.hash.match(/^#\/(estudar|item)\/([^/?]+)/) || [];
  const item = view && store.getItem(decodeURIComponent(id));
  return item ? { title: item.title, url: item.url || '', itemId: item.id } : { title: '', url: '' };
}

/** O texto da anotação: o trecho citado e de onde ele veio. */
export function doubtText(text, { title = '', url = '' } = {}) {
  const quote = String(text).trim().split('\n').map((line) => `> ${line}`).join('\n');
  const from = title && url && !url.startsWith('chrome-extension:') ? `${title} (${url})` : title || url;
  return `❓ Não entendi:\n\n${quote}${from ? `\n\nEm: ${from}` : ''}`;
}

/** Guarda a dúvida em Anotações e pede a explicação à IA. → o id da anotação. */
export async function explainDoubt(text, source) {
  const from = sourceOf(source);
  const note = categorizeNote(normalizeNote({ text: doubtText(text, from), source: 'typed' }), store.state.meta);
  await store.saveNote(note, 'doubt');
  const provider = providerOf(store.settings().aiProvider);
  const elsewhere = !location.hash.startsWith('#/anotacoes');
  toast(`❓ Dúvida anotada: o ${provider.name} explica no navegador ao lado, e a explicação fica na anotação.`, { type: 'ok', timeout: 7000, action: elsewhere ? { label: 'Ver', onClick: () => (location.hash = '#/anotacoes') } : null });
  askAboutNote(note.id, { providerId: provider.id, question: DOUBT_QUESTION });
  return note.id;
}

async function takePending() {
  const { [KEY]: pending } = await chrome.storage.session.get(KEY);
  if (!pending?.text) return;
  // Tira antes de tratar: duas janelas da Sinapse abertas não anotam a mesma dúvida duas vezes.
  await chrome.storage.session.remove(KEY);
  await explainDoubt(pending.text, pending.source);
}

/** Pega a dúvida que esperava a Sinapse abrir e as que chegarem depois (chamada depois de a store carregar). */
export function initDoubts() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[KEY]?.newValue) takePending();
  });
  takePending();
}
