export const AI_PROVIDERS = {
  claude: { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', origin: /^https:\/\/claude\.ai\// },
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', origin: /^https:\/\/(chatgpt\.com|chat\.openai\.com)\// },
};

export const providerOf = (id) => AI_PROVIDERS[id] || AI_PROVIDERS.claude;

const ANSWER_POLL_MS = 3000;
const ANSWER_TIMEOUT_MS = 10 * 60_000;
// Uma leitura da página da IA que não volta nisso (aba congelada, página travada) não prende a espera: tenta de novo.
const READ_TIMEOUT_MS = 20_000;

/** Roda func na página da IA: uma aba ({ tabId }) ou um quadro do app ({ tabId, frameIds }). Devolve o resultado. */
export async function runInAiPage(target, func, args = [], timeoutMs = READ_TIMEOUT_MS) {
  let timer = 0;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('A página da IA não respondeu.')), timeoutMs);
  });
  try {
    const [{ result } = {}] = await Promise.race([chrome.scripting.executeScript({ target, func, args }), timeout]);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lê a página da IA até a resposta ficar completa: a IA parou de escrever e extract() deu o mesmo resultado em leituras
 * seguidas. target: id da aba, { tabId } ou { tabId, frameIds } (a IA no navegador ao lado). extract(leitura) →
 * { value, key } ou null enquanto não há resposta. Devolve value; null = cancelado (job.cancelled).
 * job.forced: uma resposta escolhida pela pessoa ("Usar a resposta"), que encerra a espera na hora (job.wake() acorda).
 * onRead(leitura): cada leitura, para mostrar o andamento. Serve à tela principal e ao service worker.
 */
export async function waitForAiAnswer(target, extract, job, { pollMs = ANSWER_POLL_MS, timeoutMs = ANSWER_TIMEOUT_MS, onRead = null } = {}) {
  const where = typeof target === 'object' && target ? target : { tabId: target };
  if (!where.tabId) throw new Error('Não encontrei a aba da IA.');
  const deadline = Date.now() + timeoutMs;
  let lastKey = null;
  let stable = 0;
  while (!job.cancelled) {
    if (job.forced != null) return job.forced;
    if (Date.now() > deadline) throw new Error(`A resposta da IA não chegou em ${Math.round(timeoutMs / 60_000)} minutos.`);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, pollMs);
      job.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    job.wake = null;
    if (job.cancelled) break;
    if (job.forced != null) return job.forced;
    let read = null;
    try {
      read = await runInAiPage(where, readAiAnswer);
    } catch {
      if (!where.frameIds && !(await chrome.tabs.get(where.tabId).catch(() => null))) throw new Error('A aba da IA foi fechada antes da resposta.');
      continue; // carregando, na tela de login ou sem responder: tenta na próxima
    }
    if (!read) continue;
    onRead?.(read);
    const found = extract(read);
    stable = found && found.key === lastKey ? stable + 1 : found ? 1 : 0;
    lastKey = found ? found.key : null;
    // Se o site renomear o botão "parar", a repetição em várias leituras seguidas basta.
    if ((stable >= 2 && !read.busy) || stable >= 4) return found.value;
  }
  return null;
}

/** Conversas que content/extract.js sabe ler turno a turno (manter em sincronia com AI_CHATS de lá). */
export const isAiChatUrl = (url) => /^https:\/\/(chatgpt\.com|chat\.openai\.com|claude\.ai|gemini\.google\.com)\//.test(String(url || ''));

/** Endereço de login (o site da IA pede para entrar antes de conversar). */
export const isLoginUrl = (url) => {
  try {
    const { hostname, pathname } = new URL(url);
    return /\/(login|log-in|signin|sign-in|signup|auth)\b/i.test(pathname) || /^(auth\.openai\.com|accounts\.google\.com|login\.)/.test(hostname);
  } catch {
    return false;
  }
};

/**
 * Executada DENTRO da página do Claude/ChatGPT via chrome.scripting (precisa ser autocontida).
 * Diz se o campo de mensagem já apareceu e se a página é de login ou de verificação ("Just a moment…").
 */
export function probeAiPage() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 40 && r.height > 8;
  };
  const editor = [...document.querySelectorAll('#prompt-textarea, div.ProseMirror[contenteditable="true"], [contenteditable="true"][role="textbox"], rich-textarea [contenteditable="true"], form textarea, fieldset textarea')].some(visible);
  const text = `${document.title} ${(document.body?.innerText || '').slice(0, 600)}`;
  return {
    url: location.href,
    ready: document.readyState !== 'loading',
    editor,
    login: !editor && (/\/(login|log-in|signin|sign-in|auth)\b/i.test(location.pathname) || !!document.querySelector('input[type="password"], input[autocomplete="username"]')),
    challenge: !editor && /just a moment|um momento|verify you are human|verifique que você é humano|checking your browser/i.test(text),
  };
}

/**
 * Executada DENTRO da página do Claude/ChatGPT via chrome.scripting (precisa ser autocontida).
 * Devolve a última resposta da IA (texto, Markdown e blocos de código), os blocos de código da página e se ela ainda
 * está escrevendo. markdown: a resposta como a IA a escreveu (títulos, listas, negrito, código, tabelas e fórmulas),
 * sem os botões e rótulos da interface. wrapped: o conteúdo do bloco quando a resposta inteira veio num bloco markdown.
 */
export function readAiAnswer() {
  // innerText (página viva) preserva as quebras de linha de blocos desenhados com uma <div>/<span> por linha.
  const codeText = (pre) => {
    const code = pre.querySelector('code, .cm-content') || pre;
    return (code.innerText || code.textContent || '').replace(/\n$/, '');
  };
  const codeLang = (pre) => {
    const code = pre.querySelector('code') || pre;
    const match = `${code.className || ''} ${pre.className || ''}`.match(/(?:language|lang)-([\w+#.-]+)/);
    return (match?.[1] || pre.getAttribute('data-language') || code.getAttribute('data-language') || '').toLowerCase();
  };
  const blocks = [...document.querySelectorAll('pre')].map(codeText).slice(-4);
  // Marcação atual e anterior do ChatGPT (data-message-role / data-message-author-role), do Claude (assistant-message /
  // font-claude-*) e do Gemini (model-response).
  const answers = document.querySelectorAll(
    '[data-message-role="assistant"], [data-message-author-role="assistant"], [data-testid="assistant-message"], .font-claude-response, .font-claude-message, [data-is-streaming], model-response message-content',
  );
  const last = answers[answers.length - 1];
  const busy = !!document.querySelector(
    'button[data-testid="stop-button"], button[aria-label*="stop" i], button[aria-label*="parar" i], button[aria-label*="interromper" i], [data-is-streaming="true"]',
  );

  // ---------- a resposta em Markdown ----------
  const SKIP = 'button, svg, style, script, template, noscript, textarea, select, input:not([type="checkbox"]), [role="button"], [role="tooltip"], .sr-only, .visually-hidden, .cdk-visually-hidden, [data-cds="MessageActions"], [data-cds="TurnStatus"], [data-find-omitted]';
  const BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DETAILS|DIV|DL|DD|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|UL|MESSAGE-CONTENT)$/;
  // Rótulos dos blocos de código ("python", "Copiar"), que alguns sites desenham ao lado do <pre>, fora dele.
  const labels = new Set();
  const markLabels = (root) => {
    for (const pre of root.querySelectorAll('pre')) {
      for (let wrap = pre.parentElement, up = 0; wrap && wrap !== root && up < 3; wrap = wrap.parentElement, up++) {
        if (wrap.querySelector('p, li, h1, h2, h3, h4, h5, h6, table, blockquote')) break;
        for (const el of wrap.querySelectorAll('*')) {
          if (!el.children.length && !el.contains(pre) && !pre.contains(el) && (el.textContent || '').trim().length <= 24) labels.add(el);
        }
      }
    }
  };
  const skip = (el) => labels.has(el) || el.matches(SKIP) || (typeof el.checkVisibility === 'function' && !el.checkVisibility());
  const isBlock = (el) => BLOCK.test(el.tagName) || el.classList.contains('katex-display');
  const tex = (el) => el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim() || '';
  const tidy = (text) => text.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
  const inline = (node) => {
    if (node.nodeType === 3) return node.data.replace(/\s+/g, ' ');
    if (node.nodeType !== 1) return '';
    if (node.classList.contains('katex')) return tex(node) ? `$${tex(node)}$` : node.textContent;
    if (skip(node)) return '';
    const inner = () => [...node.childNodes].map(inline).join('');
    const wrap = (mark) => {
      const text = inner();
      const core = text.trim();
      return core ? `${text.startsWith(' ') ? ' ' : ''}${mark}${core}${mark}${text.endsWith(' ') ? ' ' : ''}` : text;
    };
    switch (node.tagName) {
      case 'BR':
        return '\n';
      case 'STRONG':
      case 'B':
        return wrap('**');
      case 'EM':
      case 'I':
        return wrap('*');
      case 'DEL':
      case 'S':
        return wrap('~~');
      case 'CODE': {
        const text = node.textContent || '';
        const ticks = text.includes('`') ? '``' : '`';
        return text ? `${ticks}${ticks.length > 1 ? ' ' : ''}${text}${ticks.length > 1 ? ' ' : ''}${ticks}` : '';
      }
      case 'A': {
        const text = inner().trim();
        const href = node.href || '';
        return /^https?:/i.test(href) && text ? `[${text}](${href})` : text;
      }
      case 'IMG': {
        const src = node.currentSrc || node.src || '';
        return /^https?:/i.test(src) ? `![${(node.alt || '').replace(/[[\]]/g, '')}](${src})` : '';
      }
      default:
        return inner();
    }
  };
  const fence = (pre) => {
    const text = codeText(pre);
    const ticks = text.includes('```') ? '~~~~' : '```';
    return `${ticks}${codeLang(pre)}\n${text}\n${ticks}`;
  };
  const table = (el) => {
    const rows = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el);
    const cells = (tr) => [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName)).map((c) => tidy([...c.childNodes].map(inline).join('')).replace(/\n+/g, ' ').replace(/\|/g, '\\|'));
    if (!rows.length) return '';
    const head = cells(rows[0]);
    const width = Math.max(1, head.length);
    const line = (list) => `| ${Array.from({ length: width }, (_, i) => list[i] ?? '').join(' | ')} |`;
    return [line(head), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map((tr) => line(cells(tr)))].join('\n');
  };
  const list = (el) => {
    const ordered = el.tagName === 'OL';
    let n = Number(el.getAttribute('start')) || 1;
    const lines = [];
    for (const li of el.children) {
      if (li.tagName !== 'LI' || skip(li)) continue;
      const box = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
      const marker = `${ordered ? `${n++}.` : '-'} ${box ? `[${box.checked ? 'x' : ' '}] ` : ''}`;
      const body = children(li).join('\n');
      const pad = ' '.repeat(ordered ? 3 : 2);
      lines.push(marker + body.split('\n').map((line, i) => (i ? pad + line : line)).join('\n'));
    }
    return lines.join('\n');
  };
  const block = (el) => {
    const tag = el.tagName;
    if (el.classList.contains('katex-display')) return tex(el) ? `$$${tex(el)}$$` : el.textContent.trim();
    if (/^H[1-6]$/.test(tag)) {
      const text = tidy([...el.childNodes].map(inline).join('')).replace(/\n+/g, ' ');
      return text ? `${'#'.repeat(Number(tag[1]))} ${text}` : '';
    }
    if (tag === 'HR') return '---';
    if (tag === 'PRE') return fence(el);
    if (tag === 'UL' || tag === 'OL') return list(el);
    if (tag === 'TABLE') return table(el);
    if (tag === 'BLOCKQUOTE') {
      return children(el)
        .join('\n\n')
        .split('\n')
        .map((line) => `> ${line}`.trimEnd())
        .join('\n');
    }
    return children(el).join('\n\n');
  };
  // Os filhos de el em blocos Markdown: texto e elementos de linha juntam-se num parágrafo até o próximo bloco.
  function children(el) {
    const out = [];
    let run = '';
    const flush = () => {
      const text = tidy(run);
      if (text) out.push(text);
      run = '';
    };
    for (const child of el.childNodes) {
      if (child.nodeType === 1 && !skip(child) && isBlock(child)) {
        flush();
        const text = block(child);
        if (text) out.push(text);
      } else run += inline(child);
    }
    flush();
    return out;
  }
  let markdown = '';
  if (last) {
    try {
      markLabels(last);
      markdown = children(last).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      markdown = '';
    }
  }
  const answer = last ? last.innerText || last.textContent || '' : '';
  const pres = last ? [...last.querySelectorAll('pre')] : [];
  // A resposta inteira num bloco markdown (como pedem os prompts de resumo): vale o conteúdo do bloco.
  const only = pres.length === 1 ? codeText(pres[0]) : '';
  const wrapped = only && ['', 'markdown', 'md'].includes(codeLang(pres[0])) && only.trim().length >= answer.trim().length * 0.8 ? only : '';
  return {
    blocks,
    answerBlocks: pres.map(codeText),
    answer,
    markdown,
    wrapped,
    busy,
    url: location.href,
  };
}

/**
 * Executada DENTRO da aba do Claude/ChatGPT via chrome.scripting (precisa ser autocontida).
 * Procura o campo de mensagem, insere o prompt e, se pedido, clica em enviar.
 */
export async function injectPrompt(prompt, autoSend) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toast = (message, ok) => {
    const el = document.createElement('div');
    el.textContent = message;
    Object.assign(el.style, {
      position: 'fixed', zIndex: '2147483647', right: '16px', bottom: '16px', maxWidth: '380px', padding: '12px 14px',
      borderRadius: '10px', font: '14px/1.45 system-ui, sans-serif', color: '#fff', background: ok ? '#4f46e5' : '#b91c1c',
      boxShadow: '0 8px 24px rgba(0,0,0,.3)',
    });
    document.documentElement.append(el);
    setTimeout(() => el.remove(), ok ? 4000 : 14000);
  };
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 40 && r.height > 8 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const EDITORS = [
    '#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]',
    'textarea#mobile-composer-prompt', 'form textarea', 'fieldset [contenteditable="true"]', 'textarea[placeholder]', '[contenteditable="true"]',
  ];
  const SEND = ['button[data-testid="send-button"]', 'button[aria-label*="send" i]', 'button[aria-label*="enviar" i]', 'button[type="submit"]'];
  // Nunca clicar em "parar geração", microfone ou ditado.
  const NOT_SEND = /stop|interromper|parar|cancel|voice|voz|ditar|dictat|microfone|mic\b/i;
  const findEditor = () => {
    for (const selector of EDITORS) {
      const el = [...document.querySelectorAll(selector)].find(isVisible);
      if (el) return el;
    }
    return null;
  };
  const readText = (el) => (el.tagName === 'TEXTAREA' ? el.value : el.innerText || '').trim();

  let editor = null;
  for (let i = 0; i < 60 && !editor; i++) {
    editor = findEditor();
    if (!editor) await sleep(500);
  }
  if (!editor) {
    toast('Sinapse: não encontrei o campo de mensagem (você está logado?). O prompt foi copiado: clique no campo e use Ctrl+V.', false);
    return { ok: false, reason: 'editor-not-found' };
  }

  editor.focus();
  let handled = false;
  if (editor.tagName === 'TEXTAREA') {
    // Atribuir via setter nativo: simular digitação faz o ChatGPT enviar ao encontrar a primeira quebra de linha.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(editor, prompt);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);
    const data = new DataTransfer();
    data.setData('text/plain', prompt);
    handled = !editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await sleep(300);
    if (!handled && readText(editor).length < Math.min(prompt.length, 20)) document.execCommand('insertText', false, prompt);
  }
  await sleep(600);
  const inserted = handled || readText(editor).length > 0;
  if (!inserted) {
    toast('Sinapse: não consegui inserir o texto. O prompt foi copiado: clique no campo e use Ctrl+V.', false);
    return { ok: false, reason: 'insert-failed' };
  }
  if (!autoSend) {
    toast('Sinapse: prompt inserido. Revise e envie quando quiser.', true);
    return { ok: true, sent: false };
  }

  for (let i = 0; i < 40; i++) {
    let button = null;
    for (let node = editor.parentElement, depth = 0; node && depth < 8 && !button; node = node.parentElement, depth++) {
      for (const selector of SEND) {
        button = [...node.querySelectorAll(selector)].find((b) => {
          const label = `${b.getAttribute('aria-label') || ''} ${b.getAttribute('data-testid') || ''} ${b.title || ''}`;
          return isVisible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !NOT_SEND.test(label);
        });
        if (button) break;
      }
    }
    if (button) {
      button.click();
      return { ok: true, sent: true };
    }
    await sleep(300);
  }
  toast('Sinapse: prompt inserido, mas não achei o botão de enviar. Pressione Enter.', true);
  return { ok: true, sent: false, reason: 'send-not-found' };
}
