// AudioWorklet da escuta da frase de ativação: o detector de fala (lib/vad.js) no áudio do microfone, a 16 kHz, numa
// thread de áudio (não para com a janela em segundo plano). Avisa a escuta (listen.js) quando a fala começa e acaba e,
// durante o teste das configurações, manda o volume para o medidor.
import { createVad } from '../lib/vad.js';

const LEVEL_EVERY = 8; // blocos de 128 amostras entre um volume e outro no teste (~64 ms)

class SinapseVad extends AudioWorkletProcessor {
  constructor() {
    super();
    this.levels = false;
    this.blocks = 0;
    this.vad = createVad({}, (type, frame) => this.port.postMessage({ type, ...frame }));
    this.port.onmessage = (event) => {
      if (typeof event.data?.levels === 'boolean') this.levels = event.data.levels;
    };
  }

  process(inputs) {
    const samples = inputs[0]?.[0];
    if (samples) {
      this.vad.push(samples);
      if (this.levels && ++this.blocks % LEVEL_EVERY === 0) this.port.postMessage({ type: 'level', ...this.vad.state() });
    }
    return true;
  }
}

registerProcessor('sinapse-vad', SinapseVad);
