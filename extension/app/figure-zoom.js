// Figuras ampliadas: clicar numa imagem ou num diagrama do texto abre a figura do tamanho da janela; clique ou Esc fecha.
// No livro, um diagrama largo fica do tamanho de uma coluna, pequeno demais para ler: ampliado, vira legível.
const FIGURES = 'img, .md-diagram';
// Quanto um diagrama (vetorial) pode crescer além do tamanho dele.
const MAX_SCALE = 3;
let overlay = null;

function close() {
  if (!overlay) return;
  overlay.remove();
  overlay = null;
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('hashchange', close);
}

// Esc fecha só a figura (antes de o leitor tratar a tecla e sair da leitura).
function onKey(event) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  close();
}

function open(figure) {
  close();
  const svg = figure.matches('.md-diagram') ? figure.querySelector('svg') : null;
  const clone = (svg || figure).cloneNode(true);
  if (svg) {
    const { width, height } = svg.viewBox.baseVal;
    if (width && height) {
      const scale = Math.min((innerWidth * 0.94) / width, (innerHeight * 0.9) / height, MAX_SCALE);
      Object.assign(clone.style, { width: `${width * scale}px`, height: `${height * scale}px`, maxWidth: 'none', maxHeight: 'none' });
    }
  }
  overlay = document.createElement('div');
  overlay.className = 'figure-zoom';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Figura ampliada');
  overlay.title = 'Clique ou Esc para fechar';
  overlay.append(clone);
  overlay.addEventListener('click', close);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', close);
}

/** Um clique numa figura dentro de root (fora de link e sem texto selecionado) abre a figura ampliada; devolve se abriu. */
export function zoomFigureOnClick(event, root) {
  const figure = event.target.closest?.(FIGURES);
  if (!figure || !root?.contains(figure) || figure.closest('a') || getSelection()?.toString()) return false;
  event.preventDefault();
  open(figure);
  return true;
}

export const closeFigureZoom = close;
