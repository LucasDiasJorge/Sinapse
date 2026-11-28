// A escuta da frase de ativação ("oi jorge") na tela principal: o botão no pé da barra lateral (ouvindo, pausada ou
// precisando de atenção; um clique pausa ou retoma) e o que as configurações usam para ligá-la neste computador, pedir
// o microfone e testar. A escuta roda fora das telas (listen/), com o service worker no comando (listen/control.js); o
// idioma no computador (conferir e baixar) fica em lib/speech.js.
import * as store from './store.js';
import { sendMessage } from '../lib/dom.js';
import { displayPhrase } from '../lib/wake.js';
import { WAKE_KEY, WAKE_PAUSE_KEY, WAKE_STATUS_KEY } from '../listen/control.js';

const MIC_ON = '\uE720';
const MIC_OFF = '\uF781';
const ATTENTION = {
  'no-language': 'baixe o idioma',
  blocked: 'microfone bloqueado',
  'no-mic': 'sem microfone',
  network: 'sem internet',
  unsupported: 'sem reconhecimento de voz',
};

export const wakeEnabled = async () => (await chrome.storage.local.get(WAKE_KEY))[WAKE_KEY]?.enabled === true;
export const wakeStatus = async () => (await chrome.storage.session.get(WAKE_STATUS_KEY))[WAKE_STATUS_KEY] || null;

/** Liga ou desliga a escuta neste computador (ligar tira a pausa). */
export async function setWakeEnabled(on) {
  await chrome.storage.local.set({ [WAKE_KEY]: { enabled: !!on } });
  if (on) await chrome.storage.session.remove(WAKE_PAUSE_KEY);
}

/** Pausa até a pessoa retomar (ou o Chrome reabrir). */
export async function setWakePaused(on) {
  if (on) await chrome.storage.session.set({ [WAKE_PAUSE_KEY]: { at: Date.now() } });
  else await chrome.storage.session.remove(WAKE_PAUSE_KEY);
}

/** Avisa quando a escuta muda (ligada, estado). Devolve a função que para de avisar. */
export function onWakeChange(fn) {
  const listener = (changes, area) => {
    if ((area === 'session' && (WAKE_STATUS_KEY in changes || WAKE_PAUSE_KEY in changes)) || (area === 'local' && WAKE_KEY in changes)) fn();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Pede o microfone aqui, numa tela: a escuta, sem janela, não consegue mostrar o pedido de permissão do Chrome. */
export async function requestMic() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true };
  } catch (error) {
    const messages = {
      NotAllowedError: 'O microfone está bloqueado para a Sinapse. Libere em chrome://settings/content/microphone e tente de novo.',
      NotFoundError: 'Nenhum microfone encontrado. Confira se ele está conectado e liberado no Windows (Privacidade e segurança → Microfone).',
    };
    return { ok: false, error: messages[error?.name] || `O microfone não abriu: ${error?.message || error}` };
  }
}

/** A escuta recomeça do zero (depois de baixar o idioma ou liberar o microfone). */
export const restartWake = () => sendMessage({ type: 'wake-restart' });

/** Liga ou desliga o teste: por 30 s, a escuta manda o volume e o que ouviu (mensagens wake-live), sem abrir anotação. */
export const testWake = (on) => chrome.runtime.sendMessage({ type: 'wake-test', on }).catch(() => {});

/** O que o botão da barra lateral mostra; null = escondido (escuta desligada). */
export function describeWake(status, enabled, phraseSetting = store.settings().wakePhrase) {
  if (!enabled || status?.state === 'off') return null;
  const phrase = displayPhrase(phraseSetting);
  const state = status?.state || 'starting';
  if (state === 'listening' || state === 'hearing') {
    const engine = status?.engine === 'cloud' ? 'Reconhecimento pela internet (Google).' : 'Reconhecimento no computador, sem internet.';
    return { state, label: `Ouvindo “${phrase}”`, title: `Diga “${phrase}” para abrir uma anotação, de qualquer programa. ${engine} Clique para pausar.` };
  }
  if (state === 'heard') return { state: 'hearing', label: 'Ouvi! Abrindo a anotação…', title: '' };
  if (state === 'paused') {
    const byYou = status.reason === 'paused';
    return { state: 'paused', label: 'Escuta pausada', title: `${status.detail || 'Pausada'}.${byYou ? '' : ' Clique para pausar até você retomar.'}` };
  }
  if (state === 'attention') return { state: 'attention', label: `Escuta: ${ATTENTION[status.code] || 'veja o aviso'}`, title: `${status.detail || ''} Clique para abrir as configurações.`.trim() };
  return { state: 'starting', label: 'Ligando a escuta…', title: status?.detail || '' };
}

/** O botão da escuta no pé da barra lateral. */
export function initWakeButton() {
  const button = document.getElementById('wake-button');
  if (!button) return;
  const label = button.querySelector('#wake-label');
  const icon = button.querySelector('.nav-icon');
  const draw = async () => {
    const [enabled, status] = await Promise.all([wakeEnabled(), wakeStatus()]);
    const view = describeWake(status, enabled);
    button.hidden = !view;
    if (!view) return;
    button.dataset.state = view.state;
    button.title = view.title;
    label.textContent = view.label;
    icon.textContent = view.state === 'paused' ? MIC_OFF : MIC_ON;
  };
  button.addEventListener('click', async () => {
    const status = await wakeStatus();
    if (status?.state === 'attention') {
      location.hash = '#/config?secao=voz';
      return;
    }
    await setWakePaused(!(status?.state === 'paused' && status.reason === 'paused'));
  });
  onWakeChange(draw);
  store.subscribe((change) => {
    if (change.meta) draw();
  });
  // Com "só com a Sinapse aberta", a escuta começa quando esta tela abre.
  sendMessage({ type: 'wake-sync' }).catch(() => {});
  draw();
}
