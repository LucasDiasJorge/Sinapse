// ✨ Perguntar à IA sobre uma anotação: o Claude ou o ChatGPT abre no navegador ao lado (ai-browser.js), a Sinapse
// escreve lá a anotação (e as últimas respostas dela), lê a resposta na tela quando a IA termina e a guarda como
// resposta da anotação, em Markdown. Se a leitura não vier, "✓ Usar a resposta" pega o que já está na tela e "📋 Colar"
// aceita a resposta copiada à mão. As perguntas em andamento continuam ao trocar de tela, e a aba Anotações mostra cada
// uma embaixo da anotação, com a etapa em que está.
import * as store from './store.js';
import { copyText } from '../lib/dom.js';
import { providerOf } from '../lib/ai.js';
import { buildNoteReplyPrompt, pickNoteReply } from '../lib/prompt.js';
import { uid } from '../lib/util.js';
import { aiJob, askInBrowser, canTakeAnswer, cancelAiJob, jobStatusText, onAiJobs, takeAnswerNow } from './ai-browser.js';
import { promptDialog, toast } from './ui.js';

const keyOf = (noteId) => `note:${noteId}`;

/** Respostas mostradas por inteiro, mesmo as longas: as que acabaram de chegar e as que a pessoa abriu. */
export const openReplies = new Set();

/** A pergunta em andamento sobre a anotação, ou null: { provider, name, question, text (a etapa), canTake }. */
export function askingAbout(noteId) {
  const job = aiJob(keyOf(noteId));
  return job ? { provider: job.providerId, name: job.name, question: job.question, text: jobStatusText(job), canTake: canTakeAnswer(job) } : null;
}

/** Avisa quando uma pergunta começa, muda de etapa ou termina. */
export const onAskChange = (fn) => onAiJobs(fn);

/** Para de esperar a resposta. A conversa continua no navegador ao lado, para ler lá. */
export const cancelAsk = (noteId) => cancelAiJob(keyOf(noteId));

/** "✓ Usar a resposta": o que a IA já escreveu no navegador ao lado vira a resposta da anotação agora. */
export const takeReplyNow = (noteId) => takeAnswerNow(keyOf(noteId));

/** Guarda a resposta no fim da conversa da anotação. Anotação excluída enquanto a IA respondia: a resposta é copiada. */
async function saveReply(noteId, { provider, question, text }) {
  const reply = { id: uid('rep'), provider, question, text, createdAt: Date.now() };
  openReplies.add(reply.id);
  if (await store.updateNote(noteId, (current) => ({ replies: [...current.replies, reply] }), 'note-reply')) return true;
  openReplies.delete(reply.id);
  await copyText(text);
  toast('A anotação foi excluída enquanto a IA respondia. A resposta foi copiada.', { type: 'error', timeout: 9000 });
  return false;
}

/** A resposta copiada da IA, colada à mão. Com uma pergunta em andamento, ela para de esperar ao colar. */
export async function pasteReply(noteId, { provider = store.settings().aiProvider, question = '' } = {}) {
  const pending = aiJob(keyOf(noteId));
  const from = providerOf(pending?.providerId || provider);
  const text = await promptDialog({ title: '📋 Colar a resposta da IA', label: `Cole a resposta que o ${from.name} escreveu`, multiline: true, okLabel: 'Guardar na anotação' });
  if (!text?.trim()) return;
  if (pending?.answered) {
    toast(`A resposta do ${from.name} já tinha chegado sozinha: ela está na anotação.`);
    return;
  }
  if (pending) cancelAsk(noteId);
  if (await saveReply(noteId, { provider: from.id, question: pending ? pending.question : question, text: text.trim() })) toast('Resposta guardada na anotação.', { type: 'ok' });
}

/** Manda a anotação à IA (providerId: 'claude' ou 'chatgpt') no navegador ao lado e guarda o que ela responder. */
export async function askAboutNote(noteId, { providerId, question = '' } = {}) {
  const note = store.getNote(noteId);
  if (!note) return;
  const provider = providerOf(providerId || store.settings().aiProvider);
  const ask = String(question || '').trim();
  const prompt = buildNoteReplyPrompt({ note, categoryName: store.category(note.category).name, question: ask, maxChars: store.settings().maxPromptChars });
  try {
    const text = await askInBrowser({ key: keyOf(noteId), providerId: provider.id, prompt, pick: pickNoteReply, label: 'Anotação', question: ask });
    if (text == null) return;
    if (await saveReply(noteId, { provider: provider.id, question: ask, text })) {
      const elsewhere = !location.hash.startsWith('#/anotacoes');
      toast(`✨ Resposta do ${provider.name} guardada na anotação.`, { type: 'ok', timeout: 8000, action: elsewhere ? { label: 'Ver', onClick: () => (location.hash = '#/anotacoes') } : null });
    }
  } catch (error) {
    const paste = () => pasteReply(noteId, { provider: provider.id, question: ask });
    toast(`${error.message} Se a resposta estiver no navegador ao lado, copie e cole aqui.`, { type: 'error', timeout: 0, action: { label: '📋 Colar a resposta', onClick: paste } });
  }
}