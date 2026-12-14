import { escapeHtml } from './util.js';
import { applyAccent, setAccentColor } from './accent.js';
import { PERF_KEY, applyPerformance, perfProfile } from './performance.js';
import { watchBackdrop } from './backdrop.js';

export class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new SafeHtml(String(value ?? ''));

function toHtml(value) {
  if (value == null || value === false || value === true) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(toHtml).join('');
  return escapeHtml(value);
}

/** Template HTML que escapa toda interpolação, exceto valores marcados com raw() ou gerados por html``. */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((chunk, i) => {
    out += chunk;
    if (i < values.length) out += toHtml(values[i]);
  });
  return new SafeHtml(out);
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/**
 * Tema claro/escuro/sépia (ou o do sistema) com a cor de destaque do Windows; lembrado para o theme-boot.js. A sépia é o
 * claro (data-theme="light") com o tom bege amarelado de data-tone="sepia", o meio-termo que cansa menos os olhos.
 */
export function applyTheme(theme) {
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  const root = document.documentElement;
  root.dataset.theme = resolved === 'light' || resolved === 'sepia' ? 'light' : 'dark';
  if (resolved === 'sepia') root.dataset.tone = 'sepia';
  else delete root.dataset.tone;
  try {
    localStorage.setItem('estudoteca:theme', theme === 'system' || theme === 'light' || theme === 'sepia' ? theme : 'dark');
  } catch {
    // localStorage indisponível: só o primeiro quadro da próxima abertura usa o tema padrão.
  }
  applyAccent(document.documentElement.dataset.theme);
}

/** Fonte da interface: a OpenDyslexic (padrão) ou a normal do Windows ('system'); lembrada para o theme-boot.js. */
export function applyFont(font) {
  const value = font === 'system' ? 'system' : 'opendyslexic';
  document.documentElement.dataset.font = value;
  try {
    localStorage.setItem('estudoteca:font', value);
  } catch {
    // localStorage indisponível: só o primeiro quadro da próxima abertura usa a fonte padrão.
  }
}

let lastAppearance = null;

/**
 * O perfil de desempenho deste computador, o tema, a cor de destaque e a fonte das configurações; backdrop: esta janela
 * pode ter o fundo translúcido (que o perfil "PC fraco" desliga).
 */
export function applyAppearance(settings, { backdrop = false } = {}) {
  if (!lastAppearance) {
    // O perfil trocado em outra janela (Configurações) vale aqui também, sem recarregar.
    addEventListener('storage', (event) => {
      if (event.key !== PERF_KEY || !lastAppearance) return;
      applyPerformance();
      if (lastAppearance.backdrop) applyBackdrop(lastAppearance.settings.backdrop);
    });
  }
  lastAppearance = { settings, backdrop };
  applyPerformance();
  setAccentColor(settings.accentColor);
  applyTheme(settings.theme);
  applyFont(settings.font);
  applyStyle(settings.style);
  if (backdrop) applyBackdrop(settings.backdrop);
}

/** O estilo visual: 'mono' (preto e branco minimalista, o padrão) ou 'aurora'. Lembrado para o theme-boot.js. */
export function applyStyle(style) {
  const value = style === 'aurora' ? 'aurora' : 'mono';
  document.documentElement.dataset.style = value;
  try {
    localStorage.setItem('estudoteca:style', value);
  } catch {
    // localStorage indisponível: só o primeiro quadro da próxima abertura usa o estilo padrão.
  }
}

let stopWallpaper = null;

/** O fundo guardado nas configurações: 'mica' (a aurora, o padrão), 'wallpaper' (o papel de parede) ou 'solid'. */
export const BACKDROPS = ['mica', 'wallpaper', 'solid'];

/**
 * Fundo translúcido, lembrado para o theme-boot.js: a aurora ('mica', o padrão), o papel de parede do Windows atrás da
 * interface ('wallpaper') ou sólido. No perfil "PC fraco", sempre sólido (nem pede o papel de parede ao host).
 */
export function applyBackdrop(backdrop) {
  const chosen = BACKDROPS.includes(backdrop) ? backdrop : 'mica';
  const value = !perfProfile().wallpaper ? 'solid' : chosen;
  try {
    localStorage.setItem('estudoteca:backdrop', value);
  } catch {
    // localStorage indisponível: só o primeiro quadro da próxima abertura usa o fundo padrão.
  }
  const root = document.documentElement;
  if (value !== 'wallpaper' && stopWallpaper) {
    stopWallpaper();
    stopWallpaper = null;
  }
  if (value === 'solid') {
    delete root.dataset.backdrop;
    delete root.dataset.wallpaper;
    return;
  }
  root.dataset.backdrop = 'mica';
  if (value === 'mica') {
    delete root.dataset.wallpaper;
    return;
  }
  root.dataset.wallpaper = '';
  stopWallpaper ??= watchBackdrop();
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export async function sendMessage(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (response?.error) throw new Error(response.error);
  return response;
}

/** Miniatura quebrada vira o ícone do site (data-fallback), sem handlers inline, que a CSP bloqueia. */
export function installImageFallback() {
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || !img.dataset.fallback || img.dataset.failed) return;
      img.dataset.failed = '1';
      img.src = img.dataset.fallback;
      img.classList.add('is-fallback');
    },
    true,
  );
}
