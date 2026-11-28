// O navegador ao lado de toda a tela principal: uma doca à direita, de qualquer tela (Estudar, Anotações, página do
// estudo…), aberta pelo 🌐 da barra lateral, pelo B na leitura e sozinha quando a Sinapse pergunta algo às IAs. É um só
// navegador para o app: a conversa com a IA e a página aberta continuam ao trocar de tela. Cada tela diz o que está
// aberto nela (setDockContext): o título vira sugestão de pesquisa e o estudo é o que "salvar ligado" usa.
import { createWebPanel } from './web-panel.js';
import { saveFromBrowser } from './web-save.js';

const listeners = new Set();
const contexts = [];
let panel = null;

const context = () => contexts[contexts.length - 1]?.() || {};

/** O navegador da doca (criado na primeira vez). */
export function dock() {
  if (panel) return panel;
  const layout = document.getElementById('layout');
  const view = document.getElementById('view');
  panel = createWebPanel(document.getElementById('web-dock'), {
    root: layout,
    split: document.getElementById('web-split'),
    prefsKey: 'estudoteca:web',
    // A largura que o navegador divide com a tela: do começo do conteúdo até a borda direita da janela.
    area: () => layout.getBoundingClientRect().right - view.getBoundingClientRect().left,
    context,
    onToggle: (open) => {
      document.getElementById('web-dock-button')?.classList.toggle('is-on', open);
      listeners.forEach((fn) => fn(open));
    },
    onSave: (kind, browser) => saveFromBrowser(kind, browser, context()),
  });
  return panel;
}

/** Avisa quando o navegador abre, fecha ou muda de largura. Devolve a função que para de avisar. */
export function onDockToggle(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A tela aberta diz o que mostra (fn() → { title, itemId }); a função devolvida desfaz, ao sair da tela. */
export function setDockContext(fn) {
  contexts.push(fn);
  return () => {
    const at = contexts.lastIndexOf(fn);
    if (at >= 0) contexts.splice(at, 1);
  };
}

/** Abre o navegador como ele estava na última vez (aberto ou fechado, na mesma página) e liga o botão 🌐. */
export function initDock() {
  const browser = dock();
  document.getElementById('web-dock-button')?.addEventListener('click', () => browser.toggle());
  browser.restore();
}
