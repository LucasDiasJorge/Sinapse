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

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const textOf = (el) => String(el?.innerText || el?.textContent || '');

  // ---------- blocos de código ----------
  // innerText (página viva) preserva as quebras de linha de editores que desenham uma <div> por linha (ex.: CodeMirror do ChatGPT).
  const CODE_LABEL_STOP = /^(copy|copiar|copied|copiado|code|c[oó]digo|edit|editar|run|executar|download|baixar|wrap|expand|expandir|preview)$/i;
  const SAFE_LANG = /^[\w+#.-]{1,25}$/;

  const codeLanguage = (code, pre, wrapper) => {
    const fromClass = `${code.className || ''} ${pre.className || ''}`.match(/(?:language|lang)-([\w+#.-]+)/i);
    if (fromClass) return fromClass[1].toLowerCase();
    const attr = [code, pre, wrapper].map((el) => el.getAttribute('data-code-language') || el.getAttribute('data-language')).find(Boolean);
    if (attr && SAFE_LANG.test(attr)) return attr.toLowerCase();
    // Rótulo do cabeçalho do bloco ("rust", "Python") ao lado dos botões de copiar.
    for (const el of wrapper.querySelectorAll('*')) {
      if (el.children.length || el.contains(code) || code.contains(el)) continue;
      const label = (el.textContent || '').trim();
      if (/^[a-z][\w+#.-]{0,24}$/i.test(label) && !CODE_LABEL_STOP.test(label)) return label.toLowerCase();
    }
    return '';
  };

  /** climb: sobe até o contêiner do bloco (cabeçalho, botões) para trocá-lo inteiro, sem engolir texto do conteúdo. */
  const readCodeBlock = (pre, root, climb) => {
    const code = pre.querySelector('code, .cm-content') || pre;
    let text = code.innerText;
    if (!text || !text.trim()) text = code.textContent || '';
    text = text.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
    let wrapper = pre;
    if (climb) {
      const preLength = textOf(pre).length;
      for (let n = pre.parentElement; n && n !== root; n = n.parentElement) {
        if (n.matches('p, li, blockquote, td, th, details') || n.querySelectorAll('pre').length > 1) break;
        if (n.querySelector(':scope > p, :scope > ul, :scope > ol, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > table')) break;
        if (textOf(n).length - preLength > 60) break;
        wrapper = n;
      }
    }
    return { text, lang: codeLanguage(code, pre, wrapper), wrapper };
  };

  const codeElement = (doc, text, lang) => {
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    if (lang && SAFE_LANG.test(lang)) {
      pre.setAttribute('data-lang', lang);
      code.className = `language-${lang}`;
    }
    code.textContent = text;
    pre.append(code);
    return pre;
  };

  const childPath = (root, el) => {
    const path = [];
    for (let n = el; n !== root; n = n.parentElement) path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n));
    return path;
  };
  const followPath = (root, path) => path.reduce((n, i) => n?.children[i], root);

  /** Troca, no clone, cada bloco de código por um <pre><code> limpo lido da página viva (o clone é cópia exata, então os caminhos batem). */
  const replaceCodeBlocks = (liveRoot, cloneRoot, climb) => {
    const jobs = [...liveRoot.querySelectorAll('pre')]
      .filter((pre) => !pre.parentElement.closest('pre'))
      .map((pre) => {
        const block = readCodeBlock(pre, liveRoot, climb);
        return { ...block, target: followPath(cloneRoot, childPath(liveRoot, block.wrapper)) };
      });
    for (const { target, text, lang } of jobs) {
      if (target && target !== cloneRoot) target.replaceWith(codeElement(cloneRoot.ownerDocument, text, lang));
    }
  };

  // ---------- conversas com IA ----------
  // O Readability guarda só o bloco de maior pontuação (alguns turnos); aqui cada site tem seus seletores e lemos todos os turnos.
  const AI_CHATS = [
    {
      name: 'ChatGPT',
      host: /(^|\.)(chatgpt\.com|chat\.openai\.com)$/,
      // data-message-role: marcação atual; data-message-author-role: anterior.
      turns: ['user', 'assistant'].flatMap((r) => [`[data-message-role="${r}"]`, `[data-message-author-role="${r}"]`]).join(', '),
      role: (el) => el.getAttribute('data-message-role') || el.getAttribute('data-message-author-role'),
      body: (el) => el.querySelector('[data-assistant-markdown-root], [data-user-message-bubble], .markdown, .whitespace-pre-wrap') || el,
    },
    {
      name: 'Claude',
      host: /(^|\.)claude\.ai$/,
      // assistant-message: marcação atual; font-claude-response: anterior (ainda nas páginas compartilhadas).
      turns: '[data-testid="user-message"], [data-testid="assistant-message"], .font-claude-response',
      role: (el) => (el.matches('[data-testid="user-message"]') ? 'user' : 'assistant'),
      body: (el) => el,
      // Status de ferramentas ("Adicionado à memória"), ações e rótulos fora da busca.
      strip: '[data-cds="TurnStatus"], [data-cds="MessageActions"], [data-find-omitted]',
    },
    {
      name: 'Gemini',
      host: /^gemini\.google\.com$/,
      turns: 'user-query, model-response',
      role: (el) => (el.localName === 'user-query' ? 'user' : 'assistant'),
      body: (el) => el.querySelector(el.localName === 'user-query' ? '.query-text' : 'message-content') || el,
      // Um <p> por linha digitada: o innerText dobraria as quebras.
      userText: (body) => {
        const lines = body.querySelectorAll('.query-text-line');
        return lines.length ? [...lines].map(textOf).join('\n').trim() : '';
      },
    },
  ];

  const outermost = (list) => list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
  // Rótulos só para leitores de tela ("Você disse:"), que o innerText inclui.
  const SCREEN_READER_ONLY = '.sr-only, .cdk-visually-hidden, .visually-hidden';
  const visibleText = (el, strip) => {
    let text = textOf(el);
    for (const hidden of el.querySelectorAll(strip ? `${SCREEN_READER_ONLY}, ${strip}` : SCREEN_READER_ONLY)) {
      const label = textOf(hidden).trim();
      if (label) text = text.replace(label, '');
    }
    return text.trim();
  };

  const scrollParent = (el) => {
    for (let n = el?.parentElement; n; n = n.parentElement) {
      if (/(auto|scroll|overlay)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 10) return n;
    }
    return document.scrollingElement;
  };

  // Sites como o Gemini só carregam os turnos antigos ao rolar para o topo.
  const loadOlderTurns = async (turnsOf) => {
    const scroller = scrollParent(turnsOf()[0]);
    if (!scroller || scroller.scrollTop <= 0) return;
    const fromBottom = scroller.scrollHeight - scroller.scrollTop;
    let count = turnsOf().length;
    for (let i = 0; i < 8; i++) {
      scroller.scrollTop = 0;
      await sleep(700);
      const now = turnsOf().length;
      if (now === count) break;
      count = now;
    }
    scroller.scrollTop = scroller.scrollHeight - fromBottom;
  };

  // Listas virtualizadas (ex.: Claude) só mantêm no DOM os turnos perto da tela: "Mensagem 14 de 18".
  const positionOf = (el) => Number(el.closest('[aria-posinset]')?.getAttribute('aria-posinset')) || 0;
  const needsSweep = (turnsOf, isEmpty) => {
    const turns = turnsOf();
    const total = Math.max(0, ...turns.map((el) => Number(el.closest('[aria-setsize]')?.getAttribute('aria-setsize')) || 0));
    return total > turns.length || turns.some(isEmpty);
  };

  /** Rola do topo ao fim guardando cada turno quando ele aparece; devolve a posição original no final. */
  const sweepTurns = async (turnsOf, readTurn) => {
    const scroller = scrollParent(turnsOf()[0]);
    const start = scroller.scrollTop;
    const deadline = Date.now() + 40000;
    const seen = new Map();
    let sequence = 0;
    const collect = () => {
      for (const el of turnsOf()) {
        const position = positionOf(el);
        const key = position ? `p${position}` : el.id ? `#${el.id}` : '';
        if (key && seen.has(key)) continue;
        const turn = readTurn(el);
        if (!turn) continue;
        const fallbackKey = key || `${turn.role}:${turn.text.slice(0, 300)}`;
        if (!seen.has(fallbackKey)) seen.set(fallbackKey, { ...turn, order: position || ++sequence });
      }
    };
    scroller.scrollTop = 0;
    await sleep(600);
    while (Date.now() < deadline) {
      collect();
      const before = scroller.scrollTop;
      if (before + scroller.clientHeight >= scroller.scrollHeight - 4) break;
      scroller.scrollTop = before + Math.max(200, scroller.clientHeight * 0.8);
      if (scroller.scrollTop === before) break;
      await sleep(350);
    }
    collect();
    scroller.scrollTop = start;
    return [...seen.values()].sort((a, b) => a.order - b.order);
  };

  const paragraphs = (doc, text) =>
    text
      .split(/\n{2,}/)
      .filter((p) => p.trim())
      .map((p) => {
        const el = doc.createElement('p');
        p.replace(/^\n+|\s+$/g, '').split('\n').forEach((line, i) => el.append(...(i ? [doc.createElement('br')] : []), line));
        return el;
      });

  /** Prompt em texto puro; blocos ```lang ... ``` viram código. */
  const plainTextNodes = (doc, text) => {
    const parts = text.split(/```[ \t]*([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:```|$)/);
    const nodes = [];
    for (let i = 0; i < parts.length; i += 3) {
      nodes.push(...paragraphs(doc, parts[i] || ''));
      if (i + 2 < parts.length) nodes.push(codeElement(doc, parts[i + 2].replace(/\n+$/, ''), parts[i + 1]));
    }
    return nodes;
  };

  const richNodes = (live, strip) => {
    const clone = live.cloneNode(true);
    replaceCodeBlocks(live, clone, true);
    for (const katex of clone.querySelectorAll('.katex')) {
      const tex = katex.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (tex) katex.replaceWith(Object.assign(document.createElement('code'), { textContent: tex }));
    }
    const junk = `button, svg, template, [hidden], [role="tooltip"], ${SCREEN_READER_ONLY}${strip ? `, ${strip}` : ''}`;
    clone.querySelectorAll(junk).forEach((n) => n.remove());
    return [...clone.childNodes];
  };

  const chatTitle = (site, firstPrompt) => {
    const name = site.name.toLowerCase();
    const title = document.title
      .split(/\s+[|\-–—]\s+/)
      .map((p) => p.trim())
      .filter((p) => p && p.toLowerCase().replace(/^google\s+/, '') !== name)
      .join(' - ');
    return title || firstPrompt.split('\n')[0].slice(0, 90) || site.name;
  };

  const readAiChat = async ({ waitMs = 0 } = {}) => {
    const site = AI_CHATS.find((s) => s.host.test(location.hostname));
    if (!site) return null;
    const turnsOf = () => outermost([...document.querySelectorAll(site.turns)]);
    // Aba aberta em segundo plano: espera a conversa aparecer e o texto parar de crescer (o site carrega aos poucos).
    const size = () => turnsOf().reduce((n, el) => n + 1 + (site.body(el).textContent || '').length, 0);
    for (let waited = 0, last = -1; waited < waitMs; waited += 800) {
      const now = size();
      if (now && now === last) break;
      last = now;
      await sleep(800);
    }
    if (!turnsOf().length) return null;
    await loadOlderTurns(turnsOf);

    const isEmpty = (el) => {
      const body = site.body(el);
      return !textOf(body).trim() && !body.querySelector('img, pre');
    };
    const readTurn = (el) => {
      if (isEmpty(el)) return null;
      const role = site.role(el) === 'user' ? 'user' : 'assistant';
      const body = site.body(el);
      const text = (role === 'user' && site.userText?.(body)) || visibleText(body, site.strip);
      const nodes = role === 'user' && !body.querySelector('pre') ? plainTextNodes(document, text) : richNodes(body, site.strip);
      return { role, text, nodes };
    };
    const turns = needsSweep(turnsOf, isEmpty) ? await sweepTurns(turnsOf, readTurn) : turnsOf().map(readTurn).filter(Boolean);

    const sections = [];
    for (const { role, text, nodes } of turns) {
      let section = sections[sections.length - 1];
      if (section?.role !== role) sections.push((section = { role, nodes: [], texts: [] }));
      section.nodes.push(...nodes);
      section.texts.push(text);
    }
    if (!sections.length) return null;

    const label = (role) => (role === 'user' ? 'Você' : site.name);
    const out = document.createElement('div');
    for (const { role, nodes } of sections) {
      const section = document.createElement('section');
      section.setAttribute('data-chat-role', role);
      const heading = document.createElement('h2');
      heading.textContent = `${role === 'user' ? '🧑' : '🤖'} ${label(role)}`;
      section.append(heading, ...nodes);
      out.append(section);
    }
    const firstPrompt = sections.find((s) => s.role === 'user')?.texts[0] || '';
    return {
      html: out.innerHTML.slice(0, MAX_HTML),
      text: sections.map((s) => `${label(s.role)}:\n${s.texts.join('\n\n')}`).join('\n\n').slice(0, MAX_TEXT),
      title: chatTitle(site, firstPrompt),
      byline: '',
      excerpt: firstPrompt.slice(0, 300),
      siteName: site.name,
      lang: document.documentElement.lang || '',
      chat: site.name,
      prompts: sections.filter((s) => s.role === 'user').reduce((n, s) => n + s.texts.length, 0),
    };
  };

  const readArticle = () => {
    if (isYouTube || typeof Readability !== 'function') return null;
    try {
      const clone = document.cloneNode(true);
      if (document.body && clone.body) replaceCodeBlocks(document.body, clone.body, false);
      const parsed = new Readability(clone, { charThreshold: 300 }).parse();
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

  globalThis.__estudotecaExtract = async (options = {}) => {
    const chat = await readAiChat(options).catch(() => null);
    return {
      url: location.href,
      title: chat?.title || document.title,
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
      article: chat || readArticle(),
      youtube: youtubeInfo(),
    };
  };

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
