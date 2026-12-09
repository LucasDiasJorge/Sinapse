// Barra de título compacta do app da área de trabalho (a janela --app do Chrome). Uma extensão não pode trocar a barra
// de título do Chrome; por isso a janela fica com o conteúdo encostado no topo da área de trabalho e a barra do Chrome
// logo acima dele: escondida atrás da barra de tarefas (se ela estiver no topo) ou, sem nada reservado no topo,
// acima da borda da tela, onde não aparece. Vale em qualquer monitor, desde que nenhum outro esteja logo acima dele.
// Encaixada assim, a janela ocupa a área de trabalho inteira (o "maximizado": o maximizar do Chrome e do Windows vira
// isto, porque o Chrome não deixa mexer na posição de uma janela maximizada) ou só parte da largura, com a altura toda
// (o "restaurado", e também as janelas que o Windows encaixa numa metade ou num terço da tela). Fica só a barra de
// título da Sinapse (titlebar.js, no jeito da do VS Code), que ganha aqui os botões do Windows 11: minimizar, maximizar
// ou restaurar, e fechar. Como na barra do Windows, arrastar a barra leva a janela junto: encaixada, ela corre na
// horizontal; puxada para baixo, ela se solta e fica livre (só aí a barra do Chrome volta); soltar no topo da tela
// maximiza. O clique duplo maximiza ou restaura. O Windows não deixa uma janela normal mais alta que a área de todos os
// monitores juntos: num monitor tão alto quanto essa área, a janela encaixada ficaria mais curta que a tela, e o host
// (host/window.ps1) a estica até a borda de baixo. O host também tira dela a borda colorida e os cantos arredondados do
// Windows 11, como numa maximizada.
import * as store from './store.js';
import { raw } from '../lib/dom.js';

const HOST = 'com.lucasjorge.estudoteca';
const INSETS_KEY = 'estudoteca:frame-insets';
const CAPTION_KEY = 'estudoteca:frame-caption';
const DOCKED_KEY = 'estudoteca:frame-docked';
const RESTORED_KEY = 'estudoteca:frame-restored';
// Bordas de uma janela normal do Chrome no Windows 11: a invisível (para redimensionar), a barra de título e a de baixo.
const DEFAULT_INSETS = { side: 8, top: 31, bottom: 8 };
// Uma barra mais alta que isso no topo não é a barra de tarefas.
const MAX_TOP_BAR = 80;
// Quanto o ponteiro anda na faixa antes de virar um arrasto da janela.
const DRAG_START = 6;
// Quanto puxar a barra para baixo, com a janela encaixada, para ela se soltar do topo (como no Windows).
const PULL = 48;
// Por quanto tempo a medida da barra do Chrome pelo ponteiro tem de se repetir, com a janela parada (ver calibrate).
const STEADY = 250;
// A janela restaurada: a largura (fração da área de trabalho, no centro) até a pessoa mudá-la, e os limites.
const RESTORED_WIDTH = 0.7;
const MIN_RESTORED = 760;
const MAX_RESTORED = 0.92;
// Encaixada: na área de trabalho inteira ou só em parte da largura.
const FULL = 'full';
const PARTIAL = 'partial';

let windowId = null;
// O estado da janela na última conferência (normal, maximized, minimized, fullscreen).
let windowState = '';
let busy = false;
let timer = 0;
// Os monitores (chrome.system.display), para saber em qual a janela está e se há outro logo acima dele.
let displays = [];
// A primeira conferência, com o app abrindo.
let opening = true;
// A altura (em pixels reais) em que o Windows deixou a janela encaixada, mais curta que o pedido: se ela voltar a essa
// altura (o Chrome a moveu num arrasto), o host a estica de novo.
let clampedPx = 0;
// O último pedido de esticar que não deu certo (sem o host, ou a janela não foi achada): não é repetido.
let failedStretch = '';
let stretching = false;
// A janela anda com o ponteiro (os eventos dele não servem para medir a barra do Chrome).
let dragging = false;
// A barra do Chrome usada no último encaixe (ver calibrate).
let dockedTop = 0;
// A altura da barra do Chrome medida pelo ponteiro, por escala do monitor, e a última medida ainda não aceita (ver
// calibrate): a janela (posição, tamanho, escala) com a medida, e desde quando.
let captions = null;
let sample = null;
// A moldura que o host deu à janela (true: encaixada, sem borda e com cantos retos), os pedidos em fila, na ordem, e o
// último que não deu certo (não é repetido).
let framedAs = null;
let framing = Promise.resolve();
let failedFrame = '';

const enabled = () => store.settings().compactTitleBar !== false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, slack = 1) => Math.abs(a - b) <= slack;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Os botões da janela, na ordem e com os glifos do Windows 11 (Segoe Fluent Icons: E921 minimizar, E923 restaurar,
 * E922 maximizar, E8BB fechar). Só aparecem (pelo CSS) com a barra de título do Chrome escondida: maximizada, o do meio
 * restaura; restaurada, ele maximiza.
 */
export const windowControlsHtml = () =>
  raw(`<div class="window-controls" role="group" aria-label="Janela">
    <button class="wc wc-min" type="button" data-window="minimize" title="Minimizar" aria-label="Minimizar"><span aria-hidden="true">&#xE921;</span></button>
    <button class="wc wc-restore" type="button" data-window="restore" title="Restaurar (janela mais estreita)" aria-label="Restaurar"><span aria-hidden="true">&#xE923;</span></button>
    <button class="wc wc-max" type="button" data-window="maximize" title="Maximizar" aria-label="Maximizar"><span aria-hidden="true">&#xE922;</span></button>
    <button class="wc wc-close" type="button" data-window="close" title="Fechar" aria-label="Fechar"><span aria-hidden="true">&#xE8BB;</span></button>
  </div>`);

/** O monitor desta janela: o da área de trabalho que o Chrome dá a ela. */
const currentDisplay = () =>
  displays.find(({ workArea: w }) => near(w.left, screen.availLeft) && near(w.top, screen.availTop) && near(w.width, screen.availWidth) && near(w.height, screen.availHeight)) || null;

/**
 * Dá para esconder a barra de título neste monitor: no topo, ou há uma barra reservando espaço (a de estudo ou a de
 * tarefas), ou nada (a barra vai para cima da borda da tela, sem outro monitor logo acima para mostrá-la).
 */
function canHideTitleBar() {
  const display = currentDisplay();
  if (!display) {
    // Sem a lista dos monitores: só na tela principal (a que começa em 0,0).
    const s = screen;
    return s.availLeft >= 0 && s.availTop >= 0 && s.availLeft + s.availWidth <= s.width && s.availTop <= MAX_TOP_BAR;
  }
  const reserved = display.workArea.top - display.bounds.top;
  if (reserved > 0) return reserved <= MAX_TOP_BAR;
  const b = display.bounds;
  return !displays.some(({ bounds: o }) => o !== b && o.top < b.top && o.top + o.height > b.top - MAX_TOP_BAR && o.left < b.left + b.width && o.left + o.width > b.left);
}

const canDock = () => windowId != null && enabled() && canHideTitleBar();

async function loadDisplays() {
  try {
    displays = (await chrome.system?.display?.getInfo()) || [];
  } catch {
    displays = [];
  }
}

// As medidas mudam com a escala do monitor (100%, 200%…): cada escala tem as suas.
const scaled = (key) => `${key}:${devicePixelRatio}`;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

/** A altura da barra do Chrome (com a borda de cima) medida pelo ponteiro nesta escala, ou null (ver calibrate). */
function caption() {
  captions ??= readJson(CAPTION_KEY) || {};
  const top = captions[devicePixelRatio];
  return top > 0 && top < MAX_TOP_BAR ? top : null;
}

/**
 * As bordas desta janela agora (numa janela normal): a lateral invisível, a barra de título com a borda de cima e a de
 * baixo. Sem a barra medida pelo ponteiro, a conta supõe a borda de baixo igual à lateral (em 200%, erra por 1).
 */
const measured = () => {
  const side = Math.max(0, Math.round((outerWidth - innerWidth) / 2));
  const edges = outerHeight - innerHeight;
  const top = caption() ?? Math.max(0, edges - side);
  return { side, top, bottom: Math.max(0, edges - top) };
};

function savedInsets() {
  const value = readJson(scaled(INSETS_KEY));
  const insets = value && value.top > 0 && value.top < MAX_TOP_BAR && value.side >= 0 && value.side < 30 ? { bottom: value.side, ...value } : DEFAULT_INSETS;
  const top = caption();
  // A barra medida pelo ponteiro vale mais que a guardada; a altura das bordas juntas é a mesma.
  return top == null ? insets : { ...insets, top, bottom: Math.max(0, insets.top + insets.bottom - top) };
}

/**
 * A barra do Chrome nem sempre tem um número inteiro de DIPs (em 200%, a janela tem 6,5 de borda lateral e 6 embaixo):
 * a conta pelas bordas erra então o topo do conteúdo por 1, e uma faixa da barra do Chrome fica à vista. Um evento do
 * ponteiro dá a origem exata do conteúdo na tela (screenY - clientY), e daí a altura de verdade da barra, guardada por
 * escala. A janela encaixada fora do lugar por isso encaixa de novo (ver check). Só valem movimentos de verdade (o
 * Chrome também manda um quando a janela anda por baixo do ponteiro parado), a mesma medida com a janela parada por um
 * tempo e só a correção do arredondamento: no meio de uma mudança (de lugar, de monitor), a posição, o tamanho e a escala
 * da janela ainda podem ser os velhos.
 */
function calibrate(event) {
  if (windowState !== 'normal' || busy || dragging || (!event.movementX && !event.movementY)) return;
  const side = Math.round((outerWidth - innerWidth) / 2);
  const left = Math.round(event.screenX - event.clientX - screenX);
  const top = Math.round(event.screenY - event.clientY - screenY);
  if (!near(left, side) || !near(top, outerHeight - innerHeight - side)) return;
  const geometry = `${screenX},${screenY},${outerWidth},${outerHeight},${innerWidth},${innerHeight},${devicePixelRatio},${top}`;
  const now = performance.now();
  if (sample?.geometry !== geometry) {
    sample = { geometry, at: now };
    return;
  }
  if (now - sample.at < STEADY || top === caption()) return;
  captions[devicePixelRatio] = top;
  localStorage.setItem(CAPTION_KEY, JSON.stringify(captions));
  schedule();
}

/**
 * Encaixada: o conteúdo começa no topo da área de trabalho (a barra do Chrome fica acima). Na largura toda, é a
 * maximizada, mesmo mais curta (ver stretch). '' = solta ou no maximizado do Chrome.
 */
function dockedKind() {
  if (windowState !== 'normal') return '';
  const { side, top } = measured();
  const left = screenX + side;
  if (!near(screenY + top, screen.availTop) || left < screen.availLeft - 1 || left + innerWidth > screen.availLeft + screen.availWidth + 1) return '';
  return near(innerWidth, screen.availWidth) ? FULL : PARTIAL;
}

/** O conteúdo não chega à borda de baixo da área de trabalho. */
const short = () => innerHeight < screen.availHeight - 1;

/** Com a barra do Chrome à vista e a altura toda da área de trabalho: encaixada pelo Windows numa parte da tela. */
const fullHeight = () => near(screenY, screen.availTop) && near(screenY + measured().top + innerHeight, screen.availTop + screen.availHeight, 2);

/** O conteúdo começa perto do topo da área de trabalho (ela mudou, ou o app reabriu, depois de encaixado). */
const nearTop = () => Math.abs(screenY + measured().top - screen.availTop) <= MAX_TOP_BAR;

/** A faixa da largura que o conteúdo ocupa agora, dentro da área de trabalho. */
function currentSpan() {
  const width = Math.min(innerWidth, screen.availWidth);
  return { left: clamp(screenX + measured().side, screen.availLeft, screen.availLeft + screen.availWidth - width), width };
}

function readRestored() {
  try {
    const value = JSON.parse(localStorage.getItem(RESTORED_KEY) || 'null');
    if (value && value.w > 0 && value.w <= 1 && value.x >= 0 && value.x < 1) return value;
  } catch {
    // ilegível: a padrão
  }
  return null;
}

/** Guarda onde a janela restaurada está (fração da área de trabalho), para restaurar no mesmo lugar. */
function rememberRestored() {
  const { left, width } = currentSpan();
  localStorage.setItem(RESTORED_KEY, JSON.stringify({ x: (left - screen.availLeft) / screen.availWidth, w: width / screen.availWidth }));
}

/**
 * A faixa da janela restaurada: a guardada (ou 70% no centro) ou, num arrasto, com o ponteiro (x na tela) na mesma
 * fração rx da largura em que ele pegou a janela.
 */
function restoredSpan(x = null, rx = 0.5) {
  const saved = readRestored();
  const area = screen.availWidth;
  const width = Math.round(clamp((saved ? saved.w : RESTORED_WIDTH) * area, Math.min(MIN_RESTORED, area), area * MAX_RESTORED));
  const left = x != null ? x - width * rx : screen.availLeft + (saved ? saved.x * area : (area - width) / 2);
  return { left: Math.round(clamp(left, screen.availLeft, screen.availLeft + area - width)), width };
}

/** A janela encaixada: o conteúdo na faixa (left, width) da tela, da borda de cima à de baixo da área de trabalho. */
const dockedBounds = (insets, { left, width }) => ({
  left: left - insets.side,
  top: screen.availTop - insets.top,
  width: width + 2 * insets.side,
  height: screen.availHeight + insets.top + insets.bottom,
});

/** O conteúdo começa exatamente no topo da área de trabalho. */
const atTop = () => screenY + measured().top === screen.availTop;

function render() {
  const root = document.documentElement;
  const kind = dockedKind();
  if (kind) root.setAttribute('data-frame-docked', kind);
  else root.removeAttribute('data-frame-docked');
  // Janela do app com a barra do Chrome à vista: o ícone dela já está lá.
  root.toggleAttribute('data-frame-floating', windowId != null && !kind && windowState !== 'fullscreen');
  if (windowId != null) frame(!!kind);
}

/**
 * Para o Windows 11, a janela encaixada ainda é uma janela normal: tem a borda colorida de 1 pixel e os cantos
 * arredondados, que sobram para fora da tela (a borda aparece como uma linha no monitor ao lado). O host tira os dois
 * enquanto ela está encaixada, como numa maximizada, e devolve quando ela se solta. Um pedido por vez, na ordem.
 */
function frame(docked) {
  if (docked === framedAs) return;
  framedAs = docked;
  framing = framing.then(async () => {
    const scale = devicePixelRatio;
    const request = { type: 'windowFrame', title: document.title, width: Math.round(outerWidth * scale), height: Math.round(outerHeight * scale), docked };
    const key = JSON.stringify(request);
    let reply = null;
    if (key !== failedFrame) {
      try {
        reply = await chrome.runtime.sendNativeMessage(HOST, { id: 1, ...request });
      } catch {
        // sem o host instalado
      }
    }
    if (reply?.framed) return;
    // Sem o host, ou a janela não foi achada (o título ou o tamanho mudou no caminho): o mesmo pedido não se repete, mas
    // a próxima conferência tenta de novo se algo mudou.
    failedFrame = key;
    if (framedAs === docked) framedAs = null;
  });
}

/**
 * O Windows não deixa uma janela normal mais alta que a área de todos os monitores juntos (mais as bordas). Num monitor
 * tão alto quanto essa área (o do notebook, ao lado do ultrawide mais baixo), a janela encaixada, com a barra do Chrome
 * acima da tela, fica mais curta que ela, com uma faixa vazia embaixo: o host estica a janela até a borda de baixo,
 * passando por cima desse limite. Sem o host, a faixa fica.
 */
async function stretch() {
  if (stretching || !short()) return;
  const scale = devicePixelRatio;
  const request = {
    type: 'windowStretch',
    title: document.title,
    width: Math.round(outerWidth * scale),
    height: Math.round(outerHeight * scale),
    to: Math.round((outerHeight + screen.availHeight - innerHeight) * scale),
  };
  const key = JSON.stringify(request);
  if (key === failedStretch) return;
  stretching = true;
  let reply = null;
  try {
    reply = await chrome.runtime.sendNativeMessage(HOST, { id: 1, ...request });
  } catch {
    // sem o host instalado
  } finally {
    stretching = false;
  }
  if (reply?.stretched) {
    await wait(160);
    return;
  }
  failedStretch = key;
  // O título mudou no meio do caminho (a pessoa trocou de página): tenta de novo, com o novo.
  if (document.title !== request.title) setTimeout(schedule, 300);
}

/**
 * Encaixa a janela: na área de trabalho inteira (FULL) ou na faixa span (PARTIAL; sem span, a da restaurada). Mais
 * curta que o pedido, o host a estica (grow: no meio de um arrasto, só no fim dele).
 */
async function dock(kind, span = null, { grow = true } = {}) {
  busy = true;
  try {
    const target = kind === FULL ? { left: screen.availLeft, width: screen.availWidth } : span || restoredSpan();
    let insets = savedInsets();
    let bounds = null;
    // A primeira tentativa usa a medida guardada; se o conteúdo não encaixar, mede as bordas reais e acerta.
    for (let attempt = 0; attempt < 3; attempt++) {
      bounds = dockedBounds(insets, target);
      await chrome.windows.update(windowId, { state: 'normal', ...bounds });
      windowState = 'normal';
      await wait(260);
      insets = measured();
      if (dockedKind() === kind && atTop()) {
        localStorage.setItem(scaled(INSETS_KEY), JSON.stringify(insets));
        break;
      }
    }
    dockedTop = measured().top;
    localStorage.setItem(DOCKED_KEY, kind);
    if (kind === PARTIAL) rememberRestored();
    if (dockedKind() && outerHeight < bounds.height - 1) {
      clampedPx = Math.round(outerHeight * devicePixelRatio);
      if (grow) await stretch();
    }
  } catch (error) {
    console.warn('Sinapse: não deu para esconder a barra de título', error);
  } finally {
    busy = false;
    render();
  }
}

/** Neste monitor a barra não pode ficar escondida (ou a pessoa desligou): maximizada normal, ou restaurada à vista. */
async function undock(kind) {
  localStorage.removeItem(DOCKED_KEY);
  if (kind === FULL) {
    await chrome.windows.update(windowId, { state: 'maximized' });
    return;
  }
  const { bottom } = measured();
  await chrome.windows.update(windowId, { top: screen.availTop, height: screen.availHeight + bottom });
}

const maximize = () => (canDock() ? dock(FULL) : chrome.windows.update(windowId, { state: 'maximized' }).catch(() => {}));
const restore = (span = null) => (canDock() ? dock(PARTIAL, span) : chrome.windows.update(windowId, { state: 'normal' }).catch(() => {}));

async function check() {
  if (busy || windowId == null) return;
  let win;
  try {
    win = await chrome.windows.get(windowId);
  } catch {
    return;
  }
  windowState = win.state;
  const first = opening;
  opening = false;
  const wanted = canDock();
  const remembered = localStorage.getItem(DOCKED_KEY) || '';
  if (win.state === 'maximized') {
    if (wanted) await dock(FULL);
  } else if (win.state === 'normal') {
    const kind = dockedKind();
    if (kind && !wanted) {
      await undock(kind);
    } else if (kind) {
      if (kind !== remembered) localStorage.setItem(DOCKED_KEY, kind);
      if (kind === PARTIAL) rememberRestored();
      // Mais curta que a área de trabalho: o app reabriu assim (encaixa de novo, com a altura toda) ou o Chrome a moveu
      // e o Windows a limitou de novo (ver stretch).
      if (short() && first) await dock(kind, kind === PARTIAL ? currentSpan() : null);
      else if (short() && near(Math.round(outerHeight * devicePixelRatio), clampedPx, 2)) await stretch();
      // A barra do Chrome medida pelo ponteiro corrigiu a conta (ver calibrate): encaixa de novo, no lugar exato.
      else if (!atTop() && measured().top !== dockedTop) await dock(kind, kind === PARTIAL ? currentSpan() : null);
    } else if (wanted && fullHeight()) {
      // O Windows encaixou a janela numa parte da tela (Win+←, os layouts de encaixe): a barra vai para cima da borda.
      await dock(PARTIAL, currentSpan());
    } else if (remembered && nearTop()) {
      // Estava encaixada e a área de trabalho mudou (a barra de tarefas mudou de lugar ou de tamanho), o app reabriu ou foi para
      // outro monitor (Win+Shift+←): encaixa de novo, do mesmo jeito.
      const whole = remembered === FULL && near(innerWidth, screen.availWidth, 2);
      if (wanted) await dock(whole ? FULL : PARTIAL, whole ? null : currentSpan());
      else if (whole) await undock(FULL);
      else localStorage.removeItem(DOCKED_KEY);
    } else if (remembered) {
      localStorage.removeItem(DOCKED_KEY);
    }
  }
  render();
}

const schedule = () => {
  clearTimeout(timer);
  timer = setTimeout(check, 180);
};

async function onControl(event) {
  const action = event.target.closest('[data-window]')?.dataset.window;
  if (!action || windowId == null) return;
  if (action === 'close') chrome.windows.remove(windowId);
  else if (action === 'minimize') chrome.windows.update(windowId, { state: 'minimized' });
  else if (action === 'restore') restore();
  else if (action === 'maximize') maximize();
}

/**
 * Arrastar a barra de título (fora dos botões, menus e busca) faz o que a barra do Windows faz. Encaixada, a janela
 * corre na horizontal (maximizada, ela antes se solta da largura toda, com o ponteiro no mesmo ponto da largura) e,
 * puxada para baixo, se solta do topo e segue o ponteiro, já com a barra do Chrome. Solta, ela segue o ponteiro, e
 * soltar no topo da tela maximiza (o Windows não percebe um arrasto feito pelo app). O clique duplo maximiza a janela
 * restaurada ou solta e restaura a maximizada.
 */
function initDrag(handle) {
  handle.addEventListener('dblclick', (event) => {
    if (windowId == null || event.target.closest('button, a, input')) return;
    const kind = document.documentElement.getAttribute('data-frame-docked');
    if (kind === FULL || (!kind && windowState === 'maximized')) restore();
    else if (windowState === 'normal') maximize();
  });
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || windowId == null || event.target.closest('button, a, input')) return;
    const kind = document.documentElement.getAttribute('data-frame-docked') || '';
    // Maximizada com a barra do Chrome (encaixe desligado): quem arrasta é a barra do Chrome.
    if (!kind && windowState !== 'normal') return;
    const start = { x: event.screenX, y: event.screenY };
    const origin = { left: screenX, top: screenY };
    const insets = savedInsets();
    const rx = clamp((start.x - screenX - measured().side) / innerWidth, 0.1, 0.9);
    // Encaixada, ela só corre na horizontal até ser puxada para baixo.
    let stuck = !!kind;
    let grip = null;
    let latest = start;
    let pending = 0;
    handle.setPointerCapture(event.pointerId);
    const place = () => {
      pending = 0;
      if (!grip || busy) return;
      const left = Math.round(latest.x - grip.dx);
      if (stuck) chrome.windows.update(windowId, { left: clamp(left, screen.availLeft - insets.side, screen.availLeft + screen.availWidth - outerWidth + insets.side) }).catch(() => {});
      else chrome.windows.update(windowId, { left, top: Math.round(latest.y - grip.dy) }).catch(() => {});
    };
    const move = (e) => {
      // O botão já foi solto, sem o pointerup chegar até aqui: o arrasto acaba (a janela não segue mais o ponteiro).
      if (!(e.buttons & 1)) {
        end();
        return;
      }
      latest = { x: e.screenX, y: e.screenY };
      if (!grip) {
        if (Math.hypot(latest.x - start.x, latest.y - start.y) < DRAG_START) return;
        dragging = true;
        if (kind === FULL) {
          const span = restoredSpan(latest.x, rx);
          grip = { dx: latest.x - (span.left - insets.side), dy: 0 };
          dock(PARTIAL, span, { grow: false });
        } else {
          grip = { dx: start.x - origin.left, dy: start.y - origin.top };
        }
      }
      if (stuck && latest.y - start.y > PULL) {
        // Puxada para baixo: solta do topo e segue o ponteiro também na vertical, sem pular.
        stuck = false;
        localStorage.removeItem(DOCKED_KEY);
        grip.dy = start.y + PULL - (screen.availTop - insets.top);
      }
      pending ||= requestAnimationFrame(place);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      cancelAnimationFrame(pending);
      dragging = false;
      if (!grip) return;
      place();
      if (!stuck && latest.y <= screen.availTop + 2) setTimeout(maximize, 60);
      else setTimeout(schedule, 120);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}

/** Só no app da área de trabalho (janela do tipo app); numa aba comum do Chrome, nada muda. */
export async function initWindowFrame() {
  const titlebar = document.getElementById('titlebar');
  titlebar?.querySelector('.tb-right')?.insertAdjacentHTML('beforeend', String(windowControlsHtml()));
  document.addEventListener('click', onControl);
  if (titlebar) initDrag(titlebar);
  const syncFocus = () => document.documentElement.classList.toggle('is-window-inactive', !document.hasFocus());
  window.addEventListener('focus', syncFocus);
  window.addEventListener('blur', () => setTimeout(syncFocus, 0));
  syncFocus();
  let win;
  try {
    win = await chrome.windows.getCurrent();
  } catch {
    return;
  }
  if (win?.type !== 'app') return;
  windowId = win.id;
  windowState = win.state;
  document.addEventListener('pointermove', calibrate, { passive: true });
  await loadDisplays();
  chrome.system?.display?.onDisplayChanged.addListener(() => loadDisplays().then(schedule));
  window.addEventListener('resize', schedule);
  // Voltar de minimizada não muda o tamanho: a conferência ao ganhar o foco atualiza o estado da janela.
  window.addEventListener('focus', schedule);
  screen.addEventListener?.('change', schedule);
  // A área de trabalho muda sem mexer numa janela normal (a barra de tarefas mudou de lugar ou de tamanho), e a janela muda de lugar
  // sem mudar de tamanho (a pessoa a arrastou pela borda): confere de tempos em tempos.
  let where = '';
  setInterval(() => {
    const now = `${screen.availLeft},${screen.availTop},${screen.availWidth},${screen.availHeight},${screenX},${screenY}`;
    if (now !== where) {
      where = now;
      schedule();
    }
  }, 1500);
  store.subscribe((change) => {
    if (change.meta) schedule();
  });
  render();
  schedule();
}
