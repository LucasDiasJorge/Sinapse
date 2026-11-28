// A voz das respostas faladas ("fiz commit hoje?"): uma voz neural do Piper, no computador (o host local instala e
// fala, host/tts.js), ou uma voz do Windows (chrome.tts). A configuração ttsVoice guarda "piper:<voz>",
// "system:<nome da voz>" ou "" (a voz padrão do Windows).

// As vozes do Piper em português do Brasil (todas masculinas; uns 60 MB cada).
export const PIPER_VOICES = [
  { id: 'pt_BR-faber-medium', name: 'Faber' },
  { id: 'pt_BR-cadu-medium', name: 'Cadu' },
  { id: 'pt_BR-jeff-medium', name: 'Jeff' },
  { id: 'pt_BR-edresson-low', name: 'Edresson' },
];
export const DEFAULT_TTS_VOICE = `piper:${PIPER_VOICES[0].id}`;
export const TTS_SAMPLE = 'Sim! Você já fez commit hoje. A sequência continua: faltam cinco horas para a meia-noite.';

const PIPER = /^piper:(pt_(BR|PT)-[a-z]+-(x_low|low|medium|high))$/;
const SYSTEM = /^system:(.{1,120})$/;

/** A voz guardada: { engine: 'piper', id } ou { engine: 'system', name } (name vazio: a padrão do Windows). */
export function parseVoice(value) {
  const text = String(value ?? '');
  const piper = text.match(PIPER);
  if (piper) return { engine: 'piper', id: piper[1] };
  const system = text.match(SYSTEM);
  return { engine: 'system', name: system ? system[1] : '' };
}

/** Para as configurações: um valor válido fica; o resto vira a voz padrão (a neural Faber). */
export const normalizeVoice = (value) => (value === '' || PIPER.test(String(value)) || SYSTEM.test(String(value)) ? value : DEFAULT_TTS_VOICE);
