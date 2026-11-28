// Destaques com a CSS Custom Highlight API: marca trechos sem alterar o HTML do artigo/transcrição.
import { escapeHtml } from '../lib/util.js';

const HIGHLIGHT = 'estudoteca-hl';
const FOCUS = 'estudoteca-focus';
const WHITESPACE = /\s/;
const indexes = new WeakMap();

function buildIndex(root) {
  let flat = '';
  const nodes = [];
  const offsets = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const data = node.data;
    for (let i = 0; i < data.length; i++) {
      if (WHITESPACE.test(data[i])) continue;
      flat += data[i];
      nodes.push(node);
      offsets.push(i);
    }
  }
  return { flat, lower: flat.toLowerCase(), nodes, offsets, length: root.textContent.length };
}

function indexOf(root) {
  let idx = indexes.get(root);
  if (!idx || idx.length !== root.textContent.length) {
    idx = buildIndex(root);
    indexes.set(root, idx);
  }
  return idx;
}

/** Acha o trecho ignorando diferenças de espaços e quebras de linha (a seleção atravessa parágrafos). */
export function findRange(root, text) {
  const needle = String(text || '').replace(/\s+/g, '');
  if (needle.length < 2 || !root) return null;
  const idx = indexOf(root);
  let pos = idx.flat.indexOf(needle);
  if (pos < 0) pos = idx.lower.indexOf(needle.toLowerCase());
  if (pos < 0) return null;
  const end = pos + needle.length - 1;
  const range = document.createRange();
  range.setStart(idx.nodes[pos], idx.offsets[pos]);
  range.setEnd(idx.nodes[end], idx.offsets[end] + 1);
  return range;
}

export function applyHighlights(roots, texts) {
  if (!globalThis.CSS?.highlights) return 0;
  const ranges = [];
  for (const text of texts) {
    for (const root of roots) {
      if (!root?.isConnected) continue;
      const range = findRange(root, text);
      if (range) {
        ranges.push(range);
        break;
      }
    }
  }
  if (ranges.length) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
  else CSS.highlights.delete(HIGHLIGHT);
  return ranges.length;
}

export function flashText(roots, text) {
  for (const root of roots) {
    if (!root?.isConnected) continue;
    const range = findRange(root, text);
    if (!range) continue;
    range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (globalThis.CSS?.highlights) {
      CSS.highlights.set(FOCUS, new Highlight(range));
      setTimeout(() => CSS.highlights.delete(FOCUS), 2200);
    }
    return true;
  }
  return false;
}

export function clearHighlights() {
  globalThis.CSS?.highlights?.delete(HIGHLIGHT);
  globalThis.CSS?.highlights?.delete(FOCUS);
}

// ---------- barra de seleção ----------

let handler = null;
const bar = () => document.getElementById('selection-bar');

const hideBar = () => {
  const el = bar();
  if (el) el.hidden = true;
};

/**
 * handler: { zoneFor(node) → 'article' | 'transcript' | null, onAction(action, text, zone), extra?: [{ action, label,
 * title }] } (botões a mais, antes do copiar). null desliga a barra.
 */
export function setSelectionHandler(next) {
  handler = next;
  hideBar();
}

function showBar() {
  const el = bar();
  if (!handler || !el) return;
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) {
    hideBar();
    return;
  }
  const text = selection.toString().trim();
  const range = selection.getRangeAt(0);
  const zone = text.length >= 3 ? handler.zoneFor(range.commonAncestorContainer) : null;
  if (!zone) {
    hideBar();
    return;
  }
  el.innerHTML = `
    <button type="button" data-sel="highlight" title="Guardar como destaque">🖍 Destacar</button>
    <button type="button" data-sel="note" title="Citar nas notas">📝 Para as notas</button>
    <button type="button" data-sel="ai" title="Pedir para a IA explicar este trecho">✨ Explicar</button>
    ${(handler.extra || []).map((extra) => `<button type="button" data-sel="${escapeHtml(extra.action)}" title="${escapeHtml(extra.title || '')}">${escapeHtml(extra.label)}</button>`).join('')}
    <button type="button" data-sel="copy" title="Copiar">📋</button>`;
  el.hidden = false;
  const rect = range.getBoundingClientRect();
  const top = rect.top > 56 ? rect.top - el.offsetHeight - 8 : rect.bottom + 8;
  const left = Math.min(window.innerWidth - el.offsetWidth - 8, Math.max(8, rect.left + rect.width / 2 - el.offsetWidth / 2));
  el.style.top = `${Math.max(8, top)}px`;
  el.style.left = `${left}px`;
  el.dataset.text = text;
  el.dataset.zone = zone;
}

export function initSelectionBar() {
  const el = bar();
  document.addEventListener('mouseup', (e) => {
    if (el.contains(e.target)) return;
    setTimeout(showBar, 10);
  });
  document.addEventListener('keyup', (e) => {
    if (e.shiftKey) showBar();
  });
  document.addEventListener('mousedown', (e) => {
    if (!el.contains(e.target)) hideBar();
  });
  document.addEventListener('scroll', hideBar, true);
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    const action = e.target.closest('[data-sel]')?.dataset.sel;
    if (!action || !handler) return;
    handler.onAction(action, el.dataset.text, el.dataset.zone);
    getSelection()?.removeAllRanges();
    hideBar();
  });
}
