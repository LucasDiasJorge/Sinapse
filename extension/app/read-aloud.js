// 🔊 O player da leitura em voz alta: lê o estudo com a voz neural do Piper (pelo host local) num player simples, no pé
// da tela, com pausar, continuar, voltar 10 s e avançar 10 s. O texto vira trechos curtos (lib/read-aloud.js); o host
// gera o áudio de cada um (ttsSynth), à frente do que está tocando (45 s no "PC forte", menos nos outros perfis), e o player toca pela Web Audio.
// Pausar congela o relógio do áudio; os saltos de 10 s atravessam os trechos. O player fica aberto ao trocar de tela.
import { html, raw } from '../lib/dom.js';
import { parseVoice } from '../lib/tts.js';
import { FIRST_CHUNK, clock, halve, locate, speechChunks } from '../lib/read-aloud.js';
import * as store from './store.js';
import { call } from './sync.js';
import { toast } from './ui.js';
import { perfProfile } from '../lib/performance.js';

const STEP = 10;
const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,figcaption';
const svg = (body) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  back: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" /><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none">10</text>'),
  forward: svg('<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5" /><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none">10</text>'),
  pause: svg('<path d="M9 6v12M15 6v12" stroke-width="2.6" />'),
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />'),
  close: svg('<path d="M6 6l12 12M18 6 6 18" />'),
};

let session = null;

/** Tem texto salvo para ler em voz alta (artigo, .md, texto do PDF ou transcrição). */
export const isListenable = (item) => !!(item && (item.hasArticle || item.hasPdfText || item.hasTranscript));

/** O texto do estudo em parágrafos, na ordem da leitura: o título, depois o artigo, o PDF ou a transcrição. */
async function paragraphsOf(item) {
  const content = (await store.getContent(item.id)) || {};
  const out = [item.title];
  const article = content.article;
  if (article?.html) {
    const doc = new DOMParser().parseFromString(article.html, 'text/html');
    doc.querySelectorAll('script,style,img,svg,video,audio,iframe,figure > :not(figcaption)').forEach((el) => el.remove());
    // Código e tabelas não se leem em voz alta: ficam avisados.
    for (const [selector, label] of [['pre', 'Bloco de código.'], ['table', 'Tabela.']]) {
      doc.querySelectorAll(selector).forEach((el) => {
        const note = doc.createElement('p');
        note.textContent = label;
        el.replaceWith(note);
      });
    }
    const leaves = [...doc.body.querySelectorAll(BLOCKS)].filter((el) => !el.querySelector(BLOCKS));
    const texts = leaves.map((el) => el.textContent.trim()).filter(Boolean);
    if (texts.length) return [...out, ...texts];
    if (doc.body.textContent.trim()) return [...out, doc.body.textContent];
  }
  if (article?.text) return [...out, ...article.text.split(/\n{2,}/)];
  const pages = content.pdfText?.pages;
  if (pages?.length) return [...out, ...pages.flatMap((page) => String(page).split(/\n{2,}/))];
  const segments = content.transcript?.segments;
  if (segments?.length) {
    const blocks = [''];
    for (const segment of segments) {
      if (blocks.at(-1).length > 600) blocks.push('');
      blocks[blocks.length - 1] += ` ${segment.t}`;
    }
    return [...out, ...blocks];
  }
  return [];
}

/** A voz do Piper: a escolhida nas Configurações ou, se lá está uma do Windows, a primeira baixada. */
async function piperVoice() {
  const choice = parseVoice(store.settings().ttsVoice);
  const status = await call('ttsStatus');
  if (choice.engine === 'piper' && status.voices.includes(choice.id)) return choice.id;
  if (status.voices.length) return status.voices[0];
  throw Object.assign(new Error('Baixe uma voz neural em Configurações → Voz da resposta para ouvir os estudos.'), { code: 'NO_VOICE' });
}

const decode = (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer;
const sum = (list, from = 0, to = list.length) => list.slice(from, to).reduce((total, value) => total + (value || 0), 0);

// ---------- o áudio ----------

/** Onde a leitura está, em segundos desde o começo. */
function position(s) {
  const inChunk = s.source ? s.ctx.currentTime - s.startedAt : s.offset;
  return sum(s.durations, 0, s.index) + Math.max(0, Math.min(inChunk, s.durations[s.index] ?? inChunk));
}

/** Espera o áudio do trecho index (pedindo ao host os que faltam, na ordem). */
function ensure(s, index) {
  if (s.buffers[index]) return Promise.resolve();
  if (s.error) return Promise.reject(s.error);
  return new Promise((resolve, reject) => {
    const list = s.waiters.get(index) || [];
    list.push({ resolve, reject });
    s.waiters.set(index, list);
    synthesize(s);
  });
}

/** Gera os trechos seguintes enquanto há pouco áudio pronto à frente (o tanto do perfil) ou alguém esperando um trecho. */
async function synthesize(s) {
  if (s.busy) return;
  s.busy = true;
  try {
    while (!s.closed && s.ready < s.chunks.length && (s.waiters.size || sum(s.durations, s.index, s.ready) - (position(s) - sum(s.durations, 0, s.index)) < perfProfile().readAheadSeconds)) {
      const index = s.ready;
      try {
        const { wav } = await call('ttsSynth', { voice: s.voice, text: s.chunks[index].text });
        if (s.closed) return;
        const buffer = await s.ctx.decodeAudioData(decode(wav));
        s.buffers[index] = buffer;
        s.durations[index] = buffer.duration;
        s.ready++;
        s.chars += s.chunks[index].text.length;
        for (const [at, list] of s.waiters) {
          if (at > index) continue;
          s.waiters.delete(at);
          list.forEach((w) => w.resolve());
        }
      } catch (error) {
        // Um trecho que não coube numa resposta do host vira dois.
        if (error.code === 'TOO_BIG' && s.chunks[index].text.length > 20) {
          const [a, b] = halve(s.chunks[index].text);
          s.chunks.splice(index, 1, { ...s.chunks[index], text: a }, { ...s.chunks[index], text: b });
          continue;
        }
        s.error = error;
        for (const list of s.waiters.values()) list.forEach((w) => w.reject(error));
        s.waiters.clear();
        if (!s.closed) toast(`A leitura parou: ${error.message}`, { type: 'error', timeout: 9000 });
        return;
      }
      draw(s);
    }
  } finally {
    s.busy = false;
  }
}

function stopSource(s) {
  const source = s.source;
  s.source = null;
  if (source) {
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Já tinha parado.
    }
  }
}

/** Toca a partir do trecho index, offset segundos dentro dele. */
async function playAt(s, index, offset = 0) {
  stopSource(s);
  const token = ++s.token;
  Object.assign(s, { index, offset, ended: false, loading: !s.buffers[index] });
  draw(s);
  try {
    await ensure(s, index);
  } catch {
    if (token === s.token) Object.assign(s, { loading: false, paused: true });
    draw(s);
    return;
  }
  if (token !== s.token || s.closed) return;
  const source = s.ctx.createBufferSource();
  source.buffer = s.buffers[index];
  source.connect(s.ctx.destination);
  source.onended = () => {
    if (s.source !== source) return;
    s.source = null;
    if (index + 1 < s.chunks.length) playAt(s, index + 1, 0);
    else finish(s);
  };
  s.source = source;
  s.loading = false;
  s.startedAt = s.ctx.currentTime - offset;
  source.start(0, Math.min(offset, source.buffer.duration));
  synthesize(s);
  draw(s);
}

function finish(s) {
  stopSource(s);
  Object.assign(s, { ended: true, paused: true, index: s.chunks.length - 1, offset: s.durations.at(-1) || 0 });
  draw(s);
}

async function togglePause(s) {
  if (s.ended) {
    s.paused = false;
    await s.ctx.resume();
    playAt(s, 0, 0);
    return;
  }
  s.paused = !s.paused;
  if (s.paused) await s.ctx.suspend();
  else await s.ctx.resume();
  draw(s);
}

/** Volta ou avança delta segundos, atravessando os trechos (espera gerar os que ainda não vieram). */
async function seek(s, delta) {
  const target = Math.max(0, position(s) + delta);
  let place = locate(s.durations, target, s.chunks.length);
  while (!place) {
    s.loading = true;
    draw(s);
    try {
      await ensure(s, s.ready);
    } catch {
      return;
    }
    if (s.closed) return;
    place = locate(s.durations, target, s.chunks.length);
  }
  if (place.end) finish(s);
  else playAt(s, place.index, place.offset);
}

// ---------- a tela ----------

function total(s) {
  const known = sum(s.durations);
  if (s.ready >= s.chunks.length) return { seconds: known, estimate: false };
  const chars = s.chunks.reduce((count, chunk) => count + chunk.text.length, 0);
  // Sem nenhum trecho ainda: uns 14 letras por segundo.
  const perChar = s.chars ? known / s.chars : 1 / 14;
  return { seconds: known + (chars - s.chars) * perChar, estimate: true };
}

function draw(s) {
  if (!s.el || s.closed) return;
  const now = position(s);
  const end = total(s);
  const toggle = s.el.querySelector('[data-ra="toggle"]');
  const playing = !s.paused && !s.ended;
  toggle.innerHTML = playing ? ICONS.pause : ICONS.play;
  toggle.title = s.ended ? 'Ouvir de novo' : playing ? 'Pausar' : 'Continuar';
  toggle.setAttribute('aria-label', toggle.title);
  s.el.classList.toggle('is-loading', !!s.loading && !s.paused);
  s.el.querySelector('.ra-line').textContent = s.ended ? 'Fim da leitura.' : s.loading ? 'Gerando a voz…' : s.chunks[s.index]?.text || '';
  s.el.querySelector('.ra-time').textContent = `${clock(now)} / ${end.estimate ? '~' : ''}${clock(end.seconds)}`;
  s.el.querySelector('.ra-progress i').style.width = `${Math.min(100, (now / Math.max(1, end.seconds)) * 100).toFixed(2)}%`;
  s.el.querySelector('[data-ra="back"]').disabled = now < 0.5;
}

function mount(s, title) {
  const el = document.createElement('section');
  el.className = 'ra';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Leitura em voz alta');
  el.innerHTML = String(html`
    <div class="ra-progress" aria-hidden="true"><i></i></div>
    <div class="ra-info"><b class="ra-title" title="${title}">${title}</b><span class="ra-line" aria-live="off"></span></div>
    <div class="ra-controls">
      <button class="icon-btn" type="button" data-ra="back" title="Voltar 10 s" aria-label="Voltar 10 segundos">${raw(ICONS.back)}</button>
      <button class="ra-main" type="button" data-ra="toggle"></button>
      <button class="icon-btn" type="button" data-ra="forward" title="Avançar 10 s" aria-label="Avançar 10 segundos">${raw(ICONS.forward)}</button>
    </div>
    <span class="ra-time"></span>
    <button class="icon-btn ra-close" type="button" data-ra="close" title="Fechar a leitura" aria-label="Fechar a leitura">${raw(ICONS.close)}</button>`);
  el.addEventListener('click', (event) => {
    const action = event.target.closest('[data-ra]')?.dataset.ra;
    if (action === 'toggle') togglePause(s);
    else if (action === 'back') seek(s, -STEP);
    else if (action === 'forward') seek(s, STEP);
    else if (action === 'close') closeReadAloud();
  });
  document.body.append(el);
  s.el = el;
  s.timer = setInterval(() => draw(s), 250);
}


/** Fecha o player e para a leitura. */
export function closeReadAloud() {
  const s = session;
  if (!s) return;
  session = null;
  s.closed = true;
  s.token++;
  stopSource(s);
  clearInterval(s.timer);
  s.el?.remove();
  s.ctx.close().catch(() => {});
}

/** Abre o player e lê o estudo do começo (chamado num clique: o áudio do Chrome só começa com um gesto). */
export async function readAloud(itemId) {
  const item = store.getItem(itemId);
  if (!item) return;
  closeReadAloud();
  const s = {
    id: item.id,
    ctx: new AudioContext(),
    chunks: [],
    buffers: [],
    durations: [],
    waiters: new Map(),
    ready: 0,
    chars: 0,
    index: 0,
    offset: 0,
    startedAt: 0,
    token: 0,
    paused: false,
    loading: true,
    ended: false,
    closed: false,
    busy: false,
    error: null,
    source: null,
    el: null,
    timer: 0,
    voice: '',
  };
  session = s;
  mount(s, item.title);
  draw(s);
  try {
    const [voice, paragraphs] = await Promise.all([piperVoice(), paragraphsOf(item)]);
    if (s.closed) return;
    s.voice = voice;
    s.chunks = speechChunks(paragraphs, { first: FIRST_CHUNK });
    if (s.chunks.length <= 1) throw new Error('este estudo ainda não tem texto salvo para ler.');
  } catch (error) {
    if (session !== s) return;
    closeReadAloud();
    toast(`Não deu para ler em voz alta: ${error.message}`, {
      type: 'error',
      timeout: 10000,
      action: error.code === 'NO_VOICE' ? { label: 'Abrir as Configurações', onClick: () => (location.hash = '#/config?secao=voz') } : null,
    });
    return;
  }
  playAt(s, 0, 0);
}

/** Para os testes: o estado do player aberto. */
export const readAloudState = () => (session ? { id: session.id, chunks: session.chunks.length, ready: session.ready, index: session.index, position: position(session), paused: session.paused, ended: session.ended, loading: session.loading, texts: session.chunks.map((c) => c.text) } : null);
