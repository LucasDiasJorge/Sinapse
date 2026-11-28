import * as store from './store.js';
import { openDialog, toast } from './ui.js';
import { html } from '../lib/dom.js';
import { formatClock, uid } from '../lib/util.js';

// Sessões de foco curtas com pausa: o tempo focado vai para o item e para o histórico de estudo.
// Abas em segundo plano têm timers limitados a ~1 por minuto; intervalos maiores que isso indicam suspensão.
const MAX_TICK_GAP_MS = 3 * 60 * 1000;
let session = null;
let timer = null;
const listeners = new Set();

export const onFocusChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notifyListeners = () => listeners.forEach((fn) => fn(session));
export const currentFocus = () => session;
export const isFocusing = (itemId) => session?.phase === 'focus' && session.itemId === itemId;

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.65);
  } catch {
    // áudio indisponível
  }
}

function systemNotify(title, message) {
  chrome.notifications?.create(uid('focus'), { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message }).catch(() => {});
}

function flush() {
  if (!session || session.phase !== 'focus') return;
  const seconds = Math.floor(session.unlogged);
  if (seconds <= 0) return;
  session.unlogged -= seconds;
  const { itemId } = session;
  store.updateItem(itemId, (cur) => ({ timeSpentSec: cur.timeSpentSec + seconds }), 'focus');
  store.logStudyTime(seconds);
}

function remainingMs() {
  return session.paused ? session.remainingMs : Math.max(0, session.endsAt - Date.now());
}

/** Monta o widget só quando a fase muda; o tique de 1 s atualiza apenas o relógio (os botões não são recriados). */
function renderWidget() {
  const box = document.getElementById('focus-widget');
  if (!box) return;
  if (!session) {
    box.hidden = true;
    box.innerHTML = '';
    delete box.dataset.key;
    return;
  }
  const key = `${session.itemId}|${session.phase}|${session.paused}`;
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.hidden = false;
    box.className = `focus-widget is-${session.phase}`;
    box.innerHTML = String(html`
      <div class="focus-label">${session.phase === 'focus' ? '⏱ Foco' : '☕ Pausa'}${session.paused ? ' (pausado)' : ''}</div>
      <div class="focus-time" data-focus-time></div>
      <a class="focus-item ellipsis" href="#/item/${session.itemId}" title="${session.title}">${session.title}</a>
      <div class="row">
        <button class="btn btn-sm" type="button" data-focus="pause">${session.paused ? '▶ Retomar' : '⏸ Pausar'}</button>
        <button class="btn btn-sm" type="button" data-focus="stop">■ Encerrar</button>
      </div>`);
  }
  box.querySelector('[data-focus-time]').textContent = formatClock(remainingMs() / 1000);
}

function tick() {
  if (!session || session.paused) return;
  const now = Date.now();
  if (session.phase === 'focus') {
    // Só conta até o fim do foco, e ignora saltos longos (notebook suspenso), que não são estudo.
    const gap = Math.min(now, session.endsAt) - session.lastTick;
    if (gap > 0 && gap <= MAX_TICK_GAP_MS) session.unlogged += gap / 1000;
    if (session.unlogged >= 60) flush();
  }
  session.lastTick = now;
  if (now >= session.endsAt) {
    if (session.phase === 'focus') finishFocus();
    else finishBreak();
  }
  renderWidget();
}

function finishFocus() {
  flush();
  const { focusMinutes, breakMinutes } = store.settings();
  const title = session.title;
  const itemId = session.itemId;
  session.phase = 'break';
  session.endsAt = Date.now() + breakMinutes * 60000;
  beep();
  systemNotify('Hora da pausa ☕', `Você focou ${focusMinutes} min em "${title}". Descanse ${breakMinutes} min: levante, beba água, olhe para longe.`);
  notifyListeners();
  openDialog({
    title: 'Pausa merecida ☕',
    body: html`<p class="dialog-text">Você focou <b>${focusMinutes} min</b> em <b>${title}</b>.</p>
      <p class="dialog-text">Antes de descansar, anote em 1 frase o que aprendeu: isso fixa muito mais do que reler depois.</p>`,
    actions: [
      { label: 'Encerrar sessão', value: 'stop' },
      { label: 'Anotar e pausar', value: 'note' },
      { label: `Pausar ${breakMinutes} min`, value: 'break', primary: true },
    ],
  }).then((choice) => {
    if (choice === 'stop') stopFocus();
    if (choice === 'note') location.hash = `#/item/${itemId}?tab=notes`;
  });
}

function finishBreak() {
  const { itemId, title } = session;
  beep();
  systemNotify('Bora voltar? 💪', `A pausa acabou. Mais um foco em "${title}"?`);
  clearInterval(timer);
  session = null;
  notifyListeners();
  toast('A pausa acabou. Mais um foco?', { timeout: 0, action: { label: '▶ Mais um foco', onClick: () => startFocus(itemId) } });
}

export function startFocus(itemId) {
  const item = store.getItem(itemId);
  if (!item) return;
  if (session) stopFocus();
  const { focusMinutes } = store.settings();
  const now = Date.now();
  session = { itemId, title: item.title, phase: 'focus', endsAt: now + focusMinutes * 60000, paused: false, remainingMs: 0, lastTick: now, unlogged: 0 };
  if (item.status === 'todo') store.setStatus(itemId, 'doing', 'focus');
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  renderWidget();
  notifyListeners();
  toast(`Foco de ${focusMinutes} min iniciado. Celular longe e uma aba só 😉`, { type: 'ok' });
}

export function stopFocus() {
  flush();
  clearInterval(timer);
  session = null;
  renderWidget();
  notifyListeners();
}

export function togglePause() {
  if (!session) return;
  if (session.paused) {
    session.paused = false;
    session.endsAt = Date.now() + session.remainingMs;
    session.lastTick = Date.now();
  } else {
    tick();
    if (!session) return;
    session.paused = true;
    session.remainingMs = Math.max(0, session.endsAt - Date.now());
    flush();
  }
  renderWidget();
  notifyListeners();
}

export function initFocusWidget() {
  const box = document.getElementById('focus-widget');
  box.addEventListener('click', (e) => {
    const action = e.target.closest('[data-focus]')?.dataset.focus;
    if (action === 'pause') togglePause();
    if (action === 'stop') stopFocus();
  });
  window.addEventListener('beforeunload', flush);
}
