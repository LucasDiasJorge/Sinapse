// Detector de fala pela energia do som (VAD), para a escuta da frase de ativação gastar quase nada em silêncio: o
// reconhecimento de voz só liga quando isto avisa que alguém está falando. Mede a energia a cada quadro de 32 ms (a
// 16 kHz) e a compara com o piso de ruído do ambiente, que ele mesmo acompanha: desce rápido, sobe devagar durante a
// fala (que oscila muito de um quadro para o outro) e rápido com som constante (ventilador, ar-condicionado, TV ao
// fundo), que assim deixa de manter o reconhecimento ligado. Roda no AudioWorklet (listen/vad-worklet.js) e nos testes.

export const VAD_DEFAULTS = Object.freeze({
  frameSize: 512, // amostras por quadro (32 ms a 16 kHz)
  marginDb: 12, // quanto acima do piso de ruído é fala
  minDb: -58, // abaixo disso, é silêncio em qualquer ambiente
  onsetFrames: 3, // quadros seguidos acima da margem para valer como fala (~100 ms)
  hangFrames: 28, // quadros abaixo dela para a fala acabar (~0,9 s)
  warmupFrames: 16, // no começo (~0,5 s), o piso acompanha o som rápido nos dois sentidos
  floorRise: 0.003, // por quadro, acima do piso, com som que oscila (fala)
  floorSteady: 0.08, // por quadro, acima do piso, com som constante
  floorFall: 0.3, // por quadro, abaixo do piso
  steadyDb: 2, // variação média entre quadros abaixo disso: som constante
  floorMinDb: -80, // o piso não desce além disso (microfone mudo manda zeros)
});

/**
 * Detector novo. onChange('speech' | 'silence', quadro) a cada mudança; push(amostras) recebe o áudio (qualquer
 * tamanho de bloco). state() → { speaking, db, floor } do último quadro.
 */
export function createVad(options = {}, onChange = () => {}) {
  const o = { ...VAD_DEFAULTS, ...options };
  let floor = o.floorMinDb;
  let sum = 0;
  let count = 0;
  let frames = 0;
  let speaking = false;
  let above = 0;
  let below = 0;
  let db = -Infinity;
  let previous = null;
  let change = 6;

  function frame() {
    db = 10 * Math.log10(sum / count + 1e-12);
    sum = 0;
    count = 0;
    if (previous !== null) change += (Math.min(Math.abs(db - previous), 20) - change) * 0.05;
    previous = db;
    const warming = frames++ < o.warmupFrames;
    const rate = warming || db < floor ? o.floorFall : change < o.steadyDb ? o.floorSteady : o.floorRise;
    floor = Math.max(o.floorMinDb, floor + (db - floor) * rate);
    const loud = !warming && db > o.minDb && db > floor + o.marginDb;
    if (loud) {
      above++;
      below = 0;
    } else {
      below++;
      above = 0;
    }
    if (!speaking && above >= o.onsetFrames) {
      speaking = true;
      onChange('speech', { db, floor });
    } else if (speaking && below >= o.hangFrames) {
      speaking = false;
      onChange('silence', { db, floor });
    }
  }

  return {
    push(samples) {
      for (let i = 0; i < samples.length; i++) {
        sum += samples[i] * samples[i];
        if (++count >= o.frameSize) frame();
      }
    },
    state: () => ({ speaking, db, floor }),
  };
}
