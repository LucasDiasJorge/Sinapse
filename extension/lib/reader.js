import { wordCount } from './util.js';

/** Baixa a página (com seus cookies, para conteúdos que exigem login) e extrai o texto principal com o Readability. */
export async function fetchArticle(url) {
  let res;
  try {
    res = await fetch(url, { credentials: 'include', redirect: 'follow' });
  } catch {
    throw new Error('Não consegui baixar a página (sem conexão ou bloqueada).');
  }
  if (!res.ok) throw new Error(`O site respondeu ${res.status}.`);
  const type = res.headers.get('content-type') || '';
  if (/pdf/i.test(type)) throw Object.assign(new Error('Este conteúdo é um PDF: use a aba "Página original".'), { code: 'pdf' });
  if (type && !/html|xml|text\/plain/i.test(type)) throw new Error(`Formato não suportado no leitor (${type.split(';')[0]}).`);
  return extractArticleFromHtml(await res.text(), res.url || url);
}

export function extractArticleFromHtml(html, baseUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = baseUrl;
  doc.head.prepend(base);
  const metaContent = (...names) => {
    for (const name of names) {
      const value = doc.querySelector(`meta[name="${name}" i], meta[property="${name}" i]`)?.getAttribute('content');
      if (value?.trim()) return value.trim();
    }
    return '';
  };
  const meta = {
    title: metaContent('og:title') || doc.title || '',
    description: metaContent('description', 'og:description'),
    image: metaContent('og:image'),
    siteName: metaContent('og:site_name'),
  };
  const Readability = globalThis.Readability;
  if (typeof Readability !== 'function') throw new Error('O extrator de artigos (Readability) não carregou.');
  const parsed = new Readability(doc, { charThreshold: 300 }).parse();
  const text = String(parsed?.textContent || '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
  if (text.length < 200) throw new Error('Não encontrei um texto principal nesta página (talvez ela dependa de JavaScript ou de login).');
  return {
    meta,
    article: {
      html: parsed.content || '',
      text,
      title: parsed.title || meta.title,
      byline: parsed.byline || '',
      siteName: parsed.siteName || meta.siteName,
      lang: parsed.lang || '',
      excerpt: parsed.excerpt || '',
      wordCount: wordCount(text),
      source: 'fetch',
      fetchedAt: Date.now(),
    },
  };
}
