// A escuta da frase de ativação, do lado do service worker: decide quando ela roda (ligada neste computador, sem pausa,
// com a tela desbloqueada, sem a janela de anotação aberta e, se escolhido, só com a Sinapse aberta), abre e fecha o
// documento offscreen que ouve (listen.html), guarda o estado para as telas (chrome.storage.session) e, quando ele ouve
// a frase, pede a anotação (ou, num comando de voz como "fiz commit hoje?", a resposta dele). Fechar o documento solta
// o microfone: pausada, a escuta não gasta nada.
import * as db from '../lib/db.js';

const DOCUMENT = 'listen/listen.html';
// Ligada ou não, só neste computador (chrome.storage.local, fora do backup e da sincronização): o microfone de um
// computador não liga porque a escuta foi ligada em outro.
export const WAKE_KEY = 'wake';
// Pausada pela pessoa até retomar (chrome.storage.session: o Chrome reaberto volta a ouvir).
export const WAKE_PAUSE_KEY = 'wakePause';
// O estado para as telas (a barra lateral e as configurações).
export const WAKE_STATUS_KEY = 'wakeStatus';

const PAUSED = {
  paused: 'Pausada: clique para voltar a ouvir',
  locked: 'Pausada com a tela bloqueada',
  note: 'Pausada enquanto a janela de anotação está aberta',
  app: 'Pausada: só ouve com a Sinapse aberta',
};

let chain = Promise.resolve();
let sentConfig = '';

/** A configuração da escuta: a deste computador (ligada) e as das configurações (frase, sensibilidade, idioma…). */
export async function wakeConfig() {
  const [{ [WAKE_KEY]: local = {} }, meta] = await Promise.all([chrome.storage.local.get(WAKE_KEY), db.getMeta()]);
  const s = meta.settings;
  return {
    enabled: local.enabled === true,
    phrase: s.wakePhrase,
    sensitivity: s.wakeSensitivity,
    lang: s.wakeLang,
    sound: s.wakeSound !== false,
    cloud: s.voiceCloud === true,
    scope: s.wakeScope === 'app' ? 'app' : 'chrome',
    commitEnabled: s.voiceCommitEnabled !== false,
    commitPhrase: s.voiceCommitPhrase,
  };
}

const listening = async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(DOCUMENT)] })).length > 0;
const anyTab = async (prefix) => (await chrome.tabs.query({})).some((tab) => (tab.url || tab.pendingUrl || '').startsWith(prefix));

/** Por que a escuta não roda agora ('' = deve rodar). */
async function reasonToStop(config, urls) {
  if (!config.enabled) return 'off';
  if ((await chrome.storage.session.get(WAKE_PAUSE_KEY))[WAKE_PAUSE_KEY]) return 'paused';
  if (chrome.idle && (await chrome.idle.queryState(60)) === 'locked') return 'locked';
  if (await anyTab(urls.note)) return 'note';
  if (config.scope === 'app' && !(await anyTab(urls.app))) return 'app';
  return '';
}

const setStatus = (status) => chrome.storage.session.set({ [WAKE_STATUS_KEY]: { ...status, at: Date.now() } });

async function syncNow(urls) {
  const config = await wakeConfig();
  const reason = await reasonToStop(config, urls);
  const running = await listening();
  if (reason) {
    if (running) await chrome.offscreen.closeDocument().catch(() => {});
    sentConfig = '';
    await setStatus(reason === 'off' ? { state: 'off' } : { state: 'paused', reason, detail: PAUSED[reason] });
    return;
  }
  const text = JSON.stringify(config);
  if (!running) {
    sentConfig = text;
    await setStatus({ state: 'starting', detail: 'Ligando a escuta…' });
    await chrome.offscreen
      .createDocument({ url: DOCUMENT, reasons: ['USER_MEDIA'], justification: 'Ouvir a frase de ativação ("oi jorge") para abrir uma anotação por voz.' })
      .catch((error) => {
        // Outra chamada já abriu o documento.
        if (!/single offscreen/i.test(error?.message)) throw error;
      });
  } else if (text !== sentConfig) {
    sentConfig = text;
    chrome.runtime.sendMessage({ type: 'wake-config-update', config }).catch(() => {});
  }
}

/**
 * Liga a escuta ao service worker. urls: { app, note } (prefixos da tela principal e da janela de anotação).
 * openNote({ text, raise }): abre a anotação (text: o que veio depois da frase). onCommand(nome): responde a um comando
 * de voz ('commit'). Devolve os tratadores das mensagens.
 */
export function initWake({ urls, openNote, onCommand = async () => {} }) {
  const sync = () => {
    chain = chain.then(() => syncNow(urls)).catch((error) => console.warn('Sinapse: escuta da frase de ativação', error));
    return chain;
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'local' && (WAKE_KEY in changes || 'meta' in changes)) || (area === 'session' && WAKE_PAUSE_KEY in changes)) sync();
  });
  chrome.idle?.setDetectionInterval(60);
  chrome.idle?.onStateChanged.addListener(sync);
  // A janela de anotação abre e fecha (a escuta pausa enquanto ela ouve); com "só com a Sinapse aberta", a tela principal.
  chrome.tabs.onCreated.addListener(sync);
  chrome.tabs.onRemoved.addListener(sync);
  chrome.runtime.onStartup.addListener(sync);
  sync();
  return {
    'wake-config': () => wakeConfig(),
    'wake-status': async (msg) => {
      // Um aviso atrasado do documento que já fechou não volta o estado de "pausada".
      if (await listening()) await setStatus(msg.status && typeof msg.status === 'object' ? msg.status : {});
      return {};
    },
    'wake-heard': async (msg) => {
      await openNote({ text: String(msg.text || '').slice(0, 2000), raise: true });
      return {};
    },
    'wake-command': async (msg) => {
      await onCommand(String(msg.command || ''));
      return {};
    },
    // Depois de baixar o idioma ou liberar o microfone: a escuta recomeça do zero. A tela principal também avisa que
    // abriu ("só com a Sinapse aberta").
    'wake-restart': async () => {
      if (await listening()) await chrome.offscreen.closeDocument().catch(() => {});
      sentConfig = '';
      await sync();
      return {};
    },
    'wake-sync': async () => {
      await sync();
      return {};
    },
  };
}
