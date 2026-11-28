// 🎧 Som de fundo para estudar: fogueira, mar, natureza, chuva e lofi, gerados no próprio app pela Web Audio (sem
// arquivos de áudio nem internet; composições originais). Toca sempre ou só durante o foco (pausa junto com ele), no
// volume escolhido; a escolha fica neste computador. O menu abre pelo botão "Som de fundo" da barra lateral, pela busca
// rápida e pela barra da aba Estudar.
import { html } from '../lib/dom.js';
import { currentFocus, onFocusChange } from './focus.js';

const KEY = 'estudoteca:ambient';
const FADE = 1.2;
// O ajuste de cada som para todos saírem com o mesmo volume percebido (medido no AnalyserNode).
const TRIM = { fogueira: 1, mar: 0.55, natureza: 1.5, chuva: 1, lofi: 3.6 };
export const SOUNDS = [
  { id: 'fogueira', icon: '🔥', label: 'Fogueira' },
  { id: 'mar', icon: '🌊', label: 'Mar' },
  { id: 'natureza', icon: '🌿', label: 'Natureza' },
  { id: 'chuva', icon: '🌧', label: 'Chuva' },
  { id: 'lofi', icon: '🎧', label: 'Lofi' },
];

const prefs = { sound: '', volume: 0.5, focusOnly: false };
let ctx = null;
let master = null;
let analyser = null;
let current = null; // { id, out (GainNode), stop() }
const listeners = new Set();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    prefs.sound = SOUNDS.some((s) => s.id === saved.sound) ? saved.sound : '';
    prefs.volume = Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : 0.5;
    prefs.focusOnly = saved.focusOnly === true;
  } catch {
    // Sem preferência guardada: desligado.
  }
}
const save = () => localStorage.setItem(KEY, JSON.stringify(prefs));
const changed = () => listeners.forEach((fn) => fn(ambientState()));

/** Toca agora? (há um som escolhido e, no modo "só no foco", o foco está correndo). */
const shouldPlay = () => {
  if (!prefs.sound) return false;
  if (!prefs.focusOnly) return true;
  const session = currentFocus();
  return !!session && session.phase === 'focus' && !session.paused;
};

export const ambientState = () => ({ ...prefs, playing: !!current && ctx?.state === 'running' });
export const onAmbientChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));

// ---------- o motor ----------

function audio() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = prefs.volume ** 2;
  // Um compressor no fim: os picos (o bumbo do lofi, um estalo da fogueira) não estouram no volume máximo.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  master.connect(limiter);
  limiter.connect(analyser);
  analyser.connect(ctx.destination);
  ctx.addEventListener('statechange', changed);
  return ctx;
}

/** Ruído em buffer de 4 s, que toca em laço: branco, rosa (mais grave, como chuva) ou marrom (mais ainda, como mar). */
const noiseCache = {};
function noise(kind) {
  if (noiseCache[kind]) return noiseCache[kind];
  const length = ctx.sampleRate * 4;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === 'white') data[i] = white * 0.5;
    else if (kind === 'brown') {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  }
  return (noiseCache[kind] = buffer);
}

/** Uma fonte de ruído em laço passando pelos filtros, até out. Devolve a fonte (para parar). */
function bed(kind, out, { gain = 1, filters = [] } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise(kind);
  src.loop = true;
  src.loopStart = Math.random() * 3;
  let node = src;
  for (const [type, frequency, q = 0.7] of filters) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    node.connect(f);
    node = f;
  }
  const g = ctx.createGain();
  g.gain.value = gain;
  node.connect(g);
  g.connect(out);
  src.start(0, src.loopStart);
  return { src, gain: g, last: node };
}

/** Um oscilador lento (LFO) somado a um parâmetro: param oscila em torno do valor dele, de ±depth. */
function lfo(param, rate, depth) {
  const osc = ctx.createOscillator();
  osc.frequency.value = rate;
  const g = ctx.createGain();
  g.gain.value = depth;
  osc.connect(g);
  g.connect(param);
  osc.start();
  return osc;
}

/** Um estouro curto de ruído (gota, estalo, chimbal): when, duração, filtro passa-faixa e volume. */
function burst(out, when, { duration = 0.02, frequency = 3000, q = 1, gain = 0.3, kind = 'white' } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise(kind);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = frequency;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(when, Math.random() * 3, duration + 0.02);
}

/** Um tom com envelope (nota do piano, canto de passarinho, bumbo): frequência inicial e final, forma e volume. */
function tone(out, when, { from, to = from, duration = 0.3, type = 'sine', gain = 0.2, attack = 0.005, detune = 0 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.detune.value = detune;
  osc.frequency.setValueAtTime(from, when);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, when + duration * 0.6);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(gain, when + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(g);
  g.connect(out);
  osc.start(when);
  osc.stop(when + duration + 0.05);
}

/** Um agendador: a cada 50 ms, chama plan(desde, até) para marcar os eventos dos próximos 300 ms. */
function scheduler(plan) {
  let until = ctx.currentTime;
  const tick = () => {
    const ahead = ctx.currentTime + 0.3;
    if (until < ctx.currentTime) until = ctx.currentTime;
    if (ahead > until) {
      plan(until, ahead);
      until = ahead;
    }
  };
  tick();
  const timer = setInterval(tick, 50);
  return () => clearInterval(timer);
}

/** Eventos ao acaso, em média a cada `every` segundos (entre from e to). */
function randomEvents(from, to, every, fire, state) {
  state.next ??= from + Math.random() * every;
  while (state.next < to) {
    if (state.next >= from) fire(state.next);
    state.next += every * (0.3 + Math.random() * 1.4);
  }
}

const GENERATORS = {
  chuva(out) {
    const beds = [bed('pink', out, { gain: 0.55, filters: [['highpass', 450], ['lowpass', 7000]] }), bed('brown', out, { gain: 0.35, filters: [['lowpass', 350]] })];
    const drops = {};
    const stop = scheduler((from, to) => randomEvents(from, to, 0.045, (t) => burst(out, t, { duration: 0.01 + Math.random() * 0.02, frequency: 2500 + Math.random() * 4500, q: 2, gain: 0.04 + Math.random() * 0.08 }), drops));
    return () => (stop(), beds.forEach((b) => b.src.stop()));
  },
  mar(out) {
    const waves = bed('brown', out, { gain: 0.5, filters: [['lowpass', 600]] });
    const foam = bed('pink', out, { gain: 0.12, filters: [['highpass', 1200], ['lowpass', 5000]] });
    // As ondas: o volume e o brilho sobem e descem a cada ~11 s; a espuma vem logo depois.
    const oscs = [lfo(waves.gain.gain, 0.09, 0.42), lfo(waves.last.frequency, 0.09, 350), lfo(foam.gain.gain, 0.09, 0.1)];
    return () => (oscs.forEach((o) => o.stop()), waves.src.stop(), foam.src.stop());
  },
  fogueira(out) {
    const rumble = bed('brown', out, { gain: 0.55, filters: [['lowpass', 450]] });
    const hiss = bed('pink', out, { gain: 0.05, filters: [['bandpass', 2500, 0.5]] });
    const flicker = lfo(rumble.gain.gain, 0.3, 0.12);
    const crackles = {};
    const pops = {};
    const stop = scheduler((from, to) => {
      randomEvents(from, to, 0.09, (t) => burst(out, t, { duration: 0.004 + Math.random() * 0.012, frequency: 1500 + Math.random() * 3500, q: 1.5, gain: 0.08 + Math.random() * 0.25 }), crackles);
      randomEvents(from, to, 2.2, (t) => burst(out, t, { duration: 0.03 + Math.random() * 0.04, frequency: 700 + Math.random() * 900, q: 0.8, gain: 0.35 + Math.random() * 0.3 }), pops);
    });
    return () => (stop(), flicker.stop(), rumble.src.stop(), hiss.src.stop());
  },
  natureza(out) {
    const wind = bed('pink', out, { gain: 0.25, filters: [['lowpass', 900]] });
    const breeze = lfo(wind.gain.gain, 0.06, 0.15);
    const brook = bed('white', out, { gain: 0.03, filters: [['bandpass', 3200, 0.6]] });
    const birds = {};
    const stop = scheduler((from, to) =>
      randomEvents(from, to, 3.5, (t) => {
        // Um canto: de 2 a 5 assobios curtos, cada um subindo (ou descendo) de tom.
        const base = 2200 + Math.random() * 1800;
        const notes = 2 + Math.floor(Math.random() * 4);
        for (let n = 0; n < notes; n++) {
          const at = t + n * (0.09 + Math.random() * 0.06);
          const up = Math.random() > 0.3;
          tone(out, at, { from: base * (up ? 1 : 1.3), to: base * (up ? 1.35 : 0.95), duration: 0.07 + Math.random() * 0.05, gain: 0.025 + Math.random() * 0.03, attack: 0.01 });
        }
      }, birds),
    );
    return () => (stop(), breeze.stop(), wind.src.stop(), brook.src.stop());
  },
  lofi(out) {
    // Um bus quente: tudo passa por um passa-baixa, como fita gasta, e o tom oscila de leve (wow).
    const bus = ctx.createBiquadFilter();
    bus.type = 'lowpass';
    bus.frequency.value = 3200;
    bus.connect(out);
    const vinyl = bed('pink', out, { gain: 0.025, filters: [['highpass', 1500], ['lowpass', 6000]] });
    const crackle = {};
    const BPM = 72;
    const beat = 60 / BPM;
    const swing = beat / 2 * 0.62;
    // Acordes de sétima (Hz das notas): Fmaj7, Em7, Dm7, Cmaj7, um compasso cada.
    const CHORDS = [
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94, 293.66],
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 164.81, 196.0, 246.94],
    ];
    let bar = 0;
    let barStart = ctx.currentTime + 0.1;
    const wow = (Math.random() - 0.5) * 8;
    const playBar = (start, chord) => {
      // O piano elétrico: o acorde no tempo 1 e um arpejo suave no tempo 3; o baixo no 1 e no 3.
      chord.forEach((f, i) => {
        tone(bus, start + i * 0.012, { from: f, duration: beat * 3.6, type: 'triangle', gain: 0.045, attack: 0.03, detune: wow });
        tone(bus, start + i * 0.012, { from: f * 2, duration: beat * 2.5, type: 'sine', gain: 0.012, attack: 0.03, detune: -wow });
      });
      [3, 2, 1].forEach((i, n) => tone(bus, start + beat * 2 + n * swing, { from: chord[i] * 2, duration: beat * 1.4, type: 'sine', gain: 0.03, attack: 0.01 }));
      tone(bus, start, { from: chord[0] / 2, duration: beat * 1.8, type: 'sine', gain: 0.16, attack: 0.02 });
      tone(bus, start + beat * 2, { from: chord[0] / 2, duration: beat * 1.5, type: 'sine', gain: 0.12, attack: 0.02 });
      // A bateria: bumbo no 1 e no "e" do 3, caixa no 2 e no 4, chimbal em colcheias com swing.
      for (const at of [0, beat * 2.5]) tone(out, start + at, { from: 110, to: 42, duration: 0.35, gain: 0.5, attack: 0.002 });
      for (const at of [beat, beat * 3]) {
        burst(out, start + at, { duration: 0.16, frequency: 1800, q: 0.7, gain: 0.18 });
        tone(out, start + at, { from: 190, to: 150, duration: 0.08, type: 'triangle', gain: 0.06 });
      }
      for (let e = 0; e < 8; e++) burst(out, start + Math.floor(e / 2) * beat + (e % 2 ? swing : 0), { duration: 0.03, frequency: 8000, q: 0.8, gain: e % 2 ? 0.025 : 0.04 });
    };
    const stop = scheduler((from, to) => {
      while (barStart < to) {
        if (barStart + beat * 4 > from) playBar(barStart, CHORDS[bar % CHORDS.length]);
        bar++;
        barStart += beat * 4;
      }
      randomEvents(from, to, 0.4, (t) => burst(out, t, { duration: 0.003, frequency: 3000 + Math.random() * 3000, q: 1, gain: 0.05 + Math.random() * 0.08 }), crackle);
    });
    return () => (stop(), vinyl.src.stop(), bus.disconnect());
  },
};

function stopCurrent() {
  if (!current) return;
  const { out, stop } = current;
  current = null;
  const now = ctx.currentTime;
  out.gain.cancelScheduledValues(now);
  out.gain.setValueAtTime(out.gain.value, now);
  out.gain.linearRampToValueAtTime(0, now + FADE);
  setTimeout(() => {
    stop();
    out.disconnect();
  }, FADE * 1000 + 100);
}

/** Liga, troca ou desliga o som conforme a escolha e o foco. */
function sync() {
  const wanted = shouldPlay() ? prefs.sound : '';
  if ((current?.id || '') === wanted) return changed();
  if (current) stopCurrent();
  if (wanted) {
    audio();
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(master);
    const stop = GENERATORS[wanted](out);
    out.gain.linearRampToValueAtTime(TRIM[wanted], ctx.currentTime + FADE);
    current = { id: wanted, out, stop };
    ctx.resume().catch(() => {});
  }
  changed();
}

// ---------- escolhas ----------

export function setAmbientSound(id) {
  prefs.sound = SOUNDS.some((s) => s.id === id) ? id : '';
  save();
  sync();
}
export function setAmbientVolume(value) {
  prefs.volume = Math.min(1, Math.max(0, Number(value) || 0));
  save();
  if (master) master.gain.setTargetAtTime(prefs.volume ** 2, ctx.currentTime, 0.05);
  changed();
}
export function setAmbientFocusOnly(on) {
  prefs.focusOnly = !!on;
  save();
  sync();
}

/** Para os testes: o volume médio do que está saindo agora (0 em silêncio). */
export function ambientLevel() {
  if (!analyser) return 0;
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
}

// ---------- o menu ----------

let pop = null;

/** Monta o menu uma vez; depois só atualiza as marcas (redesenhar no meio de um clique perderia o clique). */
function drawPop() {
  if (!pop) return;
  const state = ambientState();
  if (pop.firstChild) {
    for (const button of pop.querySelectorAll('[data-ambient]')) {
      const on = button.dataset.ambient === state.sound;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-checked', String(on));
    }
    pop.querySelector('.ambient-hint').textContent = hint(state);
    const volume = pop.querySelector('[data-ambient-volume]');
    if (document.activeElement !== volume) volume.value = String(state.volume);
    pop.querySelector('[data-ambient-focus]').checked = state.focusOnly;
    return;
  }
  pop.innerHTML = String(html`
    <div class="ambient-head"><b>🎧 Som de fundo</b><span class="small faint ambient-hint">${hint(state)}</span></div>
    <div class="ambient-sounds" role="radiogroup" aria-label="Som de fundo">
      <button type="button" class="ambient-sound${state.sound ? '' : ' is-on'}" data-ambient="" role="radio" aria-checked="${String(!state.sound)}">🔇<span>Desligado</span></button>
      ${SOUNDS.map((s) => html`<button type="button" class="ambient-sound${state.sound === s.id ? ' is-on' : ''}" data-ambient="${s.id}" role="radio" aria-checked="${String(state.sound === s.id)}">${s.icon}<span>${s.label}</span></button>`)}
    </div>
    <label class="ambient-volume"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${String(state.volume)}" data-ambient-volume aria-label="Volume do som de fundo" /></label>
    <label class="check"><input type="checkbox" data-ambient-focus ${state.focusOnly ? 'checked' : ''} /> Só durante o foco (pausa junto com ele)</label>`);
}

const hint = (state) => (state.sound && !state.playing ? (state.focusOnly ? 'toca quando o foco começar' : 'clique para tocar') : '');

function closePop() {
  pop?.remove();
  pop = null;
  document.removeEventListener('pointerdown', outside, true);
  document.removeEventListener('keydown', onEsc, true);
}
// Pelo caminho do evento (guardado no começo dele): o menu pode ter sido redesenhado no meio do clique.
const outside = (e) => {
  const path = e.composedPath();
  if (pop && !path.includes(pop) && !path.some((el) => el.dataset?.ambientOpen !== undefined)) closePop();
};
const onEsc = (e) => {
  if (e.key === 'Escape' && pop) {
    e.stopPropagation();
    closePop();
  }
};

/** Abre (ou fecha) o menu do som, perto de anchor. */
export function toggleAmbientMenu(anchor) {
  if (pop) return closePop();
  pop = document.createElement('div');
  pop.className = 'ambient-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Som de fundo');
  document.body.append(pop);
  drawPop();
  const box = anchor?.getBoundingClientRect();
  if (box) {
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.right + 8 > innerWidth - width ? box.left - width - 8 : box.right + 8))}px`;
    pop.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, box.top - height + box.height))}px`;
  }
  pop.addEventListener('click', (e) => {
    const sound = e.target.closest('[data-ambient]');
    if (sound) setAmbientSound(sound.dataset.ambient);
  });
  pop.addEventListener('input', (e) => {
    if (e.target.matches('[data-ambient-volume]')) setAmbientVolume(e.target.value);
  });
  pop.addEventListener('change', (e) => {
    if (e.target.matches('[data-ambient-focus]')) setAmbientFocusOnly(e.target.checked);
  });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onEsc, true);
}

/** O botão da barra lateral, o foco ligando e desligando o som e a retomada depois de recarregar a janela. */
export function initAmbient() {
  load();
  const button = document.getElementById('ambient-button');
  const label = document.getElementById('ambient-label');
  const draw = (state) => {
    const sound = SOUNDS.find((s) => s.id === state.sound);
    label.textContent = sound && state.playing ? sound.label : 'Som de fundo';
    button.classList.toggle('is-on', !!state.playing);
    button.title = sound ? `Som de fundo: ${sound.label}${state.playing ? '' : state.focusOnly ? ' (toca durante o foco)' : ' (parado)'}` : 'Som de fundo para estudar: fogueira, mar, natureza, chuva ou lofi';
    drawPop();
  };
  onAmbientChange(draw);
  button.addEventListener('click', () => toggleAmbientMenu(button));
  onFocusChange(() => sync());
  // O navegador só deixa o áudio começar depois de um clique: retoma no primeiro clique na janela (só se estiver parado).
  const resume = () => {
    if (!shouldPlay() || (current && ctx?.state === 'running')) return;
    sync();
    ctx?.resume().catch(() => {});
  };
  document.addEventListener('pointerdown', resume, { capture: true });
  addEventListener('beforeunload', () => ctx?.close());
  draw(ambientState());
}
