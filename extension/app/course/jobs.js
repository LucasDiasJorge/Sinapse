// Criar uma aula a partir de um estudo: o host local roda o Claude Code (skill /criar-aula) no workspace e avisa cada
// etapa; quando ele termina, a Sinapse relê as aulas da pasta e a nova aparece na trilha. Sem o host, dá para copiar
// o comando e rodar no Claude Code (terminal ou VS Code): a aula aparece na próxima sincronização.
import { html } from '../../lib/dom.js';
import { copyText } from '../../lib/dom.js';
import { call, onHostEvent, refreshLessons } from '../sync.js';
import { openDialog, toast } from '../ui.js';
import { runSync } from '../workspace-panel.js';
import { loadCatalog } from './catalog.js';

const jobs = new Map(); // itemId → { stage, startedAt, title }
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

/** Pede a aula ao host. Mostra o resultado num aviso, com o botão para abrir a aula. */
export async function createLesson(item, { focus = '', redo = false } = {}) {
  if (jobs.has(item.id)) return;
  jobs.set(item.id, { stage: 'Começando', startedAt: Date.now(), title: item.title });
  emit();
  try {
    const result = await call('lessonCreate', { itemId: item.id, focus, redo });
    await refreshLessons().catch(() => false);
    await loadCatalog({ force: true });
    toast(`✓ Aula criada: ${result.title} (${result.steps} passos, ${Math.max(1, Math.round(result.seconds / 60))} min)`, {
      type: 'ok',
      timeout: 12000,
      action: { label: 'Abrir', onClick: () => (location.hash = `#/aula/${result.lessonId}`) },
    });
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
