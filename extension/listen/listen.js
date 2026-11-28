// Escuta da frase de ativação ("oi jorge"), num documento offscreen (sem janela) aberto pelo service worker
// (listen/control.js) quando a escuta está ligada. O microfone fica aberto, mas em silêncio só o detector de fala roda
// (um AudioWorklet, quase sem CPU). Quando alguém fala, o reconhecimento de voz do Chrome liga (no computador, sem
// internet, com o idioma baixado), ouvindo o áudio com 0,6 s de atraso para pegar a fala desde o começo, e procura a
// frase no que entende; achou, avisa o service worker, que abre a anotação com o que veio depois da frase. Depois de
// 1,5 s de silêncio, o reconhecimento desliga. O estado vai para o service worker (as telas mostram) e, durante o teste
// das configurações, o volume e o que foi ouvido vão direto para a tela. Na mesma escuta, o comando de voz "fiz commit
// hoje?" (as frases dele vêm antes das da anotação: "oi jorge, fiz commit hoje?" é o comando, não uma anotação).
import { DEFAULT_COMMIT_PHRASE, matchWake, parsePhrases, phrasesOrDefault } from '../lib/wake.js';
import { localStatus, speechRecognition, useLocal } from '../lib/speech.js';

const PREROLL_S = 0.6;
const STOP_AFTER_SILENCE_MS = 1500;
// Frase achada num trecho ainda provisório: espera o trecho fechar (o que veio depois dela começa a anotação).
const SETTLE_MS = 1200;
const COOLDOWN_MS = 5000;
// Outra tela tomou o reconhecimento (a anotação, um site): espera antes de tentar de novo.
const BUSY_BACKOFF_MS = 20_000;
const ERROR_BACKOFF_MS = 30_000;
const MIC_RETRY_MS = 30_000;
const TEST_MS = 30_000;
const PHRASE_BOOST = 3;

const state = {
  config: null,
  phrases: [],
  commands: [], // { kind, phrases }: os comandos de voz ligados
  local: false,
  audio: null, // { stream, context, vad, track }
  recognition: null,
  ending: false, // o fim da sessão foi pedido aqui (não por outra tela)
  speaking: false,
  stopTimer: 0,
  retryTimer: 0,
  pending: null, // { index, kind ('note' ou o comando), rest, timer }
  // O reconhecimento não ouviu a cópia atrasada do microfone: ouve o microfone direto (sem o atraso).
  directMic: false,
  cooldownUntil: 0,
  backoffUntil: 0,
  testUntil: 0,
  noPhrases: false,
  reported: '',
  current: '', // o último estado mandado (listening, hearing, heard, starting, attention)
  code: '', // o motivo, no estado attention
};

const Recognition = speechRecognition;
const send = (message) => chrome.runtime.sendMessage(message).catch(() => {});
const testing = () => Date.now() < state.testUntil;

/** Estado para as telas: listening (só o detector), hearing (o reconhecimento ligado), heard, starting ou attention. */
function report(status, detail = '', extra = {}) {
  const value = { state: status, detail, engine: state.audio ? (state.local ? 'local' : 'cloud') : '', ...extra };
  state.current = status;
  state.code = extra.code || '';
  const key = JSON.stringify(value);
  if (key === state.reported) return;
  state.reported = key;
  send({ type: 'wake-status', status: value });
}

function attention(code, detail, extra = {}) {
  report('attention', detail, { code, ...extra });
}

/** Onde reconhecer: no computador, com o idioma baixado; pela internet, só se a pessoa permitiu. */
async function chooseEngine() {
  if (!Recognition()) return { ok: false, code: 'unsupported', detail: 'Este Chrome não reconhece voz.' };
  const local = await localStatus(state.config.lang);
  if (local === 'available') return { ok: true, local: true };
  if (state.config.cloud) return { ok: true, local: false };
  const downloadable = local === 'downloadable' || local === 'downloading';
  return {
    ok: false,
    code: 'no-language',
    localStatus: local,
    detail: downloadable
      ? 'Baixe o idioma para ouvir sem internet (Configurações → Anotação por voz).'
      : 'Este idioma não é reconhecido no computador neste Chrome: escolha outro, ou ligue o serviço de voz do Google nas configurações.',
  };
}

// ---------- microfone e detector de fala ----------

async function startAudio() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  let context;
  try {
    // Sem saída de som: o áudio só é analisado (não abre o alto-falante).
    context = new AudioContext({ sampleRate: 16000, latencyHint: 'playback', sinkId: { type: 'none' } });
  } catch {
    context = new AudioContext({ sampleRate: 16000, latencyHint: 'playback' });
  }
  try {
    if (context.state !== 'running') await context.resume();
    await context.audioWorklet.addModule(chrome.runtime.getURL('listen/vad-worklet.js'));
    const source = context.createMediaStreamSource(stream);
    const vad = new AudioWorkletNode(context, 'sinapse-vad', { numberOfInputs: 1, numberOfOutputs: 0 });
    vad.port.onmessage = (event) => onVad(event.data);
    source.connect(vad);
    // A cópia atrasada que o reconhecimento ouve: quando ele liga, o começo da fala ("oi") ainda está chegando.
    const delay = context.createDelay(2);
    delay.delayTime.value = PREROLL_S;
    const destination = context.createMediaStreamDestination();
    source.connect(delay).connect(destination);
    const [mic] = stream.getAudioTracks();
    mic.addEventListener('ended', () => restartAudio('O microfone foi desconectado.'));
    return { stream, context, vad, track: destination.stream.getAudioTracks()[0] };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    context.close().catch(() => {});
    throw error;
  }
}

async function stopAudio() {
  stopRecognition(true);
  const audio = state.audio;
  state.audio = null;
  state.speaking = false;
  if (!audio) return;
  audio.stream.getTracks().forEach((track) => track.stop());
  audio.track?.stop();
  await audio.context.close().catch(() => {});
}

/** Liga o microfone e o detector; sem microfone (ou ocupado por outro programa), tenta de novo depois. */
async function ensureAudio() {
  clearTimeout(state.retryTimer);
  if (state.audio) return true;
  report('starting', 'Ligando o microfone…');
  try {
    state.audio = await startAudio();
    if (testing()) state.audio.vad.port.postMessage({ levels: true });
    return true;
  } catch (error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
      attention('blocked', 'O Chrome não liberou o microfone para a Sinapse. Ligue a escuta de novo nas configurações para pedir a permissão.');
      return false;
    }
    attention(
      'no-mic',
      error?.name === 'NotFoundError' ? 'Nenhum microfone encontrado: a escuta volta quando um for conectado.' : `O microfone não abriu (${error?.message || error?.name}). Tentando de novo…`,
    );
    state.retryTimer = setTimeout(() => ensureAudio().then((ok) => ok && report('listening')), MIC_RETRY_MS);
    return false;
  }
}

async function restartAudio(reason) {
  await stopAudio();
  attention('no-mic', reason);
  state.retryTimer = setTimeout(() => ensureAudio().then((ok) => ok && report('listening')), 2000);
}

function onVad(message) {
  if (message.type === 'level') {
    if (testing()) send({ type: 'wake-live', level: { db: message.db, floor: message.floor, speaking: message.speaking } });
    return;
  }
  if (message.type === 'speech') {
    state.speaking = true;
    clearTimeout(state.stopTimer);
    startRecognition();
  } else if (message.type === 'silence') {
    state.speaking = false;
    clearTimeout(state.stopTimer);
    state.stopTimer = setTimeout(() => stopRecognition(false), STOP_AFTER_SILENCE_MS);
  }
}

// ---------- reconhecimento ----------

function startRecognition() {
  const now = Date.now();
  if (state.recognition || !state.audio || now < state.cooldownUntil || now < state.backoffUntil) return;
  const R = Recognition();
  if (!R) return;
  const recognition = new R();
  recognition.lang = state.config.lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  if (state.local) {
    useLocal(recognition);
    // O nome da frase tem prioridade no reconhecimento no computador ("jorge" e não "jorgi").
    if (!state.noPhrases && typeof globalThis.SpeechRecognitionPhrase === 'function' && 'phrases' in recognition) {
      try {
        recognition.phrases = [...state.phrases, ...state.commands.flatMap((c) => c.phrases)].map((words) => new globalThis.SpeechRecognitionPhrase(words.join(' '), PHRASE_BOOST));
      } catch {
        state.noPhrases = true;
      }
    }
  }
  recognition.addEventListener('result', (event) => onResult(recognition, event));
  recognition.addEventListener('error', (event) => onError(recognition, event));
  recognition.addEventListener('end', () => onEnd(recognition));
  state.recognition = recognition;
  state.ending = false;
  try {
    if (state.directMic) recognition.start();
    else recognition.start(state.audio.track);
  } catch (error) {
    if (error?.name !== 'TypeError' || state.directMic) {
      state.recognition = null;
      return;
    }
    // Chrome sem reconhecimento a partir de uma faixa de áudio: ouve o microfone direto (sem o atraso).
    state.directMic = true;
    try {
      recognition.start();
    } catch {
      state.recognition = null;
      return;
    }
  }
  report('hearing');
}

function stopRecognition(abort) {
  clearTimeout(state.stopTimer);
  const recognition = state.recognition;
  if (!recognition) return;
  state.ending = true;
  try {
    if (abort) recognition.abort();
    else recognition.stop();
  } catch {
    // já tinha parado
  }
}

function onResult(recognition, event) {
  if (recognition !== state.recognition) return;
  for (let index = event.resultIndex; index < event.results.length; index++) {
    const result = event.results[index];
    const texts = Array.from(result, (alternative) => alternative.transcript).filter(Boolean);
    let match = null;
    for (const text of texts) {
      match = findPhrase(text);
      if (match) break;
    }
    if (testing()) send({ type: 'wake-live', text: texts[0] || '', final: result.isFinal, matched: !!match, kind: match?.kind || '' });
    if (!match) {
      // O trecho em que a frase parecia estar fechou sem ela: era engano.
      if (result.isFinal && state.pending?.index === index) cancelPending();
      continue;
    }
    if (testing()) continue;
    if (result.isFinal) {
      trigger(match.kind, match.rest);
      return;
    }
    settle(index, match.kind, match.rest);
  }
}

/** Um comando de voz (primeiro) ou a frase da anotação no texto: { kind, rest } ou null. */
function findPhrase(text) {
  for (const command of state.commands) {
    const hit = matchWake(text, command.phrases, state.config.sensitivity);
    if (hit) return { kind: command.kind, rest: hit.rest };
  }
  const hit = matchWake(text, state.phrases, state.config.sensitivity);
  return hit ? { kind: 'note', rest: hit.rest } : null;
}

// Um comando achado depois ("oi jorge" e, no mesmo trecho, "fiz commit hoje") toma o lugar da anotação.
function settle(index, kind, rest) {
  if (state.pending) {
    state.pending.rest = rest;
    if (kind !== 'note') state.pending.kind = kind;
    return;
  }
  state.pending = { index, kind, rest, timer: setTimeout(() => trigger(state.pending?.kind ?? kind, state.pending?.rest ?? rest), SETTLE_MS) };
}

function cancelPending() {
  clearTimeout(state.pending?.timer);
  state.pending = null;
}

/**
 * Ouviu a frase: para de reconhecer, toca o som e pede a anotação (com o que veio depois da frase) ou, num comando de
 * voz, a resposta dele.
 */
function trigger(kind, rest) {
  cancelPending();
  const now = Date.now();
  if (now < state.cooldownUntil) return;
  state.cooldownUntil = now + COOLDOWN_MS;
  stopRecognition(true);
  if (state.config.sound) chime();
  report('heard');
  if (kind === 'note') send({ type: 'wake-heard', text: rest });
  else send({ type: 'wake-command', command: kind });
}

function onError(recognition, event) {
  if (recognition !== state.recognition) return;
  const { error } = event;
  if (error === 'no-speech') return;
  if (error === 'aborted') {
    if (!state.ending) state.backoffUntil = Date.now() + BUSY_BACKOFF_MS;
    return;
  }
  if (error === 'phrases-not-supported') {
    state.noPhrases = true;
    return;
  }
  if (state.local && (error === 'service-not-allowed' || error === 'language-not-supported')) {
    // O Chrome recusou o idioma no computador (apagado, ou não liberado para a Sinapse): escolhe de novo, sem passar
    // para a internet se a pessoa não permitiu. Recusado outra vez com o idioma baixado, espera antes da próxima fala.
    state.backoffUntil = Date.now() + ERROR_BACKOFF_MS;
    state.local = false;
    apply(state.config, { force: true, keepBackoff: true });
    return;
  }
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    attention('blocked', 'O Chrome não liberou o reconhecimento de voz para a Sinapse.');
    state.backoffUntil = Date.now() + ERROR_BACKOFF_MS;
    return;
  }
  if (error === 'audio-capture' && !state.directMic) {
    // O reconhecimento não ouviu a cópia atrasada do microfone: daqui em diante, o microfone direto (a fala que
    // continua recomeça em onEnd).
    state.directMic = true;
    return;
  }
  state.backoffUntil = Date.now() + ERROR_BACKOFF_MS;
  if (error === 'network') attention('network', 'Sem conexão com o serviço de voz do Google: tentando de novo em 30 s.');
  else if (error === 'audio-capture') restartAudio('O microfone parou de mandar som.');
  else attention('error', `Erro no reconhecimento de voz (${error}): tentando de novo em 30 s.`);
}

function onEnd(recognition) {
  if (recognition !== state.recognition) return;
  state.recognition = null;
  if (state.current === 'hearing') report('listening');
  // O Chrome encerrou a sessão com a fala ainda acontecendo: recomeça.
  if (state.speaking && !state.ending) setTimeout(startRecognition, 250);
}

/** Um "plim" curto e baixo, para saber que a frase foi ouvida. */
function chime() {
  try {
    const context = new AudioContext();
    const start = context.currentTime + 0.02;
    [
      [880, 0],
      [1318.5, 0.1],
    ].forEach(([frequency, at]) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.1, start + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.18);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + at);
      oscillator.stop(start + at + 0.2);
    });
    setTimeout(() => context.close().catch(() => {}), 800);
  } catch {
    // sem saída de som: segue sem o plim
  }
}

// ---------- configuração ----------

/** Aplica a configuração; idioma ou motor diferentes recomeçam o reconhecimento (o microfone continua aberto). */
async function apply(config, { force = false, keepBackoff = false } = {}) {
  const previous = state.config;
  state.config = config;
  state.phrases = phrasesOrDefault(config.phrase);
  const commit = parsePhrases(config.commitPhrase);
  state.commands = config.commitEnabled ? [{ kind: 'commit', phrases: commit.length ? commit : parsePhrases(DEFAULT_COMMIT_PHRASE) }] : [];
  if (!force && previous && state.audio && previous.lang === config.lang && previous.cloud === config.cloud) return;
  stopRecognition(true);
  const engine = await chooseEngine();
  if (!engine.ok) {
    await stopAudio();
    attention(engine.code, engine.detail, { localStatus: engine.localStatus });
    return;
  }
  state.local = engine.local;
  if (!keepBackoff) state.backoffUntil = 0;
  if (await ensureAudio()) report('listening');
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'wake-config-update' && message.config) apply(message.config);
  else if (message?.type === 'wake-test') {
    state.testUntil = message.on ? Date.now() + TEST_MS : 0;
    state.audio?.vad.port.postMessage({ levels: !!message.on });
  }
});

navigator.mediaDevices.addEventListener('devicechange', () => {
  if (!state.audio && state.config && state.code === 'no-mic') ensureAudio().then((ok) => ok && report('listening'));
});

const config = await send({ type: 'wake-config' });
if (config?.enabled) await apply(config);
