import { escapeHtml, parseClock } from './util.js';

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})\s*([\w#+.-]*)\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR_RE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE_RE = /^\s{0,3}>/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
// Comentário HTML (<!-- … -->), como as marcas de página dos .md convertidos de PDF: não aparece na leitura.
const COMMENT_RE = /^\s*<!--/;
const IMAGE_RE = /!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/g;

function safeLink(url, { image = false } = {}) {
  const value = String(url || '').trim();
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (!image && value.startsWith('#/')) return value;
  if (image && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml);base64,/i.test(value)) return value;
  return '';
}

/** Um endereço de imagem do próprio computador, relativo ao .md (image.png, ./img/a.png, ../b.svg): sem ?, # nem %20. */
export function localImagePath(url) {
  const value = String(url || '').trim();
  if (!value || /^[a-z][\w+.-]*:/i.test(value) || value.startsWith('//') || value.startsWith('#')) return '';
  const path = value.split(/[?#]/)[0].replace(/\\/g, '/');
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** As imagens locais que o .md mostra (![](…)), como estão escritas, sem repetir. */
export function markdownImageRefs(source) {
  return [...new Set([...String(source || '').matchAll(IMAGE_RE)].map((m) => m[2]).filter(localImagePath))];
}

const pathParts = (path) =>
  String(path || '')
    .replace(/\\/g, '/')
    .toLowerCase()
    .split('/')
    .reduce((parts, part) => (part === '..' ? parts.slice(0, -1) : part && part !== '.' ? [...parts, part] : parts), []);

/**
 * A imagem ref do .md entre os arquivos que vieram junto com ele ([{ name, path }]; path com as pastas, quando a pasta
 * foi arrastada): pelo caminho a partir da pasta do .md; senão, pelo nome (com mais de uma do mesmo nome, a de caminho
 * mais parecido). markdownPath: o caminho do .md entre esses arquivos.
 */
export function findImageFile(ref, files, markdownPath = '') {
  const path = localImagePath(ref);
  if (!path) return null;
  const wanted = pathParts(`${pathParts(markdownPath).slice(0, -1).join('/')}/${path}`).join('/');
  const exact = files.find((f) => pathParts(f.path || f.name).join('/') === wanted);
  if (exact) return exact;
  const wantedParts = pathParts(path);
  const name = wantedParts.at(-1);
  const shared = (f) => {
    const parts = pathParts(f.path || f.name);
    let n = 0;
    while (n < parts.length && n < wantedParts.length && parts.at(-1 - n) === wantedParts.at(-1 - n)) n++;
    return n;
  };
  return files.filter((f) => pathParts(f.name).at(-1) === name).sort((a, b) => shared(b) - shared(a))[0] || null;
}

function formatEmphasis(s) {
  return s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/==(?=\S)([\s\S]*?\S)==/g, '<mark>$1</mark>')
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
}

function inline(text, opts) {
  const tokens = [];
  const stash = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = String(text);
  s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, ticks, code) => stash(`<code>${escapeHtml(code.trim())}</code>`));
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~>=])/g, (_, ch) => stash(escapeHtml(ch)));
  s = s.replace(IMAGE_RE, (all, alt, url, title) => {
    const safe = safeLink(url, { image: true }) || opts.resolveImage?.(url) || '';
    if (safe) return stash(`<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy" referrerpolicy="no-referrer">`);
    // Imagem do computador que não veio com o .md: um aviso no lugar dela, em vez da sintaxe crua.
    const local = opts.resolveImage && localImagePath(url);
    if (local) return stash(`<span class="md-img-missing" title="Esta imagem não veio com o .md. Importe o .md junto com as imagens (ou arraste a pasta) para ela aparecer.">🖼 ${escapeHtml(alt || local.split('/').pop())}</span>`);
    return all;
  });
  s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, target, label) => {
    const resolved = opts.resolveWiki?.(target.trim());
    if (resolved) return stash(`<a href="#/item/${encodeURIComponent(resolved.id)}" class="wikilink">${escapeHtml((label || resolved.title).trim())}</a>`);
    return stash(`<span class="wikilink missing" title="Item não encontrado">${escapeHtml((label || target).trim())}</span>`);
  });
  s = s.replace(/\[([^\]]+)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (all, label, url) => {
    const safe = safeLink(url);
    if (!safe) return opts.linkLabels ? stash(formatEmphasis(escapeHtml(label))) : all;
    const external = !safe.startsWith('#/');
    return stash(`<a href="${escapeHtml(safe)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${formatEmphasis(escapeHtml(label))}</a>`);
  });
  if (opts.timestamps) {
    s = s.replace(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g, (all, clock) => {
      const seconds = parseClock(clock);
      return Number.isFinite(seconds) ? stash(`<button type="button" class="ts" data-seek="${seconds}" title="Ir para ${clock} no vídeo">${clock}</button>`) : all;
    });
  }
  s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (all, url) => stash(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`));
  s = s.replace(/\bhttps?:\/\/[^\s<>()]*[^\s<>().,;:!?'"]/g, (url) => stash(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`));
  s = formatEmphasis(escapeHtml(s));
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => tokens[Number(n)]);
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim());
}

function isTableStart(lines, i) {
  return lines[i].includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1]);
}

function isBlockStart(lines, i) {
  const line = lines[i];
  return COMMENT_RE.test(line) || FENCE_RE.test(line) || HEADING_RE.test(line) || HR_RE.test(line) || QUOTE_RE.test(line) || LIST_RE.test(line) || isTableStart(lines, i);
}

function renderTable(lines, start, opts) {
  const header = splitRow(lines[start]);
  const aligns = splitRow(lines[start + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitRow(lines[i++]));
  const cell = (tag, text, idx) => `<${tag}${aligns[idx] ? ` class="align-${aligns[idx]}"` : ''}>${inline(text || '', opts)}</${tag}>`;
  const head = `<thead><tr>${header.map((c, idx) => cell('th', c, idx)).join('')}</tr></thead>`;
  const body = rows.map((r) => `<tr>${header.map((_, idx) => cell('td', r[idx], idx)).join('')}</tr>`).join('');
  return { html: `<div class="table-wrap"><table>${head}<tbody>${body}</tbody></table></div>`, next: i };
}

function renderList(lines, start, opts) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j < lines.length && LIST_RE.test(lines[j])) {
        i = j;
        continue;
      }
      break;
    }
    const m = line.match(LIST_RE);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10) || 1, text: m[3] });
      i++;
    } else if (/^\s+\S/.test(line) && items.length && !isBlockStart(lines, i)) {
      items[items.length - 1].text += `\n${line.trim()}`;
      i++;
    } else {
      break;
    }
  }

  let html = '';
  const stack = [];
  for (const item of items) {
    while (stack.length && item.indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().tag}>`;
    const tag = item.ordered ? 'ol' : 'ul';
    if (stack.length && item.indent === stack[stack.length - 1].indent && stack[stack.length - 1].tag !== tag) {
      html += `</li></${stack.pop().tag}>`;
    }
    const top = stack[stack.length - 1];
    if (!top || item.indent > top.indent) {
      html += `<${tag}${item.ordered && item.start !== 1 ? ` start="${item.start}"` : ''}>`;
      stack.push({ indent: item.indent, tag });
    } else {
      html += '</li>';
    }
    const task = item.text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
    const body = (task ? task[2] : item.text).split('\n').map((l) => inline(l, opts)).join('<br>');
    html += task
      ? `<li class="task"><input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> ${body}`
      : `<li>${body}`;
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return { html, next: i };
}

function renderBlocks(lines, opts) {
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (COMMENT_RE.test(line)) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      i++;
      continue;
    }
    let m = line.match(FENCE_RE);
    if (m) {
      const fence = m[1];
      const lang = m[2];
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) buf.push(lines[i++]);
      i++;
      html += `<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(buf.join('\n'))}</code></pre>`;
      continue;
    }
    if ((m = line.match(HEADING_RE))) {
      const level = m[1].length;
      html += `<h${level}>${inline(m[2], opts)}</h${level}>`;
      i++;
      continue;
    }
    if (HR_RE.test(line)) {
      html += '<hr>';
      i++;
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const buf = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) buf.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      html += `<blockquote>${renderBlocks(buf, opts)}</blockquote>`;
      continue;
    }
    if (LIST_RE.test(line)) {
      const res = renderList(lines, i, opts);
      html += res.html;
      i = res.next;
      continue;
    }
    if (isTableStart(lines, i)) {
      const res = renderTable(lines, i, opts);
      html += res.html;
      i = res.next;
      continue;
    }
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) buf.push(lines[i++]);
    html += `<p>${buf.map((l) => inline(l.trim(), opts)).join('<br>')}</p>`;
  }
  return html;
}

/**
 * Markdown → HTML seguro (todo texto é escapado; links só http(s), mailto e rotas internas #/).
 * opts.resolveWiki(alvo) → { id, title } | null resolve [[id]] e [[Título]]; opts.timestamps transforma [12:34] em botões;
 * opts.linkLabels mostra só o rótulo de links que não podem abrir aqui (caminhos relativos de um .md importado);
 * opts.resolveImage(endereço) → data URL das imagens locais que vieram com o .md (as outras viram um aviso).
 */
export function renderMarkdown(source, opts = {}) {
  return renderBlocks(String(source || '').replace(/\r\n?/g, '\n').split('\n'), opts);
}

/** Texto corrido de um Markdown (busca, contagem de palavras e classificação), sem a sintaxe. */
export function markdownToText(source) {
  return String(source || '')
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*<!--[\s\S]*?-->[ \t]*$/gm, '')
    .replace(/^[ \t]*(`{3,}|~{3,}).*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => label || target)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '')
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+(\[[ xX]\][ \t]+)?/gm, '')
    .replace(/\\\|/g, '\u0000')
    .replace(/[ \t]*\|[ \t]*/g, ' ')
    .replace(/\u0000/g, '|')
    .replace(/(\*\*|__|~~|==|`)/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>=])/g, '$1')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Documento .md importado como estudo: o título sai do frontmatter (title:) ou do "# Título" que abre o texto
 * (e deixa o corpo, porque o leitor já o mostra); sem nenhum dos dois, vem do nome do arquivo.
 * Devolve { title, body } com o corpo ainda em Markdown; title fica vazio se o documento não tiver um.
 */
export function parseMarkdownDocument(source) {
  let body = String(source || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let title = '';
  const front = body.match(/^---\n([\s\S]*?)\n(?:---|\.\.\.)\s*(?:\n|$)/);
  if (front) {
    body = body.slice(front[0].length);
    const m = front[1].match(/^title:\s*(.+?)\s*$/m);
    if (m) title = m[1].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  const heading = body.match(/^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/);
  if (heading && (!title || markdownToText(heading[1]) === title)) {
    title = markdownToText(heading[1]);
    body = body.slice(heading[0].length);
  }
  return { title, body: body.replace(/^\n+/, '') };
}

/** Alvos de [[links]] citados no texto (ids ou títulos), para desenhar conexões no grafo. */
export function wikiTargets(source) {
  return [...String(source || '').matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1].trim());
}
