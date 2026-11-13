import { normalizeText, safeUrl, parseYouTubeUrl } from './util.js';
import { FALLBACK_CATEGORY } from './taxonomy.js';

const FIELD_WEIGHTS = { title: 4, tags: 3, url: 2, headings: 1.5, description: 1.5, channel: 1, content: 0.35 };
const FIELD_CAPS = { title: 2, tags: 2, url: 2, headings: 3, description: 3, channel: 1, content: 6 };
const MIN_CATEGORY_SCORE = 3;
const MAX_SUBCATEGORIES = 4;
const CROSS_CATEGORY_SUB_SCORE = 4;
const HINT_BONUS = 5;

export function tokenize(text) {
  return normalizeText(text)
    .replace(/[^a-z0-9#+.]+/g, ' ')
    .split(' ')
    .map((token) => {
      const t = token.replace(/\.+$/, '');
      return t === '.net' ? t : t.replace(/^\.+/, '');
    })
    .filter(Boolean);
}

function countNgrams(tokens, maxN) {
  const counts = new Map();
  for (let i = 0; i < tokens.length; i++) {
    let gram = '';
    for (let n = 0; n < maxN && i + n < tokens.length; n++) {
      gram = n === 0 ? tokens[i] : `${gram} ${tokens[i + n]}`;
      counts.set(gram, (counts.get(gram) || 0) + 1);
    }
  }
  return counts;
}

function buildIndex(categories) {
  const map = new Map();
  const patterns = [];
  let maxN = 1;
  const add = (phrase, cat, sub) => {
    const tokens = tokenize(phrase);
    if (!tokens.length) return;
    maxN = Math.max(maxN, tokens.length);
    const key = tokens.join(' ');
    const list = map.get(key) || [];
    if (!list.some((e) => e.cat === cat && e.sub === sub)) list.push({ cat, sub, words: tokens.length });
    map.set(key, list);
  };
  for (const cat of categories) {
    if (cat.id === FALLBACK_CATEGORY) continue;
    for (const kw of cat.keywords || []) add(kw, cat.id, null);
    for (const s of cat.subcategories || []) {
      const keywords = s.keywords?.length ? s.keywords : [s.name];
      for (const kw of keywords) add(kw, cat.id, s.name);
    }
    for (const source of cat.patterns || []) {
      try {
        patterns.push({ cat: cat.id, re: new RegExp(source, 'g') });
      } catch {
        // padrão inválido digitado nas configurações: ignorado
      }
    }
  }
  return { map, patterns, maxN: Math.min(maxN, 5) };
}

let cache = { key: '', index: null };
function getIndex(categories) {
  const key = JSON.stringify(categories);
  if (cache.key !== key) cache = { key, index: buildIndex(categories) };
  return cache.index;
}

const SITE_SUFFIX = /\s*[-|·•–—]\s*(YouTube|GitHub|Medium|DEV Community|Stack Overflow|LinkedIn|Reddit|Udemy|Coursera|Alura|freeCodeCamp|Hacker News)\s*$/i;

export function cleanTitle(title, siteName = '') {
  let t = String(title || '').replace(/^\(\d+\)\s*/, '').replace(SITE_SUFFIX, '').replace(/^GitHub\s*-\s*/i, '');
  if (siteName && siteName.length < 40) {
    const escaped = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[-|·•–—:]\\s*${escaped}\\s*$`, 'i'), '');
  }
  // "Artigo | Nome do Site": o trecho final curto depois de " | " ou " — " costuma ser o nome do site.
  const parts = t.split(/\s+[|—·•]\s+/);
  const last = parts[parts.length - 1];
  const isSiteName = last.split(/\s+/).length <= 2 || (siteName && normalizeText(siteName).includes(normalizeText(last)));
  if (parts.length > 1 && last.length <= 30 && isSiteName && parts.slice(0, -1).join(' ').length >= 10) {
    t = t.slice(0, t.length - last.length).replace(/\s+[|—·•]\s*$/, '');
  }
  return t.trim() || String(title || '').trim();
}

function urlText(value) {
  const url = safeUrl(value);
  if (!url || parseYouTubeUrl(url.href)) return '';
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // mantém o caminho codificado
  }
  return path.replace(/[/_\-+]+/g, ' ');
}

const PATH_SCOPED_HOSTS = new Set(['medium.com', 'dev.to', 'github.com', 'gitlab.com', 'hashnode.com', 'tabnews.com.br']);
const GENERIC_HOSTS = new Set([
  'youtube.com', 'youtu.be', 'm.youtube.com', 'stackoverflow.com', 'reddit.com', 'substack.com', 'linkedin.com', 'x.com',
  'twitter.com', 'google.com', 'docs.google.com', 'notion.site', 'udemy.com', 'coursera.org', 'alura.com.br', 'freecodecamp.org',
  'vimeo.com', 'twitch.tv', 'open.spotify.com', 'news.ycombinator.com', 'en.wikipedia.org', 'pt.wikipedia.org', 'arxiv.org',
  'amazon.com', 'amazon.com.br', 'quora.com', 'gist.github.com', 'learn.microsoft.com', 'developer.mozilla.org', 'web.dev',
]);

/** Chave da fonte usada para lembrar a categoria escolhida pelo usuário (canal do YouTube, autor ou domínio). */
export function hintKey({ url, channel } = {}) {
  if (channel) return `channel:${normalizeText(channel).trim()}`;
  const parsed = safeUrl(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return '';
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (PATH_SCOPED_HOSTS.has(host)) {
    const segment = parsed.pathname.split('/')[1];
    return segment ? `domain:${host}/${segment.toLowerCase()}` : '';
  }
  return GENERIC_HOSTS.has(host) ? '' : `domain:${host}`;
}

export const hintKeyForItem = (item) => hintKey({ url: item.url, channel: item.video ? item.source?.author : '' });

/**
 * Sugere a categoria principal e as subcategorias de um conteúdo.
 * input: { title, url, description, tags[], headings[], channel, content, siteName }
 */
export function classify(input, categories, hints = {}) {
  const index = getIndex(categories);
  const catScores = new Map();
  const subScores = new Map();
  const bump = (map, key, value) => map.set(key, (map.get(key) || 0) + value);

  const fields = {
    title: cleanTitle(input.title, input.siteName),
    tags: (input.tags || []).join(' | '),
    url: urlText(input.url),
    headings: (input.headings || []).slice(0, 30).join(' | '),
    description: String(input.description || '').slice(0, 3000),
    channel: input.channel || '',
    content: String(input.content || '').slice(0, 15000),
  };

  for (const [field, text] of Object.entries(fields)) {
    if (!text) continue;
    for (const [gram, count] of countNgrams(tokenize(text), index.maxN)) {
      const entries = index.map.get(gram);
      if (!entries) continue;
      const base = FIELD_WEIGHTS[field] * Math.min(count, FIELD_CAPS[field]);
      for (const entry of entries) {
        const value = base * (1 + 0.5 * (entry.words - 1));
        bump(catScores, entry.cat, value);
        if (entry.sub) bump(subScores, `${entry.cat}\u0000${entry.sub}`, value);
      }
    }
  }

  const rawText = `${fields.title}\n${fields.description}`;
  for (const p of index.patterns) {
    const hits = (rawText.match(p.re) || []).length;
    if (hits) bump(catScores, p.cat, FIELD_WEIGHTS.title * Math.min(hits, 2));
  }

  const hinted = hints[hintKey(input)];
  if (hinted && categories.some((c) => c.id === hinted)) bump(catScores, hinted, HINT_BONUS);

  const ranked = [...catScores].filter(([id]) => id !== FALLBACK_CATEGORY).sort((a, b) => b[1] - a[1]);
  const [topId, topScore] = ranked[0] || [FALLBACK_CATEGORY, 0];
  const category = topScore >= MIN_CATEGORY_SCORE ? topId : FALLBACK_CATEGORY;

  const picked = [];
  const subs = [...subScores]
    .map(([key, score]) => {
      const [cat, name] = key.split('\u0000');
      return { cat, name, score };
    })
    .sort((a, b) => b.score - a.score);
  for (const s of subs) {
    const threshold = s.cat === category ? MIN_CATEGORY_SCORE : CROSS_CATEGORY_SUB_SCORE;
    if (s.score >= threshold && !picked.some((p) => p.name === s.name)) picked.push(s);
    if (picked.length >= MAX_SUBCATEGORIES) break;
  }
  picked.sort((a, b) => Number(b.cat === category) - Number(a.cat === category) || b.score - a.score);

  return {
    category,
    subcategories: picked.map((s) => s.name),
    confidence: Math.min(1, topScore / 20),
    scores: Object.fromEntries(ranked.slice(0, 5).map(([id, score]) => [id, Math.round(score * 10) / 10])),
  };
}

const COURSE_RULES = [
  ['udemy.com', /^\/course\//], ['coursera.org', /^\/(learn|specializations|professional-certificates)\//],
  ['edx.org', /^\/(course|learn|professional-certificate|xseries|certificates)\//], ['alura.com.br', /^\/(curso-online|formacao|cursos)/],
  ['cursos.alura.com.br', null], ['rocketseat.com.br', /^\/(cursos|formacao|explorer|ignite|discover)/], ['app.rocketseat.com.br', null],
  ['pluralsight.com', /^\/(courses|paths)\//], ['app.pluralsight.com', null], ['freecodecamp.org', /^\/learn/],
  ['codecademy.com', /^\/(learn|courses|catalog)/], ['frontendmasters.com', /^\/(courses|learn)\//], ['egghead.io', /^\/(courses|q)\//],
  ['educative.io', /^\/(courses|path)/], ['linkedin.com', /^\/learning\//], ['khanacademy.org', /^\/computing/],
  ['ocw.mit.edu', /^\/courses\//], ['udacity.com', /^\/(course|enrollment)/], ['platzi.com', /^\/cursos?\//],
  ['datacamp.com', /^\/(courses|tracks)\//], ['dio.me', /^\/(curso|bootcamp|course)/], ['web.dio.me', null],
  ['balta.io', /^\/cursos?\//], ['fullcycle.com.br', null], ['zerotomastery.io', /^\/courses\//], ['boot.dev', /^\/(courses|learn|tracks)/],
  ['theodinproject.com', /^\/(paths|lessons)/], ['cs50.harvard.edu', null], ['scrimba.com', /^\/(learn|courses)/],
  ['learn.microsoft.com', /\/training\//], ['exercism.org', /^\/tracks\//], ['cursoemvideo.com', /^\/curso/],
  ['origamid.com', /^\/curso/], ['desenvolvedor.io', /^\/curso/], ['laracasts.com', /^\/series\//], ['skillshare.com', /\/classes\//],
];
const PAPER_HOSTS = ['arxiv.org', 'dl.acm.org', 'ieeexplore.ieee.org', 'openreview.net', 'papers.nips.cc', 'proceedings.neurips.cc', 'semanticscholar.org', 'researchgate.net', 'aclanthology.org', 'usenix.org', 'scholar.google.com'];
const PODCAST_HOSTS = ['podcasts.apple.com', 'podcasts.google.com', 'anchor.fm', 'podcasters.spotify.com', 'castbox.fm', 'overcast.fm', 'pca.st'];
const BOOK_HOSTS = ['learning.oreilly.com', 'leanpub.com', 'pragprog.com', 'casadocodigo.com.br', 'books.google.com', 'goodreads.com', 'nostarch.com'];
const VIDEO_HOSTS = ['vimeo.com', 'player.vimeo.com', 'twitch.tv', 'loom.com', 'dailymotion.com', 'odysee.com', 'rumble.com'];
const DOCS_HOSTS = ['developer.mozilla.org', 'devdocs.io', 'react.dev', 'angular.dev', 'kubernetes.io', 'pkg.go.dev', 'doc.rust-lang.org', 'docs.rs', 'cppreference.com', 'en.cppreference.com', 'web.dev', 'refactoring.guru'];
const REPO_RESERVED = new Set(['topics', 'orgs', 'settings', 'marketplace', 'features', 'explore', 'sponsors', 'collections', 'trending', 'login', 'about', 'pricing', 'enterprise', 'search', 'notifications', 'issues', 'pulls', 'new', 'codespaces', 'users', 'apps']);

const hostIs = (host, list) => list.some((h) => host === h || host.endsWith(`.${h}`));

/** Detecta o tipo do conteúdo a partir da URL e de metadados da página. */
export function detectType(value, extra = {}) {
  const url = safeUrl(value);
  if (!url || !/^https?:$/.test(url.protocol)) return 'other';
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const path = url.pathname.toLowerCase();
  const ld = (extra.ldTypes || []).map((t) => String(t).toLowerCase());

  const yt = parseYouTubeUrl(url.href);
  if (yt) return yt.videoId ? 'video' : 'course';
  if (hostIs(host, VIDEO_HOSTS) || (host === 'ted.com' && path.startsWith('/talks'))) return 'video';
  for (const [h, re] of COURSE_RULES) {
    if ((host === h || host.endsWith(`.${h}`)) && (!re || re.test(url.pathname))) return 'course';
  }
  if (ld.includes('course')) return 'course';
  if (['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org'].includes(host)) {
    const [, owner, repo] = url.pathname.split('/');
    if (owner && repo && !REPO_RESERVED.has(owner.toLowerCase())) return 'repo';
  }
  if (path.endsWith('.pdf') || /pdf/i.test(extra.contentType || '') || hostIs(host, PAPER_HOSTS)) return 'paper';
  if (hostIs(host, PODCAST_HOSTS) || (host === 'open.spotify.com' && /^\/(episode|show)\//.test(path)) || ld.includes('podcastepisode')) return 'podcast';
  if (hostIs(host, BOOK_HOSTS) || (host === 'oreilly.com' && path.startsWith('/library')) || (host === 'manning.com' && path.startsWith('/books')) || (/(^|\.)amazon\./.test(host) && /\/dp\//.test(path)) || ld.includes('book')) return 'book';
  if (
    /^(docs|developer|developers|devdocs|api|reference|learn)\./.test(host) ||
    host.endsWith('.readthedocs.io') ||
    hostIs(host, DOCS_HOSTS) ||
    /\/(docs|documentation|reference|api-reference|manual|handbook|guide|guides)(\/|$)/.test(path)
  ) return 'docs';
  if (ld.includes('videoobject') || /^video/.test(extra.ogType || '')) return 'video';
  return 'article';
}

/** Tempo estimado em minutos: duração do vídeo ou leitura técnica a ~200 palavras por minuto. */
export function estimateMinutes({ durationSec, wordCount } = {}) {
  if (durationSec > 0) return Math.max(1, Math.round(durationSec / 60));
  if (wordCount > 0) return Math.max(1, Math.round(wordCount / 200));
  return null;
}
