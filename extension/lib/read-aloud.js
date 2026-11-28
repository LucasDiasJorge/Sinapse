// 🔊 Leitura em voz alta: o texto do estudo dividido em trechos curtos (frases, ou pedaços de uma frase longa), que o
// player (app/read-aloud.js) pede ao Piper um por um, à frente do que está tocando. Funções puras.

// Uns 12 s de fala: o áudio de um trecho volta do host numa mensagem só (limite de 1 MB do Chrome).
export const MAX_CHUNK = 180;
// Os dois primeiros trechos são curtos, para a leitura começar logo e o segundo ficar pronto antes de o primeiro acabar.
export const FIRST_CHUNK = 90;

/** O texto como se lê em voz alta: sem links, sem marcações de Markdown e com os espaços arrumados. */
export function speakable(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    .replace(/[*_#>|~]+/g, ' ')
    .replace(/\[(\d+)\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Uma frase longa em pedaços de até max letras: nas vírgulas, pontos e vírgulas ou dois-pontos; senão, nos espaços. */
function split(sentence, max) {
  if (sentence.length <= max) return [sentence];
  const out = [];
  let rest = sentence;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
    cut = cut > max * 0.4 ? cut + 1 : window.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Os trechos da leitura, na ordem, a partir dos parágrafos: { text, para } (para: o índice do parágrafo). Frases
 * curtas do mesmo parágrafo vão juntas até max letras; os dois primeiros trechos têm até first.
 */
export function speechChunks(paragraphs, { max = MAX_CHUNK, first = FIRST_CHUNK } = {}) {
  const chunks = [];
  paragraphs.forEach((paragraph, para) => {
    const text = speakable(paragraph);
    if (!text) return;
    const sentences = text.split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ý0-9"“(¿¡-])/u).flatMap((s) => split(s, max));
    let current = '';
    for (const sentence of sentences) {
      const limit = chunks.length >= 2 ? max : first;
      if (current && current.length + 1 + sentence.length > limit) {
        chunks.push({ text: current, para });
        current = sentence;
      } else current = current ? `${current} ${sentence}` : sentence;
      // Uma frase longa no começo já sai sozinha, cortada no limite dos primeiros trechos.
      while (chunks.length < 2 && current.length > first) {
        const [head, ...tail] = split(current, first);
        chunks.push({ text: head, para });
        current = tail.join(' ');
      }
    }
    if (current) chunks.push({ text: current, para });
  });
  return chunks;
}

/** Um trecho grande demais para uma resposta do host, em dois (no espaço mais perto do meio). */
export function halve(text) {
  const middle = Math.floor(text.length / 2);
  const right = text.indexOf(' ', middle);
  const left = text.lastIndexOf(' ', middle);
  const cut = right < 0 ? left : left < 0 ? right : middle - left <= right - middle ? left : right;
  return cut > 0 ? [text.slice(0, cut).trim(), text.slice(cut).trim()] : [text.slice(0, middle), text.slice(middle)];
}

/** Os segundos como "m:ss" (ou "h:mm:ss"). */
export function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * Onde cai o instante target (em segundos desde o começo), sabendo a duração dos trechos já gerados: { index, offset }.
 * null se ele passa dos trechos já gerados (o player espera o próximo); { end: true } depois do último trecho.
 */
export function locate(durations, target, total) {
  let start = 0;
  for (let index = 0; index < total; index++) {
    const duration = durations[index];
    if (duration == null) return null;
    if (target < start + duration) return { index, offset: Math.max(0, target - start) };
    start += duration;
  }
  return { end: true };
}
