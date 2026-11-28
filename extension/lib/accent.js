// Cor de destaque da Sinapse: a do Windows (o padrão) ou a escolhida nas Configurações (settings.accentColor). O host
// local lê a cor e a paleta do Windows no registro (host/system.js); a escolhida vira uma paleta de 7 tons aqui. A
// paleta em uso vira as variáveis CSS de cada tema, guardadas no localStorage para o lib/theme-boot.js pintar a cor
// certa já no primeiro quadro, no app, no painel lateral e na anotação. Sem host (outra máquina), o azul do Windows.
const HOST = 'com.lucasjorge.estudoteca';
// A paleta em uso (a que o theme-boot.js pinta).
export const ACCENT_KEY = 'estudoteca:accent';
// A paleta do Windows, lida pelo host (fica guardada também enquanto outra cor está escolhida).
const WINDOWS_KEY = 'estudoteca:accent-windows';
// A cor escolhida (#rrggbb), ou nada para seguir o Windows.
const CUSTOM_KEY = 'estudoteca:accent-custom';
const CHECKED_KEY = 'estudoteca:accent-checked';
const REFRESH_MS = 30_000;

// Paleta padrão do Windows, do tom mais claro ao mais escuro; a cor escolhida fica no meio (índice 3).
export const WINDOWS_PALETTE = Object.freeze(['#99ebff', '#4cc2ff', '#0091f8', '#0078d4', '#0067c0', '#003e92', '#001a68']);
const BASE = 3;
// O fundo de cada tema (--bg em styles/base.css): o texto em destaque precisa de contraste com ele.
const BACKGROUND = { dark: '#1c1c1e', light: '#ffffff' };
// Barra de título da janela de app (--bg-side em styles/base.css).
const TITLE_BAR = { dark: '#252527', light: '#eaeaed' };

const isHex = (value) => /^#[0-9a-f]{6}$/i.test(String(value));
const channels = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
const toHex = (rgb) => `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

function luminance(hex) {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre duas cores #rrggbb (1 a 21). */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const mix = (a, b, amount) => toHex(channels(a).map((channel, index) => channel + (channels(b)[index] - channel) * amount));

/** Paleta de 7 tons a partir de uma cor só, para quando o Windows não informa a dele. */
export const paletteFrom = (accent) => [0.6, 0.4, 0.2].map((t) => mix(accent, '#ffffff', t)).concat(accent, [0.15, 0.4, 0.65].map((t) => mix(accent, '#000000', t)));

/** Resposta do host → paleta de 7 tons, ou null se ele não souber a cor. */
export function paletteOf(response) {
  if (Array.isArray(response?.palette) && response.palette.length === 7 && response.palette.every(isHex)) return response.palette.map((c) => c.toLowerCase());
  return isHex(response?.accent) ? paletteFrom(response.accent.toLowerCase()) : null;
}

/**
 * Variáveis do tema para a paleta. --accent preenche (botão principal, item selecionado) e é a própria cor do
 * Windows, a não ser que suma no fundo escuro; --accent-ink é o tom legível como texto sobre o fundo (4,5:1);
 * --on-accent é o texto sobre o preenchimento; --accent-strong, o preenchimento ao passar o mouse.
 */
export function accentVars(palette, mode) {
  const dark = mode === 'dark';
  const bg = BACKGROUND[dark ? 'dark' : 'light'];
  // Para onde a cor ganha contraste com o fundo: tons mais claros no tema escuro, mais escuros no claro.
  const toward = dark ? -1 : 1;
  let fill = BASE;
  while (dark && fill > 0 && contrast(palette[fill], bg) < 2.5) fill--;
  let ink = BASE;
  while (contrast(palette[ink], bg) < 4.5 && palette[ink + toward]) ink += toward;
  const white = contrast('#ffffff', palette[fill]);
  return {
    '--accent': palette[fill],
    '--accent-strong': palette[fill + toward] ?? palette[fill],
    '--accent-ink': palette[ink],
    '--accent-2': dark ? palette[1] : palette[5],
    '--on-accent': white >= 4.5 || white >= contrast('#000000', palette[fill]) ? '#ffffff' : '#000000',
  };
}

function readPalette(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(value?.palette) && value.palette.length === 7 && value.palette.every(isHex) ? value.palette : null;
  } catch {
    return null;
  }
}

const customColor = () => {
  const value = localStorage.getItem(CUSTOM_KEY) || '';
  return isHex(value) ? value.toLowerCase() : '';
};

/** A paleta do Windows: a lida pelo host (antes desta versão, a guardada como a em uso) ou a padrão. */
const windowsPalette = () => readPalette(WINDOWS_KEY) ?? (customColor() ? null : readPalette(ACCENT_KEY)) ?? [...WINDOWS_PALETTE];

/** A paleta em uso: a da cor escolhida, ou a do Windows. */
const activePalette = () => (customColor() ? paletteFrom(customColor()) : windowsPalette());

/**
 * A cor escolhida nas Configurações (#rrggbb), ou '' para seguir o Windows. Só guarda: quem pinta é applyAccent (o
 * applyTheme chama). Devolve se mudou.
 */
export function setAccentColor(color) {
  const value = isHex(color) ? color.toLowerCase() : '';
  if (value === customColor()) return false;
  // A paleta em uso deixa de ser a do Windows: ela fica guardada antes (para "Windows" voltar a ela, mesmo sem host).
  if (value && !readPalette(WINDOWS_KEY)) localStorage.setItem(WINDOWS_KEY, JSON.stringify({ palette: windowsPalette() }));
  if (value) localStorage.setItem(CUSTOM_KEY, value);
  else localStorage.removeItem(CUSTOM_KEY);
  return true;
}

/** A cor de destaque do Windows (o tom do meio da paleta lida), para mostrar ao lado da escolhida. */
export const windowsAccent = () => windowsPalette()[BASE];

/** Guarda a paleta e as variáveis dos dois temas (estas, só para o primeiro quadro, no theme-boot.js). */
function remember(palette) {
  const value = { palette, vars: { dark: accentVars(palette, 'dark'), light: accentVars(palette, 'light') } };
  const text = JSON.stringify(value);
  if (localStorage.getItem(ACCENT_KEY) !== text) localStorage.setItem(ACCENT_KEY, text);
  return value;
}

const currentMode = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function paint(palette, mode) {
  for (const [name, value] of Object.entries(accentVars(palette, mode))) document.documentElement.style.setProperty(name, value);
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  meta.content = TITLE_BAR[mode];
}

/** Pinta a cor (a escolhida, a da última leitura do Windows ou a padrão) no tema atual e na barra de título do app. */
export function applyAccent(mode = currentMode()) {
  paint(remember(activePalette()).palette, mode);
}

/** Pergunta a cor ao Windows (no máximo a cada 30 s, entre app e painel) e repinta se ela mudou. */
export async function refreshAccent({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - Number(localStorage.getItem(CHECKED_KEY) || 0) < REFRESH_MS) return;
  localStorage.setItem(CHECKED_KEY, String(now));
  let palette = null;
  try {
    palette = paletteOf(await chrome.runtime.sendNativeMessage(HOST, { id: 1, type: 'systemAccent' }));
  } catch {
    // Host não instalado nesta máquina (ou antigo): fica a cor que já estava.
  }
  if (!palette || JSON.stringify(palette) === JSON.stringify(readPalette(WINDOWS_KEY))) return;
  localStorage.setItem(WINDOWS_KEY, JSON.stringify({ palette }));
  // Com outra cor escolhida, a do Windows só fica guardada (para quando voltar a segui-lo).
  applyAccent();
}

/** Segue a cor do Windows: lê ao abrir e ao voltar para a janela; outra tela da extensão que leu repinta esta também. */
export function watchAccent() {
  refreshAccent();
  window.addEventListener('focus', () => refreshAccent());
  // Só pinta, sem regravar o cache: duas telas com versões diferentes deste arquivo não ficam se respondendo.
  window.addEventListener('storage', (event) => {
    const palette = event.key === ACCENT_KEY && readPalette(ACCENT_KEY);
    if (palette) paint(palette, currentMode());
  });
}
