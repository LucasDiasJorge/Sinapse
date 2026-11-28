// O reconhecimento de voz do Chrome no computador, sem internet: o mesmo para a janela de anotação (note/), a escuta da
// frase de ativação (listen/) e as configurações. O Chrome só reconhece no computador com o pacote do idioma baixado e
// depois que a própria Sinapse pede o pacote (install(), com um clique da pessoa): para cada site ou extensão, o idioma
// aparece como "baixável" até ela pedir, mesmo que outro já o tenha baixado. Cada idioma tem as suas qualidades (no
// Chrome 158, o português só tem a padrão, de comandos: pedido como ditado, ele aparece como "indisponível"), e o
// start() confere o idioma na qualidade do próprio reconhecimento. Por isso a qualidade é escolhida uma vez por idioma
// (ditado quando há, senão a padrão) e usada ao conferir, ao baixar e ao ouvir.

/** Os idiomas da voz na Sinapse: [código, nome]. */
export const VOICE_LANGS = [
  ['pt-BR', 'Português'],
  ['en-US', 'English'],
  ['es-ES', 'Español'],
];

/** O reconhecimento de voz do Chrome (null sem ele). */
export const speechRecognition = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;

// A qualidade escolhida para cada idioma ('dictation', 'command' ou null, sem a escolha no Chrome).
const qualities = new Map();

/** A qualidade do idioma: ditado (frases longas, como uma anotação) quando o Chrome tem, senão a padrão. */
async function qualityFor(lang) {
  if (qualities.has(lang)) return qualities.get(lang);
  const Recognition = speechRecognition();
  let level = null;
  if (Recognition?.available && 'quality' in Recognition.prototype) {
    level = 'command';
    try {
      if ((await Recognition.available({ langs: [lang], processLocally: true, quality: 'dictation' })) !== 'unavailable') level = 'dictation';
    } catch {
      // sem resposta: fica a padrão
    }
  }
  qualities.set(lang, level);
  return level;
}

/** As opções do idioma no computador, na qualidade escolhida para ele. */
export const localOptions = (lang, level) => ({ langs: [lang], processLocally: true, ...(level ? { quality: level } : {}) });

/** O idioma no computador: 'available' (baixado), 'downloadable', 'downloading' ou 'unavailable' (este Chrome não tem). */
export async function localStatus(lang) {
  const Recognition = speechRecognition();
  if (!Recognition?.available) return 'unavailable';
  try {
    return await Recognition.available(localOptions(lang, await qualityFor(lang)));
  } catch {
    return 'unavailable';
  }
}

/**
 * Baixa o idioma; resolve true quando ele fica pronto (e false se o Chrome não conseguiu). Chame no clique da pessoa: o
 * Chrome só começa um download com um gesto dela (sem ele, rejeita com NotAllowedError).
 */
export async function installLocal(lang) {
  const Recognition = speechRecognition();
  if (!Recognition?.install) return false;
  return Recognition.install(localOptions(lang, await qualityFor(lang)));
}

/** Liga o reconhecimento só no computador, na qualidade escolhida para o idioma dele (conferido antes, localStatus). */
export function useLocal(recognition) {
  recognition.processLocally = true;
  const level = qualities.get(recognition.lang);
  if (level && 'quality' in recognition) recognition.quality = level;
}
