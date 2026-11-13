// Injetado sob demanda (chrome.scripting) junto com o Readability. Expõe funções no mundo isolado da aba.
(() => {
  const MAX_HTML = 1_500_000;
  const MAX_TEXT = 400_000;
  const isYouTube = /(^|\.)youtube\.com$/.test(location.hostname);

  const meta = (...names) => {
    for (const name of names) {
      const el = document.querySelector(`meta[name="${name}" i], meta[property="${name}" i], meta[itemprop="${name}" i]`);
      const value = el?.getAttribute('content');
      if (value && value.trim()) return value.trim();
    }
    return '';
  };

  const ldTypes = () => {
    const types = new Set();
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      const type = node['@type'];
      (Array.isArray(type) ? type : [type]).forEach((t) => t && types.add(String(t)));
      if (node['@graph']) visit(node['@graph']);
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        visit(JSON.parse(script.textContent));
      } catch {
        // JSON-LD malformado na página: ignorado
      }
    }
    return [...types].slice(0, 20);
  };

  const readArticle = () => {
    if (isYouTube || typeof Readability !== 'function') return null;
    try {
      const parsed = new Readability(document.cloneNode(true), { charThreshold: 300 }).parse();
      const text = String(parsed?.textContent || '')
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/\n\s*\n\s*\n+/g, '\n\n')
        .trim();
      if (text.length < 250) return null;
      return {
        html: String(parsed.content || '').slice(0, MAX_HTML),
        text: text.slice(0, MAX_TEXT),
        title: parsed.title || '',
        byline: parsed.byline || '',
        excerpt: parsed.excerpt || '',
        siteName: parsed.siteName || '',
        lang: parsed.lang || '',
      };
    } catch {
      return null;
    }
  };

  const youtubeInfo = () => {
    if (!isYouTube) return null;
    const text = (selector) => document.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() || '';
    const video = document.querySelector('#movie_player video, video.html5-main-video');
    const description = document.querySelector('#description-inline-expander') || document.querySelector('ytd-watch-metadata #description');
    return {
      channel: text('ytd-watch-metadata #owner #channel-name a') || text('#owner #channel-name a') || text('ytd-video-owner-renderer #channel-name a'),
      description: description?.innerText?.trim().slice(0, 5000) || '',
      duration: Number.isFinite(video?.duration) ? video.duration : 0,
      currentTime: Number(video?.currentTime) || 0,
      playlistTitle:
        text('ytd-playlist-panel-renderer #header-description h3 a') ||
        text('ytd-playlist-panel-renderer #header-description h3') ||
        text('ytd-playlist-header-renderer #text') ||
        (location.pathname === '/playlist' ? meta('og:title') : ''),
    };
  };

  globalThis.__estudotecaExtract = async () => ({
    url: location.href,
    title: document.title,
    lang: document.documentElement.lang || '',
    contentType: document.contentType || '',
    meta: {
      description: meta('description', 'og:description', 'twitter:description'),
      ogTitle: meta('og:title', 'twitter:title'),
      image: meta('og:image', 'og:image:url', 'twitter:image'),
      siteName: meta('og:site_name', 'application-name'),
      author: meta('author', 'article:author'),
      keywords: meta('keywords', 'news_keywords'),
      type: meta('og:type'),
      duration: meta('duration'),
    },
    ldTypes: ldTypes(),
    headings: [...document.querySelectorAll('h1, h2, h3')]
      .map((h) => h.textContent.replace(/\s+/g, ' ').trim())
      .filter((h) => h && h.length < 200)
      .slice(0, 30),
    selection: String(globalThis.getSelection?.() || '').trim().slice(0, 10000),
    article: readArticle(),
    youtube: youtubeInfo(),
  });

  // Fallback de transcrição: abre o painel "Mostrar transcrição" do próprio YouTube e lê os segmentos.
  globalThis.__estudotecaScrapeTranscript = async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const panelSelector = 'ytd-engagement-panel-section-list-renderer[target-id*="transcript"]';
    const clockRe = /^\d{1,2}(?::\d{2}){1,2}$/;
    const read = () => {
      const segments = [...document.querySelectorAll('ytd-transcript-segment-renderer')]
        .map((el) => ({
          ts: el.querySelector('.segment-timestamp')?.textContent?.trim() || '',
          text: el.querySelector('.segment-text')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        }))
        .filter((s) => s.text && clockRe.test(s.ts));
      if (segments.length) return segments;
      const panel = document.querySelector(panelSelector);
      if (!panel) return [];
      const out = [];
      let current = null;
      for (const line of panel.innerText.split('\n').map((l) => l.trim()).filter(Boolean)) {
        if (clockRe.test(line)) {
          current = { ts: line, text: '' };
          out.push(current);
        } else if (current) {
          current.text = `${current.text} ${line}`.trim();
        }
      }
      return out.filter((s) => s.text);
    };

    let segments = read();
    let opened = false;
    if (!segments.length) {
      document.querySelector('#description-inline-expander #expand, tp-yt-paper-button#expand')?.click();
      await sleep(400);
      const button =
        document.querySelector('ytd-video-description-transcript-section-renderer button') ||
        [...document.querySelectorAll('button')].find((b) => /transcri/i.test(`${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`));
      if (!button) return { segments: [], reason: 'O botão "Mostrar transcrição" não foi encontrado nesta página.' };
      button.click();
      opened = true;
      for (let i = 0; i < 25 && !(segments = read()).length; i++) await sleep(400);
    }
    if (opened) {
      document
        .querySelector(`${panelSelector} #visibility-button button, ${panelSelector} button[aria-label*="Fechar" i], ${panelSelector} button[aria-label*="Close" i]`)
        ?.click();
    }
    const toSeconds = (ts) => ts.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
    const result = segments.map((s) => ({ s: toSeconds(s.ts), d: 0, t: s.text }));
    for (let i = 0; i < result.length - 1; i++) result[i].d = Math.max(0, result[i + 1].s - result[i].s);
    return { segments: result, reason: result.length ? '' : 'O painel de transcrição abriu vazio.' };
  };
})();
