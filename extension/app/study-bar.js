// Barra de estudo: a barra do desktop (tools\estudoteca\desktop\barra), uma faixa fina presa no topo da tela como uma
// barra de tarefas, com os tópicos de estudo, o foco em andamento e a hora. Esta página manda o estado a ela pelo host
// local (que o repassa por um pipe) e recebe de volta os cliques feitos nela. Fechar a Sinapse não fecha a barra:
// ela fica com a hora e os últimos tópicos, e um clique abre o app de novo.
import * as store from './store.js';
import { call, onHostEvent } from './sync.js';
import { currentFocus, onFocusChange, startFocus, stopFocus, togglePause } from './focus.js';
import { isReadable } from './palette.js';
import { toast } from './ui.js';
import { batchState, onJobsChange, runningJobs } from './course/jobs.js';

const PER_GROUP = 4;
const KEEPALIVE_MS = 60_000;

const recent = (item) => item.openedAt || item.updatedAt || 0;
const hrefOf = (item) => `${isReadable(item) ? '#/estudar/' : '#/item/'}${encodeURIComponent(item.id)}`;

/** O estudo do foco primeiro; depois o que está em andamento, os importantes que esperam e os tópicos para pesquisar. */
function topics(session) {
  const focused = session ? store.getItem(session.itemId) : null;
  const open = store.allItems().filter((item) => !['done', 'discarded'].includes(item.status) && item !== focused);
  const pick = (list) => list.sort((a, b) => recent(b) - recent(a)).slice(0, PER_GROUP);
  const groups = [
    ['Em foco', focused ? [focused] : []],
    ['Estudando', pick(open.filter((item) => item.status === 'doing' && item.type !== 'topic'))],
    ['Importante', pick(open.filter((item) => item.status === 'todo' && item.important && item.type !== 'topic'))],
    ['Para pesquisar', pick(open.filter((item) => item.type === 'topic'))],
  ];
  return groups.flatMap(([group, list]) =>
    list.map((item) => ({
      id: item.id,
      title: item.title,
      group,
      meta: [store.category(item.category).name, item.progress.percent > 0 ? `${Math.round(item.progress.percent)}%` : ''].filter(Boolean).join(' · '),
      color: store.category(item.category).color,
      href: hrefOf(item),
      focusable: item.type !== 'topic',
      active: item === focused,
    })),
  );
}

/** As aulas sendo escritas pelo Claude Code, como um tópico à frente na barra: "Aulas 2/5 · Escrevendo a aula". */
function lessonTopics() {
  const lot = batchState();
  const jobs = runningJobs();
  if (!lot && !jobs.length) return [];
  const job = jobs[0];
  const title = lot ? `🧭 Aulas ${Math.min(lot.total, lot.done + lot.failed + 1)}/${lot.total}` : '🧭 Criando aula';
  const meta = [job?.title, job?.stage].filter(Boolean).join(' · ');
  return [{ id: 'lesson-jobs', title, group: 'Aulas', meta, color: '', href: '#/estudar', focusable: false, active: false }];
}

function snapshot() {
  const { focusMinutes, breakMinutes, accentColor } = store.settings();
  const session = currentFocus();
  return {
    focusMinutes,
    // A cor escolhida nas Configurações; vazia, a barra segue a do Windows (que ela mesma lê).
    accent: accentColor || '',
    topics: [...lessonTopics(), ...topics(session)],
    focus: session && {
      itemId: session.itemId,
      title: session.title,
      phase: session.phase,
      paused: session.paused,
      endsAt: session.endsAt,
      remainingMs: session.paused ? session.remainingMs : Math.max(0, session.endsAt - Date.now()),
      totalMs: (session.phase === 'focus' ? focusMinutes : breakMinutes) * 60000,
    },
  };
}

let pending = 0;
let keepalive = 0;

/** Manda o estado ao host. Também a cada minuto: um host que reiniciou volta a ter o que mostrar. */
function send() {
  clearTimeout(pending);
  clearTimeout(keepalive);
  keepalive = setTimeout(send, KEEPALIVE_MS);
  return call('barState', { state: snapshot() }).catch(() => {
    // Sem o host local, não há barra para avisar.
  });
}

const push = () => {
  clearTimeout(pending);
  pending = setTimeout(send, 150);
};

async function bringToFront() {
  try {
    const win = await chrome.windows.getCurrent();
    await chrome.windows.update(win.id, win.state === 'minimized' ? { state: 'normal', focused: true } : { focused: true });
  } catch {
    // Sem a API de janelas aqui: a tela já mudou na Sinapse.
  }
}

/** Um clique na barra. Foco, pausa e fim acontecem sem tirar você do que está fazendo; abrir traz a Sinapse. */
function onCommand({ command, itemId }) {
  const item = itemId ? store.getItem(itemId) : null;
  if (command === 'pause') togglePause();
  else if (command === 'stop') stopFocus();
  else if (command === 'focus' && item) startFocus(item.id);
  else {
    if (item) location.hash = hrefOf(item);
    bringToFront();
  }
}

/** Abre a barra. quiet: sem aviso de erro, para quando ela abre sozinha com um foco. */
export async function openStudyBar({ quiet = false } = {}) {
  try {
    await send();
    await call('barOpen');
  } catch (error) {
    if (!quiet) toast(`Não deu para abrir a barra de estudo: ${error.message}`, { type: 'error', timeout: 9000 });
  }
}

/** Botão da barra lateral, os cliques vindos da barra e o estado mandado a ela a cada mudança. */
export function initStudyBar() {
  document.getElementById('study-bar-button').addEventListener('click', () => openStudyBar());
  onHostEvent((message) => {
    if (message.event === 'bar') onCommand(message);
  });
  let last = currentFocus();
  onFocusChange((session) => {
    const started = !!session && session !== last;
    last = session;
    push();
    // A barra aparece sozinha quando um foco começa (opção nas Configurações).
    if (started && store.settings().barOnFocus !== false) openStudyBar({ quiet: true });
  });
  store.subscribe((change) => {
    if (change.items.length || change.meta) push();
  });
  onJobsChange(push);
  send();
}
