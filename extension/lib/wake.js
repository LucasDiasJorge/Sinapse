// A frase de ativação da anotação por voz ("oi jorge"): as frases configuradas e a busca delas no que o reconhecimento
// de voz transcreveu, com a tolerância escolhida. A comparação é pelo som das palavras (sem acentos, maiúsculas nem
// pontuação, e com as trocas comuns da transcrição: "jorge"/"jorgi", "oi"/"oie"/"hoi"), para o nome não depender da
// grafia que o reconhecimento escolheu. Sem DOM nem APIs do Chrome: serve à escuta (listen/) e aos testes.

export const DEFAULT_WAKE_PHRASE = 'oi jorge';
// O comando de voz "fiz commit hoje?": as frases padrão (o reconhecimento escreve "commit" de jeitos diferentes, e
// "commitei" vale por "fiz commit").
export const DEFAULT_COMMIT_PHRASE = 'jorge, fiz commit hoje; jorge, commitei hoje; jorge, já commitei';
export const WAKE_SENSITIVITIES = Object.freeze(['exact', 'normal', 'loose']);
const MAX_PHRASES = 5;
// Na tolerante, a frase precisa estar no começo da fala (nas primeiras palavras): um "o jorge" no meio da conversa não
// abre anotação.
const LOOSE_START_WORDS = 3;
// Cumprimentos que valem um pelo outro na tolerante ("ei jorge" no lugar de "oi jorge").
const GREETINGS = new Set(['oi', 'ola', 'ei', 'hei', 'ey', 'hi', 'alo', 'fala']);

const stripMarks = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** As palavras do texto, em minúsculas e sem acentos, com o ponto em que cada uma termina no texto original. */
export function tokens(text) {
  const source = String(text || '');
  return [...source.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ word: stripMarks(m[0]), end: m.index + m[0].length }));
}

export const words = (text) => tokens(text).map((t) => t.word);

/**
 * As frases configuradas, no texto original: separadas por ";", "|" ou linha; a vírgula separa só quando cada pedaço tem
 * duas palavras ou mais ("oi jorge, ei jorge"), para "Oi, Jorge" continuar sendo uma frase só.
 */
function segments(value) {
  return String(value || '')
    .split(/[;|\n]+/)
    .flatMap((part) => {
      const pieces = part.split(',');
      return pieces.length > 1 && pieces.every((piece) => words(piece).length >= 2) ? pieces : [part];
    })
    .map((part) => part.trim().replace(/[\s,.;:!?…]+$/, ''))
    .filter(Boolean);
}

/** O que foi configurado ("oi jorge; ei jorge") → frases, cada uma uma lista de palavras (até 5). */
export function parsePhrases(value) {
  const seen = new Set();
  const phrases = [];
  for (const part of segments(value)) {
    const list = words(part);
    const key = list.join(' ');
    if (!list.length || key.replace(/ /g, '').length < 3 || seen.has(key)) continue;
    seen.add(key);
    phrases.push(list);
  }
  return phrases.slice(0, MAX_PHRASES);
}

/** As frases, ou a padrão ("oi jorge") quando nenhuma configurada vale. */
export const phrasesOrDefault = (value) => {
  const phrases = parsePhrases(value);
  return phrases.length ? phrases : parsePhrases(DEFAULT_WAKE_PHRASE);
};

/**
 * Como a palavra soa (aproximado, para o português e nomes comuns): sem h inicial, ge/gi como je/ji, qu/c duros como k,
 * ch/sh como x, letras dobradas uma vez só e o e/o finais átonos como i/u ("jorge" e "jorgi" dão o mesmo).
 */
export function soundOf(word) {
  let w = stripMarks(word);
  w = w.replace(/^h/, '');
  w = w.replace(/ph/g, 'f').replace(/th/g, 't').replace(/ch|sh/g, 'x');
  w = w.replace(/lh/g, 'li').replace(/nh/g, 'ni');
  w = w.replace(/g(?=[eiy])/g, 'j');
  w = w.replace(/c(?=[eiy])/g, 's');
  w = w.replace(/qu(?=[eiy])/g, 'k').replace(/q/g, 'k').replace(/c/g, 'k');
  w = w.replace(/y/g, 'i').replace(/w/g, 'u').replace(/z/g, 's');
  if (w.length > 1) w = w.replace(/e$/, 'i').replace(/o$/, 'u');
  return w.replace(/(.)\1+/g, '$1');
}

function distance(a, b) {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

/** Semelhança do som de duas palavras, de 0 a 1. */
export function similarity(a, b) {
  const x = soundOf(a);
  const y = soundOf(b);
  if (x === y) return 1;
  return 1 - distance(x, y) / Math.max(x.length, y.length, 1);
}

/**
 * A palavra dita vale pela da frase? exact: o mesmo som. normal: palavras curtas (até 3 letras de som, como "oi") com o
 * mesmo som; as outras, parecidas (75%). loose: 60% nas longas, metade nas curtas, e qualquer cumprimento no lugar de
 * outro.
 */
function wordMatches(spoken, expected, sensitivity) {
  const sound = soundOf(expected);
  const score = similarity(spoken, expected);
  if (sensitivity === 'exact') return score === 1;
  if (sensitivity === 'loose') {
    if (GREETINGS.has(stripMarks(expected)) && GREETINGS.has(soundOf(spoken))) return true;
    return score >= (sound.length <= 3 ? 0.5 : 0.6);
  }
  return sound.length <= 3 ? score === 1 : score >= 0.75;
}

/**
 * Procura uma das frases no que foi transcrito. Devolve { phrase, rest } (rest: o que veio depois da frase, no texto
 * original, para começar a anotação) ou null. sensitivity: 'exact', 'normal' (padrão) ou 'loose'.
 */
export function matchWake(transcript, phrases, sensitivity = 'normal') {
  const list = tokens(transcript);
  const mode = WAKE_SENSITIVITIES.includes(sensitivity) ? sensitivity : 'normal';
  for (const phrase of phrases) {
    const last = mode === 'loose' ? Math.min(list.length - phrase.length, LOOSE_START_WORDS - 1) : list.length - phrase.length;
    for (let start = 0; start <= last; start++) {
      if (!phrase.every((word, offset) => wordMatches(list[start + offset].word, word, mode))) continue;
      const end = list[start + phrase.length - 1].end;
      const rest = String(transcript).slice(end).replace(/^[\s,.;:!?…\-–—]+/, '').trim();
      return { phrase: phrase.join(' '), rest };
    }
  }
  return null;
}

/** A frase para mostrar: a primeira configurada, como foi escrita (sem nenhuma válida, "oi jorge"). */
export function displayPhrase(value) {
  return segments(value).find((part) => parsePhrases(part).length) || DEFAULT_WAKE_PHRASE;
}
