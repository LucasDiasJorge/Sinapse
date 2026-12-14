// O fundo "Papel de parede" das janelas da Sinapse, como o Mica do Windows 11: o papel de parede (lido pelo host local),
// reduzido e desfocado, fica atrás da interface no mesmo lugar em que está na tela, sob uma camada da cor do tema. (O
// padrão é a aurora, só de CSS: styles/aurora.css e styles/sinapse-aurora.css.)
// A imagem pequena (uns 5 KB) fica no localStorage para o theme-boot.js pintar já no primeiro quadro.
const HOST = 'com.lucasjorge.estudoteca';
export const WALLPAPER_KEY = 'estudoteca:wallpaper';
const RECHECK_MS = 5 * 60 * 1000;
const WIDTH = 160;

const cached = () => {
  try {
    return JSON.parse(localStorage.getItem(WALLPAPER_KEY) || 'null');
  } catch {
    return null;
  }
};

async function ask(message) {
  const reply = await chrome.runtime.sendNativeMessage(HOST, { id: 1, type: 'systemWallpaper', ...message });
  if (!reply?.ok) throw new Error(reply?.error || 'O host não respondeu.');
  return reply;
}

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A imagem reduzida e já desfocada: ampliada pelo CSS, vira manchas suaves de cor, sem custo para desenhar. */
async function reduce(blob) {
  const bitmap = await createImageBitmap(blob);
  const height = Math.max(1, Math.round((WIDTH * bitmap.height) / bitmap.width));
  const canvas = new OffscreenCanvas(WIDTH, height);
  const ctx = canvas.getContext('2d');
  ctx.filter = 'blur(3px) saturate(1.35)';
  // Um pouco além das bordas: senão o desfoque escurece os cantos.
  ctx.drawImage(bitmap, -8, -8, WIDTH + 16, height + 16);
  bitmap.close();
  return blobToDataUrl(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }));
}

/** O valor de --wallpaper guardado: a imagem, a cor sólida do Windows, ou nada (fica o degradê da cor de destaque). */
export function wallpaperCss(value = cached()) {
  if (value?.url) return `url("${value.url}")`;
  if (value?.color) return `linear-gradient(${value.color}, ${value.color})`;
  return '';
}

function paint(root, value = cached()) {
  const css = wallpaperCss(value);
  if (css) root.style.setProperty('--wallpaper', css);
  else root.style.removeProperty('--wallpaper');
}

/** Pergunta o papel de parede ao host (no máximo a cada 5 min) e guarda a versão reduzida se ele mudou. */
export async function refreshWallpaper({ force = false } = {}) {
  const known = cached();
  if (!force && known && Date.now() - (known.at || 0) < RECHECK_MS) return known;
  let reply;
  try {
    reply = await ask({ known: known?.key || '' });
  } catch {
    return known;
  }
  let value;
  if (reply.unchanged) value = { ...known, at: Date.now() };
  else if (reply.kind === 'color') value = { key: `cor:${reply.color}`, color: reply.color, at: Date.now() };
  else if (reply.kind !== 'image') value = { key: 'nenhum', at: Date.now() };
  else {
    const parts = [reply.data];
    const { key, mime } = reply;
    while (reply.next != null) {
      reply = await ask({ offset: reply.next });
      if (reply.key !== key) return known;
      parts.push(reply.data);
    }
    const bytes = Uint8Array.from(atob(parts.join('')), (char) => char.charCodeAt(0));
    value = { key, url: await reduce(new Blob([bytes], { type: mime })), at: Date.now() };
  }
  localStorage.setItem(WALLPAPER_KEY, JSON.stringify(value));
  return value;
}

/** Posição da área da página na tela, para o papel de parede ficar alinhado com o de verdade atrás da janela. */
function place(win) {
  const root = win.document.documentElement;
  const { screen } = win;
  const border = Math.max(0, (win.outerWidth - win.innerWidth) / 2);
  const left = win.screenX + border - (screen.availLeft || 0);
  const top = win.screenY + Math.max(0, win.outerHeight - win.innerHeight - border) - (screen.availTop || 0);
  const values = { '--wall-x': `${Math.round(-left)}px`, '--wall-y': `${Math.round(-top)}px`, '--wall-w': `${screen.width}px`, '--wall-h': `${screen.height}px` };
  for (const [name, value] of Object.entries(values)) if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
}

/**
 * Mantém o fundo da janela win alinhado com a tela, enquanto ela estiver aberta.
 * A janela não avisa quando é arrastada: a posição é conferida duas vezes por segundo, só com ela visível.
 */
export function trackWindow(win = window) {
  place(win);
  const timer = setInterval(() => {
    if (win.closed) clearInterval(timer);
    else if (win.document.visibilityState === 'visible') place(win);
  }, 500);
  return () => clearInterval(timer);
}

/**
 * Liga o papel de parede nesta janela: imagem guardada já, a do Windows conferida ao abrir e ao voltar. Devolve a
 * função que desliga (ao trocar para a aurora ou o fundo sólido).
 */
export function watchBackdrop() {
  const root = document.documentElement;
  paint(root);
  const untrack = trackWindow(window);
  const refresh = () => refreshWallpaper().then((value) => root.dataset.wallpaper != null && paint(root, value));
  const onStorage = (event) => {
    if (event.key === WALLPAPER_KEY) paint(root);
  };
  refresh();
  window.addEventListener('focus', refresh);
  window.addEventListener('storage', onStorage);
  return () => {
    untrack();
    window.removeEventListener('focus', refresh);
    window.removeEventListener('storage', onStorage);
    root.style.removeProperty('--wallpaper');
  };
}
