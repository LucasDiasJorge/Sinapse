// Janela de anotação por voz, aberta pelo atalho global ou pela frase de ativação (background.js, openQuickNote).
// Começa a ouvir ao abrir, mostra a transcrição ao vivo e grava a anotação enquanto ela é ditada ou digitada; a aba
// Anotações do app acompanha pelo chrome.storage. A voz é reconhecida no computador, sem internet, com o idioma baixado
// no Chrome (lib/speech.js); sem ele, a janela oferece o download (um clique) e, enquanto isso, só dá para digitar. O
// serviço de voz do Google (o áudio vai para a internet) só entra se a pessoa ligar essa opção nas configurações.
import * as db from '../lib/db.js';
import { $, applyAppearance, html } from '../lib/dom.js';
import { watchAccent } from '../lib/accent.js';
import { appendSpeech, categorizeNote, normalizeNote } from '../lib/notes.js';
import { VOICE_LANGS, installLocal, localStatus, speechRecognition, useLocal } from '../lib/speech.js';

const LANG_KEY = 'estudoteca:note-lang';
const SAVE_DELAY_MS = 400;
// O Chrome encerra a escuta depois de um tempo em silêncio: ela recomeça sozinha até este tanto de vezes sem fala.
const QUIET_RESTARTS = 4;
const STOP_WAIT_MS = 1500;
// Com o idioma baixando (pedido aqui ou nas configurações), confere a cada tanto se já terminou.
const DOWNLOAD_CHECK_MS = 2000;

const Recognition = speechRecognition();
const els = {
  text: $('#text'),
  interim: $('#interim'),
  status: $('#status'),
  engine: $('#engine'),
  mic: $('#mic'),
  lang: $('#lang'),
  category: $('#category'),
  categoryLabel: $('#category-label'),
  alert: $('#alert'),
  save: $('#save'),
  discard: $('#discard'),
};
const state = {
  meta: null,
  note: null, // a anotação já gravada; null até haver texto
  chosenCategory: '', // área escolhida antes de haver texto
  voiced: false,
  recognition: null,
  wanted: false, // o microfone está "ligado" para a pessoa
  quiet: 0,
  local: false, // o idioma está baixado: a voz é reconhecida no computador
  localStatus: 'unavailable',
  installing: false,
  downloadTimer: 0,
  closing: false,
  ended: null,
};

const categoryName = (id) => state.meta.categories.find((c) => c.id === id)?.name ?? 'Outros';
const langName = () => VOICE_LANGS.find(([code]) => code === els.lang.value)?.[1] ?? els.lang.value;
// O serviço de voz do Google, só se a pessoa ligou (Configurações → Anotação por voz).
const cloudAllowed = () => state.meta.settings.voiceCloud === true;
/** Dá para ouvir agora: no computador ou, se permitido, pelo Google. */
const canListen = () => !!Recognition && (state.local || cloudAllowed());

function setStatus(text, mode) {
  els.status.textContent = text;
  document.body.dataset.mode = mode;
  els.mic.setAttribute('aria-pressed', String(mode === 'listening'));
}

/** Mostra (ou esconde, sem conteúdo) o aviso; kind 'info' para o que não é erro. */
function showAlert(content, kind = 'error') {
  els.alert.hidden = !content;
  els.alert.dataset.kind = kind;
  els.alert.innerHTML = content ? String(content) : '';
}

// ---------- gravação ----------

let timer = null;
let chain = Promise.resolve();

/** Grava o texto como está; as gravações vão em fila, para uma antiga não chegar depois da nova. final: sem texto, apaga. */
function persist({ final = false } = {}) {
  clearTimeout(timer);
  const text = els.text.value.trim();
  chain = chain
    .then(async () => {
      if (!text) {
        if (final && state.note) await db.deleteNote(state.note.id);
        if (final) state.note = null;
        return;
      }
      const now = Date.now();
      const base = state.note ?? { createdAt: now, lang: els.lang.value, ...(state.chosenCategory ? { category: state.chosenCategory, categorySource: 'user' } : {}) };
      // A aba Anotações pode ter guardado uma resposta da IA nesta anotação enquanto ela continua aberta aqui.
      const stored = state.note ? await db.getNote(state.note.id) : null;
      state.note = categorizeNote(normalizeNote({ ...base, replies: stored?.replies ?? base.replies, text, source: state.voiced ? 'voice' : 'typed', updatedAt: now }), state.meta);
      await db.putNote(state.note);
      showCategory();
    })
    .catch((error) => showAlert(html`Não deu para salvar a anotação: ${error.message}`));
  return chain;
}

const scheduleSave = () => {
  clearTimeout(timer);
  timer = setTimeout(persist, SAVE_DELAY_MS);
};

function fillCategories() {
  els.category.innerHTML = String(html`${state.meta.categories.map((c) => html`<option value="${c.id}">${c.icon} ${c.name}</option>`)}`);
}

function showCategory() {
  els.category.value = state.note?.category || state.chosenCategory || 'outros';
  els.categoryLabel.textContent = state.chosenCategory || state.note?.categorySource === 'user' ? 'Área' : 'Área sugerida';
}

// ---------- reconhecimento de voz ----------

/** Confere o idioma no computador: baixado (reconhece sem internet), baixável, baixando ou indisponível. */
async function prepareEngine() {
  state.localStatus = await localStatus(els.lang.value);
  state.local = state.localStatus === 'available';
  clearTimeout(state.downloadTimer);
  if (state.localStatus === 'downloading') state.downloadTimer = setTimeout(checkDownload, DOWNLOAD_CHECK_MS);
}

/** O idioma estava baixando: terminou, começa a ouvir no computador. */
async function checkDownload() {
  await prepareEngine();
  if (!state.local) return;
  describeEngine();
  showAlert('');
  await stopListening();
  state.quiet = 0;
  listen();
}

const downloading = () => state.installing || state.localStatus === 'downloading';

function describeEngine() {
  if (!Recognition) els.engine.textContent = '';
  else if (state.local) els.engine.textContent = 'Voz reconhecida no computador, sem internet';
  else if (downloading()) els.engine.textContent = `Baixando o ${langName()} para ouvir sem internet…`;
  else if (cloudAllowed()) {
    els.engine.innerHTML = String(
      html`Voz reconhecida pelo Google, pela internet${state.localStatus === 'downloadable' ? html` · <button class="qn-link" type="button" data-act="install">ouvir sem internet</button>` : ''}`,
    );
  } else els.engine.textContent = 'Voz só no computador: o Google não é usado';
}

/** Sem o idioma baixado (e sem o Google): baixar, esperar o download ou digitar. */
function explainLanguage() {
  if (downloading()) {
    setStatus('Baixando o idioma…', 'paused');
    showAlert(html`Baixando o ${langName()} no Chrome, só desta vez (pode levar alguns minutos). A anotação começa a ouvir quando terminar: deixe esta janela aberta. Enquanto isso, dá para digitar.`, 'info');
  } else if (state.localStatus === 'downloadable') {
    setStatus('Falta baixar o idioma', 'paused');
    showAlert(
      html`
      Para ditar sem internet, baixe o ${langName()} no Chrome, só uma vez. Depois, nada do que você fala sai do computador. Enquanto isso, dá para digitar.
      <div class="row row-wrap"><button class="btn btn-sm btn-primary" type="button" data-act="install">⬇ Baixar o idioma</button></div>`,
      'info',
    );
  } else {
    setStatus('Sem ditado: digite a anotação', 'paused');
    showAlert(
      html`
      Este Chrome não reconhece ${langName()} no computador. Para ditar assim mesmo, ligue o serviço de voz do Google nas configurações (a voz vai para a internet).
      <div class="row row-wrap"><button class="btn btn-sm" type="button" data-act="settings">Abrir as configurações</button></div>`,
      'info',
    );
  }
}

function addFinal(transcript) {
  if (!String(transcript).trim()) return;
  const area = els.text;
  const following = document.activeElement !== area || area.selectionEnd === area.value.length;
  const { selectionStart, selectionEnd } = area;
  area.value = appendSpeech(area.value, transcript);
  if (following) {
    area.setSelectionRange(area.value.length, area.value.length);
    area.scrollTop = area.scrollHeight;
  } else area.setSelectionRange(selectionStart, selectionEnd);
  state.voiced = true;
  scheduleSave();
}

function onResult(event) {
  state.quiet = 0;
  let interim = '';
  for (let i = event.resultIndex; i < event.results.length; i++) {
    const result = event.results[i];
    const transcript = result[0]?.transcript ?? '';
    if (result.isFinal) addFinal(transcript);
    else interim += transcript;
  }
  els.interim.textContent = interim.trim();
}

async function onError(event) {
  const { error } = event;
  if (error === 'no-speech' || error === 'aborted') return;
  if (state.local && (error === 'service-not-allowed' || error === 'language-not-supported')) {
    // O Chrome recusou o idioma no computador (apagado, ou ainda não liberado para a Sinapse): confere de novo e não
    // passa para o Google sem a pessoa ter permitido.
    state.wanted = false;
    await prepareEngine();
    describeEngine();
    if (!state.local && cloudAllowed()) {
      state.wanted = true;
      return; // o fim da escuta recomeça pelo Google
    }
    if (!state.local) {
      explainLanguage();
      return;
    }
    setStatus('Não estou ouvindo', 'error');
    showAlert(html`O Chrome recusou o reconhecimento no computador agora. <button class="btn btn-sm" type="button" data-act="retry">Tentar de novo</button>`);
    return;
  }
  state.wanted = false;
  setStatus('Não estou ouvindo', 'error');
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    const permission = await navigator.permissions?.query({ name: 'microphone' }).catch(() => null);
    showAlert(html`
      ${permission?.state === 'denied' ? 'O microfone está bloqueado para a Sinapse.' : 'O Chrome não liberou o microfone.'}
      Libere o microfone para a Sinapse e tente de novo; enquanto isso, dá para digitar.
      <div class="row row-wrap">
        <button class="btn btn-sm" type="button" data-act="permissions">Abrir as permissões</button>
        <button class="btn btn-sm" type="button" data-act="retry">Tentar de novo</button>
      </div>`);
    return;
  }
  const messages = {
    'audio-capture': 'Nenhum microfone encontrado. Confira se ele está conectado e liberado no Windows (Configurações → Privacidade e segurança → Microfone).',
    network: `Sem conexão com o serviço de voz do Chrome.${state.localStatus === 'downloadable' ? ' Use "ouvir sem internet" para reconhecer no computador.' : ''}`,
    'language-not-supported': 'O reconhecimento de voz do Chrome não aceita este idioma.',
  };
  showAlert(html`${messages[error] ?? `Erro no reconhecimento de voz (${error}).`} <button class="btn btn-sm" type="button" data-act="retry">Tentar de novo</button>`);
}

function onEnd(recognition) {
  if (state.recognition === recognition) state.recognition = null;
  // Trecho que não chegou a ser confirmado: entra assim mesmo, para nada do que foi dito se perder.
  if (els.interim.textContent.trim()) addFinal(els.interim.textContent);
  els.interim.textContent = '';
  state.ended?.();
  state.ended = null;
  if (state.closing || !state.wanted) {
    if (!state.closing && document.body.dataset.mode !== 'error') setStatus('Pausado', 'paused');
    return;
  }
  if (state.quiet++ < QUIET_RESTARTS) {
    setTimeout(() => state.wanted && !state.recognition && !state.closing && listen(), 200);
    return;
  }
  state.wanted = false;
  setStatus('Pausado depois de um tempo em silêncio', 'paused');
}

function listen() {
  if (!Recognition) {
    setStatus('Este navegador não reconhece voz: digite a anotação', 'error');
    return;
  }
  if (!canListen()) {
    explainLanguage();
    return;
  }
  state.wanted = true;
  if (state.recognition) return;
  const recognition = new Recognition();
  recognition.lang = els.lang.value;
  recognition.continuous = true;
  recognition.interimResults = true;
  // Pontuação inferida pelas pausas e pela entonação (Chrome 151+), sem precisar falar "vírgula".
  if ('unspokenPunctuation' in recognition) recognition.unspokenPunctuation = true;
  if (state.local) useLocal(recognition);
  recognition.addEventListener('start', () => setStatus('Ouvindo…', 'listening'));
  recognition.addEventListener('result', onResult);
  recognition.addEventListener('error', onError);
  recognition.addEventListener('end', () => onEnd(recognition));
  state.recognition = recognition;
  try {
    recognition.start();
  } catch (error) {
    state.recognition = null;
    state.wanted = false;
    setStatus(`Não deu para ouvir: ${error.message}`, 'error');
  }
}

/** Para de ouvir e espera o último trecho ser confirmado (o Chrome manda o resultado final ao parar). */
function stopListening() {
  state.wanted = false;
  const recognition = state.recognition;
  if (!recognition) return Promise.resolve();
  return new Promise((resolve) => {
    state.ended = resolve;
    setTimeout(resolve, STOP_WAIT_MS);
    try {
      recognition.stop();
    } catch {
      resolve();
    }
  });
}

function toggle() {
  if (state.wanted || state.recognition) {
    stopListening();
    return;
  }
  // Sem o idioma (e sem o Google), o microfone baixa o idioma: o clique é o gesto que o Chrome pede para baixar.
  if (Recognition && !canListen() && state.localStatus === 'downloadable') {
    installLanguage();
    return;
  }
  state.quiet = 0;
  showAlert('');
  listen();
}

/** Baixa o idioma (chamada no clique) e, pronto, começa a ouvir no computador. */
async function installLanguage() {
  if (state.installing) return;
  const lang = els.lang.value;
  state.installing = true;
  describeEngine();
  if (!state.wanted) explainLanguage();
  let ok = false;
  let failure = '';
  try {
    ok = await installLocal(lang);
  } catch (error) {
    failure = error?.name === 'NotAllowedError' ? 'o Chrome só baixa depois de um clique: clique de novo em “Baixar o idioma”.' : error?.message || String(error);
  }
  state.installing = false;
  if (lang !== els.lang.value || state.closing) return;
  await prepareEngine();
  describeEngine();
  if (state.local) {
    showAlert('');
    await stopListening();
    state.quiet = 0;
    listen();
    return;
  }
  if (downloading()) {
    explainLanguage();
    return;
  }
  setStatus('Não deu para baixar o idioma', 'error');
  showAlert(html`
    ${failure ? html`Não deu para baixar o idioma: ${failure}` : 'O Chrome não conseguiu baixar o idioma (falta de espaço em disco ou de internet?).'}
    <div class="row row-wrap"><button class="btn btn-sm" type="button" data-act="install">Tentar de novo</button></div>`);
}

// ---------- fechar ----------

async function closeWindow() {
  const tab = await chrome.tabs.getCurrent().catch(() => null);
  if (tab) await chrome.tabs.remove(tab.id);
  else window.close();
}

/** Salvar e fechar (Ctrl+Enter, Esc ou o botão): o que foi dito até agora fica guardado. */
async function finish() {
  if (state.closing) return;
  state.closing = true;
  await stopListening();
  await persist({ final: true });
  if (state.note) {
    setStatus(`Salva em ${categoryName(state.note.category)}`, 'saved');
    await new Promise((resolve) => setTimeout(resolve, 650));
  }
  await closeWindow();
}

async function discard() {
  if (state.closing) return;
  state.closing = true;
  await stopListening();
  clearTimeout(timer);
  await chain;
  if (state.note) await db.deleteNote(state.note.id);
  await closeWindow();
}

// ---------- início ----------

async function init() {
  state.meta = await db.getMeta();
  applyAppearance(state.meta.settings, { backdrop: true });
  watchAccent();
  els.lang.innerHTML = String(html`${VOICE_LANGS.map(([code, name]) => html`<option value="${code}">${name}</option>`)}`);
  els.lang.value = localStorage.getItem(LANG_KEY) || 'pt-BR';
  if (!els.lang.value) els.lang.value = 'pt-BR';
  fillCategories();
  showCategory();
  els.text.focus();

  els.text.addEventListener('input', scheduleSave);
  els.mic.addEventListener('click', toggle);
  els.save.addEventListener('click', finish);
  els.discard.addEventListener('click', discard);
  els.category.addEventListener('change', () => {
    state.chosenCategory = els.category.value;
    if (state.note) state.note = { ...state.note, category: state.chosenCategory, categorySource: 'user' };
    showCategory();
    scheduleSave();
  });
  els.lang.addEventListener('change', async () => {
    localStorage.setItem(LANG_KEY, els.lang.value);
    await stopListening();
    await prepareEngine();
    describeEngine();
    showAlert('');
    state.quiet = 0;
    listen();
  });
  document.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'install') installLanguage();
    else if (act === 'retry') toggle();
    else if (act === 'settings') chrome.runtime.sendMessage({ type: 'open-app', hash: '#/config?secao=voz' }).catch(() => {});
    else if (act === 'permissions') chrome.tabs.create({ url: `chrome://settings/content/siteDetails?site=${encodeURIComponent(location.origin)}` });
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' && (e.ctrlKey || e.metaKey)) || e.key === 'Escape') {
      e.preventDefault();
      finish();
    } else if (e.code === 'Space' && e.ctrlKey) {
      e.preventDefault();
      toggle();
    }
  });
  // Janela fechada pelo X: grava o que ainda estava esperando a pausa de digitação.
  addEventListener('pagehide', () => {
    if (!state.closing) persist();
  });
  // Aberta pela frase de ativação ("oi jorge, estudar Kafka amanhã"): o que veio depois da frase começa a anotação.
  const spoken = new URLSearchParams(location.hash.slice(1)).get('text');
  if (spoken) {
    addFinal(spoken);
    history.replaceState(null, '', location.pathname);
  }
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'note-append' && typeof message.text === 'string') addFinal(message.text);
  });

  await prepareEngine();
  describeEngine();
  listen();
}

init().catch((error) => setStatus(`Não deu para abrir a anotação: ${error.message}`, 'error'));
