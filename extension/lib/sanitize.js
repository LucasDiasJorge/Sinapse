// Sanitizador por lista de permissões para o HTML de artigos (a CSP da extensão já bloqueia scripts; isto é defesa extra).
const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'del', 'details', 'dfn', 'div',
  'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'ins', 'kbd',
  'li', 'main', 'mark', 'ol', 'p', 'picture', 'pre', 'q', 's', 'samp', 'section', 'small', 'source', 'span', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var',
]);
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select',
  'textarea', 'svg', 'math', 'canvas', 'template', 'link', 'meta', 'base', 'audio', 'video', 'nav', 'dialog',
]);
const TAG_ATTRS = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height', 'srcset', 'sizes'],
  source: ['srcset', 'type', 'media', 'sizes'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan', 'scope'],
  ol: ['start', 'reversed', 'type'],
  li: ['value'],
  time: ['datetime'],
  details: ['open'],
  blockquote: ['cite'],
  q: ['cite'],
  abbr: ['title'],
  section: ['data-chat-role'],
  span: ['class', 'title'],
  code: ['class'],
  pre: ['class', 'data-lang'],
};
const GLOBAL_ATTRS = ['lang', 'dir'];
const LAZY_SRC = ['data-src', 'data-lazy-src', 'data-original', 'data-srcset'];

function resolveUrl(value, base, { allowData = false } = {}) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (allowData && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml);base64,/i.test(raw)) return raw;
  try {
    const url = new URL(raw, base);
    return /^(https?|mailto):$/.test(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function sanitizeSrcset(value, base) {
  const parts = String(value || '').split(',').map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const [url, descriptor] = part.split(/\s+/, 2);
    const safe = resolveUrl(url, base);
    if (!safe || /^mailto:/i.test(safe)) return '';
    out.push(descriptor ? `${safe} ${descriptor}` : safe);
  }
  return out.join(', ');
}

function copyAttributes(src, dst, tag, base) {
  const allowed = [...(TAG_ATTRS[tag] || []), ...GLOBAL_ATTRS];
  for (const name of allowed) {
    let value = src.getAttribute(name);
    if (tag === 'img' && name === 'src' && !value) value = LAZY_SRC.map((a) => src.getAttribute(a)).find(Boolean) || '';
    if (value == null || value === '') continue;
    if (name === 'href' || name === 'src' || name === 'cite') {
      value = resolveUrl(value, base, { allowData: tag === 'img' });
      if (!value) continue;
    } else if (name === 'srcset') {
      value = sanitizeSrcset(value, base);
      if (!value) continue;
    } else if (name === 'class') {
      // Só as classes que o próprio app usa: a linguagem do código e as do Markdown importado (md-…).
      value = value.split(/\s+/).filter((c) => /^(language|lang)-[\w+#.-]+$|^md-[\w-]+$/.test(c)).join(' ');
      if (!value) continue;
    } else if (name.startsWith('data-')) {
      if (!/^[\w+#.-]{1,25}$/.test(value)) continue;
    } else if (['width', 'height', 'colspan', 'rowspan', 'start', 'value'].includes(name)) {
      if (!/^\d{1,5}$/.test(value)) continue;
    }
    dst.setAttribute(name, value);
  }
}

function walk(src, dst, ctx) {
  for (const node of [...src.childNodes]) {
    if (ctx.budget-- <= 0) return;
    if (node.nodeType === Node.TEXT_NODE) {
      dst.append(ctx.doc.createTextNode(node.data));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = node.tagName.toLowerCase();
    if (DROP_WITH_CONTENT.has(tag)) {
      if (tag === 'iframe' || tag === 'video') {
        const href = resolveUrl(node.getAttribute('src') || node.querySelector?.('source')?.getAttribute('src'), ctx.base);
        if (href && !/^mailto:/i.test(href)) {
          const p = ctx.doc.createElement('p');
          const a = ctx.doc.createElement('a');
          a.href = href;
          a.textContent = `▶ Conteúdo incorporado: ${new URL(href).hostname}`;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          p.append(a);
          dst.append(p);
        }
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      walk(node, dst, ctx);
      continue;
    }
    if (tag === 'a') {
      const href = resolveUrl(node.getAttribute('href'), ctx.base);
      if (!href || href.split('#')[0] === ctx.base.split('#')[0]) {
        walk(node, dst, ctx);
        continue;
      }
    }
    const el = ctx.doc.createElement(tag);
    copyAttributes(node, el, tag, ctx.base);
    if (tag === 'a') {
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    }
    if (tag === 'img') {
      if (!el.getAttribute('src') && !el.getAttribute('srcset')) continue;
      el.setAttribute('loading', 'lazy');
      el.setAttribute('referrerpolicy', 'no-referrer');
    }
    walk(node, el, ctx);
    dst.append(el);
  }
}

/** Devolve HTML seguro para inserir no leitor. Links internos (#âncora) viram texto para não mexer no roteador. */
export function sanitizeHtml(html, baseUrl) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(html || '')}</body>`, 'text/html');
  const out = doc.createElement('div');
  walk(doc.body, out, { doc, base: baseUrl || 'https://invalid.local/', budget: 200000 });
  return out.innerHTML;
}
