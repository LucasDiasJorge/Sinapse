// Salvar pelo navegador ao lado: a página aberta vira um estudo da biblioteca (com o texto, para ler e estudar depois;
// conversa de IA turno a turno; vídeo do YouTube com a transcrição; PDF com o arquivo), se quiser ligado ao estudo aberto
// na tela; um trecho selecionado vai para as notas desse estudo ou vira uma anotação. Sem duplicar: a página que já está
// na biblioteca só ganha a ligação.
import * as store from './store.js';
import { canCapture, captureFrame } from '../lib/capture.js';
import { looksLikePdf, uniqueStrings } from '../lib/util.js';
import { importFromSource, loadTranscriptForItem } from './actions.js';
import { isReadable } from './palette.js';
import { toast } from './ui.js';
import { savedItemFor } from './web-panel.js';

const MAX_QUOTE_CHARS = 6000;
const short = (text, max = 60) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Ações do aviso de um estudo salvo: abrir a página dele e, com texto, ler na aba Estudar. */
const openActions = (item) => [
  { label: 'Abrir', onClick: () => (location.hash = `#/item/${item.id}`) },
  ...(isReadable(item) ? [{ label: 'Estudar', onClick: () => (location.hash = `#/estudar/${item.id}`) }] : []),
];

async function link(fromId, toId) {
  if (!fromId || fromId === toId || !store.getItem(fromId)) return false;
  await store.updateItem(fromId, (cur) => ({ links: uniqueStrings([...cur.links, toId]) }), 'details');
  return true;
}

/** Salva a página aberta no navegador (linkTo: id do estudo a que ela fica ligada). Devolve o estudo, ou null. */
export async function savePageFrom(panel, { linkTo = '' } = {}) {
  const url = panel.currentUrl();
  if (!url || !canCapture(url)) {
    toast('Abra uma página da web no navegador para salvar.', { type: 'error' });
    return null;
  }
  let item = savedItemFor(url);
  const existed = !!item;
  if (!item) {
    const working = toast('Salvando a página…', { timeout: 0 });
    try {
      if (looksLikePdf(url)) item = store.getItem((await importFromSource(url)).id);
      else {
        const target = panel.target();
        const title = await panel.pageTitle();
        const captured = await captureFrame({ tabId: target.tabId, frameId: target.frameIds[0], url, title }, store.state.meta);
        // O endereço da página pode normalizar para um estudo que já existe (ex.: um vídeo aberto pela playlist).
        item = savedItemFor(captured.item.url) || (await store.addItem(captured.item, captured.content));
      }
    } catch (error) {
      toast(`Não deu para salvar a página: ${error.message}`, { type: 'error', timeout: 9000 });
      return null;
    } finally {
      working.remove();
    }
    if (item?.video?.id && !item.hasTranscript) loadTranscriptForItem(item.id).catch(() => {});
  }
  if (!item) return null;
  const linked = await link(linkTo, item.id);
  const target = linked ? ` e ligado a “${short(store.getItem(linkTo).title, 40)}”` : '';
  toast(existed ? `Já estava na biblioteca: “${short(item.title)}”${linked ? `. Agora está ligado a “${short(store.getItem(linkTo).title, 40)}”` : ''}.` : `☆ Salvo na biblioteca: “${short(item.title)}”${target}.`, {
    type: 'ok',
    timeout: 9000,
    actions: openActions(store.getItem(item.id) || item),
  });
  panel.refreshSaved();
  return item;
}

/** O trecho selecionado na página do navegador, com o título e o endereço dela. '' = nada selecionado. */
async function selectionFrom(panel) {
  const url = panel.currentUrl();
  if (!url) return null;
  const [text, title] = await Promise.all([panel.run(() => String(getSelection() || '').trim(), [], 5000).catch(() => ''), panel.pageTitle()]);
  return { text: String(text || '').slice(0, MAX_QUOTE_CHARS), title: String(title || '').trim() || url, url };
}

const quoteOf = ({ text, title, url }) => `${text.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n')}\n>\n> — [${title.replace(/[[\]]/g, '')}](${url})`;

/** Leva o trecho selecionado no navegador às notas do estudo (to: 'study', itemId) ou a uma anotação nova (to: 'note'). */
export async function saveQuoteFrom(panel, { to = 'note', itemId = '' } = {}) {
  const quote = await selectionFrom(panel);
  if (!quote?.text) {
    toast('Selecione um trecho na página do navegador primeiro.', { type: 'error' });
    return false;
  }
  if (to === 'study' && store.getItem(itemId)) {
    await store.updateItem(itemId, (cur) => ({ notes: `${cur.notes.trimEnd()}${cur.notes.trim() ? '\n\n' : ''}${quoteOf(quote)}\n` }), 'web-quote');
    toast(`❝ Trecho levado às notas de “${short(store.getItem(itemId).title, 40)}”.`, { type: 'ok' });
    return true;
  }
  const note = await store.saveNote({ text: quoteOf(quote), source: 'typed' }, 'web-quote');
  toast('🗒 Trecho guardado numa anotação nova.', { type: 'ok', action: location.hash.startsWith('#/anotacoes') ? null : { label: 'Ver', onClick: () => (location.hash = '#/anotacoes') } });
  return !!note;
}

/** O ☆ e o menu de salvar do navegador. kind: 'page', 'link', 'quote-study' ou 'quote-note'. */
export function saveFromBrowser(kind, panel, context = {}) {
  if (kind === 'page') return savePageFrom(panel);
  if (kind === 'link') return savePageFrom(panel, { linkTo: context.itemId });
  if (kind === 'quote-study') return saveQuoteFrom(panel, { to: 'study', itemId: context.itemId });
  if (kind === 'quote-note') return saveQuoteFrom(panel, { to: 'note' });
  return null;
}
