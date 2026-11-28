// Diagramas Mermaid dos documentos .md (blocos ```mermaid): o código vira o desenho, nas cores do tema e na fonte do
// app. O mermaid é grande, então só carrega quando um texto tem diagrama; um diagrama com erro continua como código.
let loading = null;
let count = 0;

function loadMermaid() {
  loading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('lib/vendor/mermaid/mermaid.min.js');
    script.onload = () => (globalThis.mermaid ? resolve(globalThis.mermaid) : reject(new Error('o mermaid não carregou')));
    script.onerror = () => {
      loading = null;
      reject(new Error('o mermaid não carregou'));
    };
    document.head.append(script);
  });
  return loading;
}

/** Troca os blocos ```mermaid dentro de root pelos diagramas; devolve quantos desenhou. */
export async function renderDiagrams(root) {
  const blocks = [...(root?.querySelectorAll('pre > code.language-mermaid') || [])];
  if (!blocks.length) return 0;
  const mermaid = await loadMermaid();
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: document.documentElement.dataset.theme === 'light' ? 'default' : 'dark',
    fontFamily: getComputedStyle(root).fontFamily,
  });
  let drawn = 0;
  for (const code of blocks) {
    const pre = code.parentElement;
    if (!pre.isConnected) continue;
    const id = `md-diagram-${++count}`;
    try {
      const { svg } = await mermaid.render(id, code.textContent);
      const figure = document.createElement('figure');
      figure.className = 'md-diagram';
      figure.title = 'Clique para ampliar';
      figure.innerHTML = svg;
      pre.replaceWith(figure);
      drawn++;
    } catch (error) {
      pre.title = `O diagrama não pôde ser desenhado: ${error?.message || error}`;
      document.getElementById(`d${id}`)?.remove();
    }
  }
  return drawn;
}
