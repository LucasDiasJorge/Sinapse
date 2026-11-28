// Aba Anotações: o que foi ditado ou digitado na janela do atalho de voz (note/), transcrito e agrupado pelas áreas
// da biblioteca. A área vem sugerida pelo texto; trocá-la aqui fixa a escolha. ✨ Perguntar à IA manda a anotação ao
// Claude ou ao ChatGPT no navegador ao lado, e a resposta fica embaixo dela, como numa conversa (note-ai.js).
import { copyText, html, raw, sendMessage } from '../../lib/dom.js';
import { AI_PROVIDERS, providerOf } from '../../lib/ai.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { NOTE_SOURCES, groupNotes, searchNotes } from '../../lib/notes.js';
import { NOTE_THREAD_REPLIES } from '../../lib/prompt.js';
import { debounce, wordCount } from '../../lib/util.js';
import * as store from '../store.js';
import { askAboutNote, askingAbout, cancelAsk, onAskChange, openReplies, pasteReply, takeReplyNow } from '../note-ai.js';
import { openDialog, toast } from '../ui.js';
import { emptyState } from '../components.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// Respostas mais longas que isto aparecem cortadas, com "Mostrar a resposta inteira".
const LONG_REPLY_CHARS = 900;
const LONG_REPLY_LINES = 16;

/** "hoje às 12:30", "ontem às 09:10" ou "24/11/2026 às 12:30". */
function when(timestamp) {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  if (timestamp >= startOfToday) return `hoje às ${time}`;
  if (timestamp >= startOfToday - DAY_MS) return `ontem às ${time}`;
  return `${date.toLocaleDateString('pt-BR')} às ${time}`;
}

/** Claude ou ChatGPT (a IA padrão já escolhida), com uma pergunta opcional. Resolve com { providerId, question } ou null. */
function askDialog(note) {
  const preferred = providerOf(store.settings().aiProvider);
  const providers = [preferred, providerOf(preferred.id === 'claude' ? 'chatgpt' : 'claude')];
  const thread = Math.min(note.replies.length, NOTE_THREAD_REPLIES);
  const goes = !thread ? 'A anotação vai' : thread === 1 ? 'A anotação e a resposta anterior vão' : `A anotação e as ${thread} últimas respostas vão`;
  const excerpt = note.text.length > 280 ? `${note.text.slice(0, 278).trimEnd()}…` : note.text;
  return openDialog({
    title: '✨ Perguntar à IA',
    body: html`
      <div class="ask-form">
        <blockquote class="note-ask-quote">${excerpt}</blockquote>
        <div class="ask-row">
          <span class="field-label">Perguntar ao</span>
          <span class="segmented ask-providers" role="radiogroup" aria-label="IA">${providers.map((p, index) => html`<button type="button" role="radio" data-provider="${p.id}" class="${index ? '' : 'is-on'}" aria-checked="${String(!index)}">${p.name}</button>`)}</span>
        </div>
        <label class="field-label" for="ask-q">O que você quer saber? <span class="faint">(opcional)</span></label>
        <textarea id="ask-q" rows="3" placeholder="Ex.: me dê um exemplo em C#. Em branco, a IA responde à anotação: tira a dúvida, explica os conceitos e sugere os próximos passos."></textarea>
        <p class="small muted ask-hint">${goes} para a IA no navegador ao lado, à direita. A resposta volta sozinha para cá, embaixo da anotação; se a IA pedir para entrar na conta, entre lá e a Sinapse continua. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> pergunta.</p>
      </div>`,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: '✨ Perguntar',
        primary: true,
        collect: (dialog) => ({ providerId: dialog.querySelector('.ask-providers .is-on').dataset.provider, question: dialog.querySelector('#ask-q').value }),
      },
    ],
    onOpen: (dialog) => {
      const area = dialog.querySelector('#ask-q');
      area.focus();
      area.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          dialog.querySelector('.dialog-foot .btn-primary').click();
        }
      });
      dialog.querySelector('.ask-providers').addEventListener('click', (event) => {
        const chosen = event.target.closest('[data-provider]');
        if (!chosen) return;
        for (const option of dialog.querySelectorAll('.ask-providers [data-provider]')) {
          option.classList.toggle('is-on', option === chosen);
          option.setAttribute('aria-checked', String(option === chosen));
        }
        area.focus();
      });
    },
  });
}

const svgIcon = (body) => raw(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`);
const ICONS = {
  ask: svgIcon('<path d="M12 3.5c.6 3.9 2.1 5.4 6 6-3.9.6-5.4 2.1-6 6-.6-3.9-2.1-5.4-6-6 3.9-.6 5.4-2.1 6-6zM18.5 15.5c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z" />'),
  edit: svgIcon('<path d="M12.5 20h7M16.2 4.3a2 2 0 0 1 2.9 2.9L7.5 18.8l-3.8.9.9-3.8z" />'),
  copy: svgIcon('<rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />'),
  trash: svgIcon('<path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.9 12a1.5 1.5 0 0 0 1.5 1.5h6.2a1.5 1.5 0 0 0 1.5-1.5l.9-12" />'),
};

const replyCard = (reply) => {
  const long = reply.text.length > LONG_REPLY_CHARS || reply.text.split('\n').length > LONG_REPLY_LINES;
  const open = !long || openReplies.has(reply.id);
  return html`
    <article class="note-reply${open ? '' : ' is-clamped'}" data-reply-id="${reply.id}">
      <header class="note-reply-head">
        <span class="note-reply-who">✨ ${AI_PROVIDERS[reply.provider]?.name || 'IA'}</span>
        <span class="small faint">${when(reply.createdAt)}</span>
        <span class="note-reply-actions">
          <button class="icon-btn" type="button" data-n="reply-copy" title="Copiar a resposta" aria-label="Copiar a resposta">${ICONS.copy}</button>
          <button class="icon-btn is-discard" type="button" data-n="reply-delete" title="Excluir a resposta" aria-label="Excluir a resposta">${ICONS.trash}</button>
        </span>
      </header>
      ${reply.question ? html`<p class="note-reply-q small"><span class="faint">Pergunta:</span> ${reply.question}</p>` : ''}
      <div class="note-reply-text markdown">${raw(renderMarkdown(reply.text))}</div>
      ${long ? html`<button class="btn btn-sm btn-ghost note-reply-more" type="button" data-n="reply-more" aria-expanded="${String(open)}">${open ? 'Mostrar menos' : 'Mostrar a resposta inteira'}</button>` : ''}
    </article>`;
};

const pendingActions = (pending) => html`
  ${pending.canTake ? html`<button class="btn btn-sm btn-primary" type="button" data-n="ask-take" title="Guardar agora o que a IA já escreveu no navegador ao lado, sem esperar ela terminar">✓ Usar a resposta</button>` : ''}
  <button class="btn btn-sm btn-ghost" type="button" data-n="ask-paste" title="Copiou a resposta no navegador ao lado? Cole aqui">📋 Colar</button>
  <button class="btn btn-sm btn-ghost" type="button" data-n="ask-cancel" title="Parar de esperar (a conversa continua no navegador ao lado)">Cancelar</button>`;

const pendingRow = (pending) => html`
  <div class="note-reply is-pending" role="status">
    <span class="spinner" aria-hidden="true"></span>
    <span class="grow small note-pending-what"><span class="note-pending-text">${pending.text || `Esperando a resposta do ${pending.name}…`}</span>${pending.question ? html` <span class="muted">· ${pending.question}</span>` : ''}</span>
    <span class="note-pending-actions">${pendingActions(pending)}</span>
  </div>`;

export function render(view, route) {
  let query = route.params.get('q') || '';
  let filter = route.params.get('cat') || '';
  let editing = null;
  let draft = '';
  let shortcut = null;

  view.innerHTML = String(html`
    <div class="page notes-page">
      <header class="page-head">
        <div class="grow">
          <h1>Anotações <span class="small faint" id="n-count"></span></h1>
          <p class="small muted" id="n-hint"></p>
        </div>
        <button class="btn btn-primary" type="button" data-n="new" title="Abre a janela de anotação e começa a ouvir">🎙 Nova anotação</button>
      </header>
      <div class="toolbar">
        <div class="toolbar-row"><input type="search" id="n-q" data-slash-search placeholder="Buscar nas anotações… ( / )" value="${query}" aria-label="Buscar nas anotações" /></div>
        <div class="pills" id="n-pills"></div>
      </div>
      <div id="n-list"></div>
    </div>`);
  const list = view.querySelector('#n-list');

  const noteCard = (note, categories) => {
    const source = NOTE_SOURCES[note.source];
    const isEditing = editing === note.id;
    const pending = askingAbout(note.id);
    return html`
      <article class="note" data-note-id="${note.id}">
        ${isEditing ? html`<textarea class="note-edit" rows="6" aria-label="Texto da anotação">${draft}</textarea>` : html`<div class="note-text markdown">${raw(renderMarkdown(note.text))}</div>`}
        <footer class="note-foot">
          <div class="note-meta">
            <span class="small faint">${source.icon} ${source.label} · ${when(note.createdAt)} · ${String(wordCount(note.text))} palavras</span>
            ${note.subcategories.slice(0, 2).map((s) => html`<span class="chip">${s}</span>`)}
          </div>
          <div class="note-bar">
            <select class="note-cat" data-n="category" aria-label="Área" title="${note.categorySource === 'user' ? 'Área escolhida por você' : 'Área sugerida pelo texto (troque se quiser)'}">
              ${categories.map((c) => html`<option value="${c.id}" ${c.id === note.category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)}
            </select>
            ${isEditing
              ? html`<span class="note-bar-end"><button class="btn btn-sm" type="button" data-n="cancel">Cancelar</button><button class="btn btn-sm btn-primary" type="button" data-n="save">Salvar</button></span>`
              : html`<span class="note-bar-end">
                  <button class="note-ask" type="button" data-n="ask" ${pending ? 'disabled' : ''} title="${pending ? `Esperando a resposta do ${pending.name}` : 'Mandar a anotação ao Claude ou ao ChatGPT; a resposta volta para cá, embaixo dela'}">${ICONS.ask}Perguntar à IA</button>
                  <span class="note-actions">
                    <button class="icon-btn" type="button" data-n="edit" title="Editar o texto" aria-label="Editar">${ICONS.edit}</button>
                    <button class="icon-btn" type="button" data-n="copy" title="Copiar o texto" aria-label="Copiar">${ICONS.copy}</button>
                    <button class="icon-btn is-discard" type="button" data-n="delete" title="Excluir" aria-label="Excluir">${ICONS.trash}</button>
                  </span>
                </span>`}
          </div>
        </footer>
        ${note.replies.length || pending
          ? html`<section class="note-replies" aria-label="Respostas da IA">${note.replies.map(replyCard)}${pending ? pendingRow(pending) : ''}</section>`
          : ''}
      </article>`;
  };

  const draw = () => {
    const categories = store.state.meta.categories;
    const all = store.allNotes();
    const found = searchNotes(all, query, (id) => store.category(id).name);
    const groups = groupNotes(found, categories);
    if (filter && !groups.some((g) => g.category.id === filter)) filter = '';
    view.querySelector('#n-count').textContent = all.length ? String(all.length) : '';
    view.querySelector('#n-hint').textContent =
      shortcut === null
        ? ''
        : shortcut
          ? `${shortcut}, de qualquer programa: abre a janela de anotação e começa a ouvir. Cada anotação vai para a área do assunto.`
          : 'Defina o atalho da anotação por voz em chrome://extensions/shortcuts (escopo Global).';
    view.querySelector('#n-pills').innerHTML = found.length
      ? String(html`
          <button class="pill${filter ? '' : ' is-on'}" type="button" data-cat="">Todas <em>${String(found.length)}</em></button>
          ${groups.map((g) => html`<button class="pill${filter === g.category.id ? ' is-on' : ''}" type="button" data-cat="${g.category.id}">${g.category.icon} ${g.category.name} <em>${String(g.notes.length)}</em></button>`)}`)
      : '';
    if (!all.length) {
      list.innerHTML = String(
        emptyState({
          icon: '🎙',
          title: 'Nenhuma anotação ainda',
          text: `Aperte ${shortcut || 'o atalho da anotação por voz'} em qualquer programa, fale, e a anotação aparece aqui, transcrita e separada por área.`,
          actions: html`<button class="btn btn-primary" type="button" data-n="new">🎙 Nova anotação</button>`,
        }),
      );
      return;
    }
    const visible = filter ? groups.filter((g) => g.category.id === filter) : groups;
    list.innerHTML = visible.length
      ? String(html`${visible.map(
          (g) => html`
            <section class="note-group">
              <h2>${g.category.icon} ${g.category.name} <em>${String(g.notes.length)}</em></h2>
              <div class="note-list">${g.notes.map((note) => noteCard(note, categories))}</div>
            </section>`,
        )}`)
      : String(emptyState({ icon: '🔎', title: 'Nada encontrado', text: 'Nenhuma anotação tem essas palavras.' }));
    if (editing) {
      const area = list.querySelector('.note-edit');
      if (!area) editing = null;
      else if (document.activeElement === document.body) {
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
      }
    }
  };

  const noteOf = (target) => store.getNote(target.closest('[data-note-id]')?.dataset.noteId);
  const replyOf = (note, target) => note.replies.find((reply) => reply.id === target.closest('[data-reply-id]')?.dataset.replyId) || null;

  const onClick = async (event) => {
    const pill = event.target.closest('[data-cat]');
    if (pill) {
      filter = pill.dataset.cat;
      draw();
      return;
    }
    const action = event.target.closest('button[data-n]')?.dataset.n;
    if (!action) return;
    if (action === 'new') {
      await sendMessage({ type: 'quick-note' }).catch((error) => toast(`Não deu para abrir a anotação: ${error.message}`, { type: 'error' }));
      return;
    }
    const note = noteOf(event.target);
    if (!note) return;
    if (action === 'edit') {
      editing = note.id;
      draft = note.text;
      draw();
      const area = list.querySelector('.note-edit');
      area?.focus();
      area?.setSelectionRange(area.value.length, area.value.length);
    } else if (action === 'cancel') {
      editing = null;
      draw();
    } else if (action === 'save') {
      const text = draft.trim();
      if (!text) {
        toast('A anotação ficou vazia: para apagar, use 🗑.', { type: 'error' });
        return;
      }
      editing = null;
      await store.updateNote(note.id, { text }, 'notes');
    } else if (action === 'copy') {
      const copied = await copyText(note.text);
      toast(copied ? 'Anotação copiada.' : 'Não deu para copiar.', { type: copied ? 'ok' : 'error' });
    } else if (action === 'delete') {
      await store.deleteNote(note.id);
      toast('Anotação excluída.', { action: { label: 'Desfazer', onClick: () => store.saveNote(note, 'notes') } });
    } else if (action === 'ask') {
      const choice = await askDialog(note);
      if (choice) askAboutNote(note.id, choice);
    } else if (action === 'ask-take') {
      takeReplyNow(note.id);
    } else if (action === 'ask-paste') {
      pasteReply(note.id);
    } else if (action === 'ask-cancel') {
      cancelAsk(note.id);
    } else if (action.startsWith('reply-')) {
      const reply = replyOf(note, event.target);
      if (!reply) return;
      if (action === 'reply-more') {
        if (openReplies.has(reply.id)) openReplies.delete(reply.id);
        else openReplies.add(reply.id);
        draw();
      } else if (action === 'reply-copy') {
        const copied = await copyText(reply.text);
        toast(copied ? 'Resposta copiada.' : 'Não deu para copiar.', { type: copied ? 'ok' : 'error' });
      } else if (action === 'reply-delete') {
        const index = note.replies.indexOf(reply);
        await store.updateNote(note.id, (current) => ({ replies: current.replies.filter((r) => r.id !== reply.id) }), 'notes');
        const undo = () => store.updateNote(note.id, (current) => ({ replies: [...current.replies.slice(0, index), reply, ...current.replies.slice(index)] }), 'notes');
        toast('Resposta excluída.', { action: { label: 'Desfazer', onClick: undo } });
      }
    }
  };

  const onChange = async (event) => {
    if (event.target.dataset.n !== 'category') return;
    const note = noteOf(event.target);
    if (note) await store.updateNote(note.id, { category: event.target.value, categorySource: 'user' }, 'notes');
  };

  const onInput = (event) => {
    if (event.target.classList.contains('note-edit')) draft = event.target.value;
  };
  const search = debounce((value) => {
    query = value;
    draw();
  }, 150);
  const onSearch = (event) => search(event.target.value);
  const onKey = (event) => {
    if (!event.target.classList.contains('note-edit')) return;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.target.closest('.note').querySelector('[data-n="save"]').click();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      editing = null;
      draw();
    }
  };

  view.addEventListener('click', onClick);
  view.addEventListener('change', onChange);
  view.addEventListener('input', onInput);
  view.addEventListener('keydown', onKey);
  view.querySelector('#n-q').addEventListener('input', onSearch);
  const unsubscribe = store.subscribe((change) => {
    if (change.notes.length || change.meta) draw();
  });
  // A etapa da pergunta muda várias vezes (abrindo, respondendo, copiando): troca só a linha dela, sem redesenhar a
  // lista (uma anotação em edição continua como está). Uma pergunta que começa ou termina redesenha.
  const onAsk = () => {
    for (const card of list.querySelectorAll('.note[data-note-id]')) {
      const pending = askingAbout(card.dataset.noteId);
      const row = card.querySelector('.note-reply.is-pending');
      if (!pending !== !row) return draw();
      if (!pending) continue;
      const text = row.querySelector('.note-pending-text');
      if (text.textContent !== pending.text) text.textContent = pending.text;
      const actions = String(pendingActions(pending));
      const box = row.querySelector('.note-pending-actions');
      if (box.dataset.html !== actions) {
        box.innerHTML = actions;
        box.dataset.html = actions;
      }
    }
  };
  const offAsk = onAskChange(onAsk);
  chrome.commands
    .getAll()
    .then((commands) => {
      shortcut = commands.find((c) => c.name === 'quick-note')?.shortcut || '';
      draw();
    })
    .catch(() => {});
  draw();

  return () => {
    unsubscribe();
    offAsk();
    view.removeEventListener('click', onClick);
    view.removeEventListener('change', onChange);
    view.removeEventListener('input', onInput);
    view.removeEventListener('keydown', onKey);
  };
}
