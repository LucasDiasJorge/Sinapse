export const AI_PROVIDERS = {
  claude: { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', origin: /^https:\/\/claude\.ai\// },
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', origin: /^https:\/\/(chatgpt\.com|chat\.openai\.com)\// },
};

export const providerOf = (id) => AI_PROVIDERS[id] || AI_PROVIDERS.claude;

const ANSWER_POLL_MS = 3000;
const ANSWER_TIMEOUT_MS = 10 * 60_000;

/**
 * Lê a aba da IA até a resposta ficar completa: a IA parou de escrever e extract() deu o mesmo resultado em leituras seguidas.
 * extract(leitura) → { value, key } ou null enquanto não há resposta. Devolve value; null = cancelado (job.cancelled).
 * Serve à tela principal e ao service worker (nota da IA ao adicionar).
 */
export async function waitForAiAnswer(tabId, extract, job) {
  if (!tabId) throw new Error('Não encontrei a aba da IA.');
  const deadline = Date.now() + ANSWER_TIMEOUT_MS;
  let lastKey = null;
  let stable = 0;
  while (!job.cancelled) {
    if (Date.now() > deadline) throw new Error('A resposta da IA não chegou em 10 minutos.');
    await new Promise((resolve) => setTimeout(resolve, ANSWER_POLL_MS));
    if (job.cancelled) break;
    let read = null;
    try {
      [{ result: read } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: readAiAnswer });
    } catch {
      if (!(await chrome.tabs.get(tabId).catch(() => null))) throw new Error('A aba da IA foi fechada antes da resposta.');
      continue; // carregando ou na tela de login
    }
    const found = read ? extract(read) : null;
    stable = found && found.key === lastKey ? stable + 1 : found ? 1 : 0;
    lastKey = found ? found.key : null;
    // Se o site renomear o botão "parar", a repetição em várias leituras seguidas basta.
    if ((stable >= 2 && !read.busy) || stable >= 4) return found.value;
  }
  return null;
}

/** Conversas que content/extract.js sabe ler turno a turno (manter em sincronia com AI_CHATS de lá). */
export const isAiChatUrl = (url) => /^https:\/\/(chatgpt\.com|chat\.openai\.com|claude\.ai|gemini\.google\.com)\//.test(String(url || ''));

/**
 * Executada DENTRO da aba do Claude/ChatGPT via chrome.scripting (precisa ser autocontida).
 * Devolve os blocos de código e o texto da última resposta da IA, e se ela ainda está escrevendo.
 */
export function readAiAnswer() {
  // innerText (página viva) preserva as quebras de linha de blocos desenhados com uma <div>/<span> por linha.
  const codeText = (pre) => {
    const code = pre.querySelector('code, .cm-content') || pre;
    return code.innerText || code.textContent || '';
  };
  const blocks = [...document.querySelectorAll('pre')].map(codeText).slice(-4);
  // Marcação atual e anterior do ChatGPT (data-message-role / data-message-author-role) e do Claude (assistant-message / font-claude-*).
  const answers = document.querySelectorAll(
    '[data-message-role="assistant"], [data-message-author-role="assistant"], [data-testid="assistant-message"], .font-claude-response, .font-claude-message, [data-is-streaming]',
  );
  const last = answers[answers.length - 1];
  const busy = !!document.querySelector(
    'button[data-testid="stop-button"], button[aria-label*="stop" i], button[aria-label*="parar" i], button[aria-label*="interromper" i], [data-is-streaming="true"]',
  );
  return {
    blocks,
    answerBlocks: last ? [...last.querySelectorAll('pre')].map(codeText) : [],
    answer: last ? last.innerText || last.textContent || '' : '',
    busy,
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
    toast('Estudoteca: não encontrei o campo de mensagem (você está logado?). O prompt foi copiado: clique no campo e use Ctrl+V.', false);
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
    toast('Estudoteca: não consegui inserir o texto. O prompt foi copiado: clique no campo e use Ctrl+V.', false);
    return { ok: false, reason: 'insert-failed' };
  }
  if (!autoSend) {
    toast('Estudoteca: prompt inserido. Revise e envie quando quiser.', true);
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
  toast('Estudoteca: prompt inserido, mas não achei o botão de enviar. Pressione Enter.', true);
  return { ok: true, sent: false, reason: 'send-not-found' };
}
