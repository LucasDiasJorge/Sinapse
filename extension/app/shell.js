// A casca da tela principal, no jeito do Notion: barra lateral redimensionável (arraste a borda; duplo clique volta ao
// padrão) e recolhível (o botão dela na barra de título, o menu Exibir ou Ctrl+\). Recolhida, ela aparece por cima ao
// encostar o mouse na borda esquerda. No modo imersivo (a leitura da aba Estudar), ela some da mesma forma, sem mudar a
// preferência guardada.
const WIDTH_KEY = 'estudoteca:sidebar-width';
const COLLAPSED_KEY = 'estudoteca:sidebar-collapsed';
const MIN_WIDTH = 200;
const MAX_WIDTH = 440;
const DEFAULT_WIDTH = 240;
const PEEK_EDGE = 14;

const layout = () => document.getElementById('layout');
const hidden = () => layout().classList.contains('is-collapsed') || layout().classList.contains('is-immersive');
const clampWidth = (value) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value) || DEFAULT_WIDTH));

function setWidth(value, save = false) {
  const width = clampWidth(value);
  layout().style.setProperty('--side-w', `${width}px`);
  if (save) localStorage.setItem(WIDTH_KEY, String(width));
}

function setPeek(on) {
  layout().classList.toggle('is-peek', on && hidden());
}

export function setCollapsed(on) {
  layout().classList.toggle('is-collapsed', on);
  setPeek(false);
  localStorage.setItem(COLLAPSED_KEY, on ? '1' : '');
}

/** Modo imersivo: a barra lateral sai de cena (a aba Estudar liga ao abrir um texto e desliga ao sair). */
export function setImmersive(on) {
  layout().classList.toggle('is-immersive', on);
  setPeek(false);
}

export function toggleSidebar() {
  if (layout().classList.contains('is-immersive')) setPeek(!layout().classList.contains('is-peek'));
  else setCollapsed(!layout().classList.contains('is-collapsed'));
}

function initResize() {
  const handle = document.getElementById('sidebar-resizer');
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    layout().classList.add('is-resizing');
    const move = (e) => setWidth(e.clientX);
    const end = (e) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      layout().classList.remove('is-resizing');
      setWidth(e.clientX, true);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('dblclick', () => setWidth(DEFAULT_WIDTH, true));
}

function initPeek() {
  const sidebar = document.getElementById('sidebar');
  let leaveTimer = null;
  document.addEventListener('mousemove', (event) => {
    if (!hidden()) return;
    if (event.clientX <= PEEK_EDGE) {
      clearTimeout(leaveTimer);
      setPeek(true);
    }
  });
  sidebar.addEventListener('mouseenter', () => clearTimeout(leaveTimer));
  sidebar.addEventListener('mouseleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => setPeek(false), 250);
  });
  // Escolher uma tela na barra espiada a recolhe de novo.
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('a[href^="#/"]')) setPeek(false);
  });
}

export function initShell() {
  setWidth(Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH);
  layout().classList.toggle('is-collapsed', localStorage.getItem(COLLAPSED_KEY) === '1');
  initResize();
  initPeek();
  document.addEventListener('keydown', (event) => {
    if (event.key === '\\' && (event.ctrlKey || event.metaKey) && !event.altKey) {
      event.preventDefault();
      toggleSidebar();
    }
  });
}
