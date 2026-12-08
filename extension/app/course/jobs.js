// Criar uma aula a partir de um estudo: o host local roda o Claude Code (skill /criar-aula) no workspace e avisa cada
// etapa; quando ele termina, a Sinapse relê as aulas da pasta e a nova aparece na trilha. Sem o host, dá para copiar
// o comando e rodar no Claude Code (terminal ou VS Code): a aula aparece na próxima sincronização.
import { html } from '../../lib/dom.js';
import { copyText } from '../../lib/dom.js';
import { call, onHostEvent, refreshLessons } from '../sync.js';
import { openDialog, toast } from '../ui.js';
import { runSync } from '../workspace-panel.js';
import { lessonsOfItem, loadCatalog, studyable } from './catalog.js';

const jobs = new Map(); // itemId → { stage, startedAt, title }
// Geração em lote: os estudos esperando a vez (um de cada vez, para não abrir vários Claude Code) e a contagem do lote.
const queue = []; // [{ item, focus }]
let batch = null; // { total, done, failed, startedAt }
const listeners = new Set();
const emit = () => {
  for (const listener of listeners) listener();
};

onHostEvent((message) => {
  if (message.event !== 'lesson' || !jobs.has(message.itemId)) return;
  jobs.get(message.itemId).stage = message.stage;
  emit();
});

export const jobOf = (itemId) => jobs.get(itemId) || null;
export const runningJobs = () => [...jobs.entries()].map(([itemId, job]) => ({ itemId, ...job }));

/** Avisa quando uma criação começa, muda de etapa ou termina. Devolve a função que para de avisar. */
export function onJobsChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** O comando para rodar no Claude Code à mão (no terminal, na raiz do workspace, ou no chat do VS Code sem o "claude"). */
export function lessonCommand(itemId, { focus = '', redo = false } = {}) {
  const extra = [focus.trim() && `foco: ${focus.trim().replace(/"/g, "'")}`, redo && '--refazer'].filter(Boolean).join(' ');
  return `/criar-aula ${itemId}${extra ? ` ${extra}` : ''}`;
}

/** Pede a aula ao host. Mostra o resultado num aviso, com o botão para abrir a aula. → true se criou. quiet: sem o aviso de sucesso (lote). */
export async function createLesson(item, { focus = '', redo = false, quiet = false } = {}) {
  if (jobs.has(item.id)) return false;
  jobs.set(item.id, { stage: 'Começando', startedAt: Date.now(), title: item.title });
  emit();
  try {
    const result = await call('lessonCreate', { itemId: item.id, focus, redo });
    await refreshLessons().catch(() => false);
    await loadCatalog({ force: true });
    if (quiet) return true;
    toast(`✓ Aula criada: ${result.title} (${result.steps} passos, ${Math.max(1, Math.round(result.seconds / 60))} min)`, {
      type: 'ok',
      timeout: 12000,
      action: { label: 'Abrir', onClick: () => (location.hash = `#/aula/${result.lessonId}`) },
    });
    return true;
  } catch (error) {
    if (error.code === 'NOT_SYNCED') {
      toast(`${error.message}`, {
        type: 'error',
        timeout: 15000,
        action: {
          label: 'Sincronizar e criar',
          onClick: async () => {
            if (await runSync('both')) createLesson(item, { focus, redo });
          },
        },
      });
    } else if (['NOT_INSTALLED', 'FORBIDDEN', 'NO_CLAUDE', 'HOST'].includes(error.code)) {
      toast(`${error.message} Copie o comando e rode no Claude Code.`, { type: 'error', timeout: 15000, action: { label: 'Copiar comando', onClick: () => copyText(lessonCommand(item.id, { focus, redo })) } });
    } else {
      toast(`Não deu para criar a aula: ${error.message}`, { type: 'error', timeout: 15000 });
    }
    // Sem host ou sem Claude Code, o resto do lote falharia igual: a fila para.
    if (['NOT_INSTALLED', 'FORBIDDEN', 'NO_CLAUDE', 'HOST'].includes(error.code)) queue.length = 0;
    return false;
  } finally {
    jobs.delete(item.id);
    emit();
  }
}

/** O diálogo de "Criar aula": foco opcional, criar pelo host ou copiar o comando. */
export async function openCreateDialog(item, { redo = false } = {}) {
  const long = item.type === 'book' || (item.estimatedMinutes || 0) > 60;
  const choice = await openDialog({
    title: redo ? 'Refazer a aula com o Claude Code' : 'Criar aula com o Claude Code',
    body: html`
      <p class="dialog-text"><b>${item.title}</b></p>
      <p class="dialog-text muted">O Claude Code lê o texto deste estudo e escreve uma aula em passos, com diagrama, números e um teste rápido, na trilha da área dele. Leva alguns minutos e usa a sua conta do Claude Code; você pode continuar usando a Sinapse.</p>
      <label class="field-label" for="cs-focus">Foco (opcional)</label>
      <input id="cs-focus" type="text" placeholder="${long ? 'Ex.: capítulo 5, replicação' : 'Ex.: só a parte de compensação'}" />
      <p class="small muted">${long ? 'Num livro ou vídeo longo, uma aula cobre uma parte. Sem foco, o Claude escolhe o tema central; crie outras aulas com outros focos.' : 'Sem foco, a aula cobre a ideia central do material.'}</p>`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: 'Copiar comando', collect: (d) => ({ copy: true, focus: d.querySelector('#cs-focus').value }) },
      { label: redo ? '🧭 Refazer' : '🧭 Criar aula', primary: true, collect: (d) => ({ copy: false, focus: d.querySelector('#cs-focus').value }) },
    ],
    onOpen: (d) => d.querySelector('#cs-focus').focus(),
  });
  if (!choice) return;
  if (choice.copy) {
    await copyText(lessonCommand(item.id, { focus: choice.focus, redo }));
    toast('Comando copiado. Cole no Claude Code aberto na raiz do workspace; a aula aparece aqui depois de Sincronizar.', { timeout: 9000 });
    return;
  }
  createLesson(item, { focus: choice.focus, redo });
}

// ---------- geração em lote ----------

/**
 * Os estudos que podem virar aula num lote: com texto, sem aula ainda e no estado pedido (concluídos; com doing, também
 * os em andamento). Os concluídos mais recentes primeiro.
 */
export function batchCandidates({ doing = false } = {}) {
  const states = doing ? ['done', 'doing'] : ['done'];
  const waiting = new Set(queue.map((entry) => entry.item.id));
  return studyable()
    .filter((item) => states.includes(item.status) && !lessonsOfItem(item.id).length && !jobs.has(item.id) && !waiting.has(item.id))
    .sort((a, b) => (b.studiedAt || b.updatedAt || 0) - (a.studiedAt || a.updatedAt || 0));
}

/** O lote em andamento: { total, done, failed, current (título), stage, queued: [títulos] } ou null. */
export function batchState() {
  if (!batch) return null;
  const running = [...jobs.entries()].find(([id]) => batch.ids.has(id));
  return { total: batch.total, done: batch.done, failed: batch.failed, current: running?.[1].title || '', stage: running?.[1].stage || '', queued: queue.map((entry) => entry.item.title) };
}

async function drain() {
  while (queue.length) {
    const { item, focus } = queue.shift();
    emit();
    const ok = await createLesson(item, { focus, quiet: true });
    if (!batch) return;
    if (ok) batch.done += 1;
    else batch.failed += 1;
    emit();
  }
  const { done, failed, startedAt } = batch;
  batch = null;
  emit();
  const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
  toast(`🧭 Lote de aulas terminado: ${done} criada(s)${failed ? `, ${failed} com erro` : ''} em ${minutes} min.`, {
    type: failed && !done ? 'error' : 'ok',
    timeout: 15000,
    action: done ? { label: 'Ver trilhas', onClick: () => (location.hash = '#/estudar') } : undefined,
  });
}

/** Põe os estudos na fila do lote; a fila anda sozinha, um estudo de cada vez. */
export function queueLessons(items, { focus = '' } = {}) {
  const fresh = items.filter((item) => !jobs.has(item.id) && !queue.some((entry) => entry.item.id === item.id));
  if (!fresh.length) return 0;
  const idle = !batch;
  if (idle) batch = { total: 0, done: 0, failed: 0, startedAt: Date.now(), ids: new Set() };
  for (const item of fresh) {
    queue.push({ item, focus });
    batch.ids.add(item.id);
  }
  batch.total += fresh.length;
  emit();
  if (idle) drain();
  return fresh.length;
}

/** Tira da fila os que ainda não começaram (o que está sendo escrito termina). */
export function cancelQueue() {
  if (!batch) return;
  batch.total -= queue.length;
  queue.length = 0;
  emit();
}

/** O diálogo do lote: escolher os estudos (concluídos; opcionalmente os em andamento) e pôr na fila. */
export async function openBatchDialog() {
  const done = batchCandidates();
  const doing = batchCandidates({ doing: true }).filter((item) => item.status === 'doing');
  if (!done.length && !doing.length) {
    toast('Nenhum estudo concluído ou em andamento sem aula (e com texto) para gerar.');
    return;
  }
  const row = (item, checked) => html`<li><label class="check"><input type="checkbox" data-batch="${item.id}" ${checked ? 'checked' : ''} /> <span>${item.title}</span></label></li>`;
  const choice = await openDialog({
    title: 'Gerar aulas em lote com o Claude Code',
    body: html`
      <p class="dialog-text muted">O Claude Code escreve uma aula por estudo, um de cada vez (alguns minutos cada), usando a sua conta. O andamento aparece na aba Estudar e na barra de estudo; dá para continuar usando a Sinapse.</p>
      ${done.length ? html`<h3 class="batch-head">Concluídos sem aula <span class="muted">${done.length}</span></h3><ul class="batch-list">${done.map((item) => row(item, true))}</ul>` : html`<p class="small muted">Nenhum estudo concluído sem aula.</p>`}
      ${doing.length ? html`<h3 class="batch-head">Em andamento <span class="muted">${doing.length}</span></h3><ul class="batch-list">${doing.map((item) => row(item, !done.length))}</ul>` : ''}`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: '🧭 Gerar aulas', primary: true, collect: (d) => [...d.querySelectorAll('[data-batch]:checked')].map((input) => input.dataset.batch) },
    ],
  });
  if (!choice?.length) return;
  const byId = new Map([...done, ...doing].map((item) => [item.id, item]));
  const added = queueLessons(choice.map((id) => byId.get(id)).filter(Boolean));
  if (added) toast(`🧭 ${added} aula(s) na fila. A primeira já começou.`, { type: 'ok' });
}
