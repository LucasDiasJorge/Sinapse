import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

/**
 * Um SpeechRecognition falso como o do Chrome: com a escolha de qualidade (quality) ou sem ela. dictation: os idiomas
 * que têm a qualidade de ditado (no Chrome 158, o português não tem: pedido assim, ele aparece como "unavailable").
 */
function fakeRecognition({ quality = true, dictation = [] } = {}) {
  const calls = [];
  class Recognition {
    static available(options) {
      calls.push(['available', options]);
      return Promise.resolve(options.quality === 'dictation' && !dictation.includes(options.langs[0]) ? 'unavailable' : 'downloadable');
    }
    static install(options) {
      calls.push(['install', options]);
      return Promise.resolve(true);
    }
  }
  if (quality) Recognition.prototype.quality = 'command';
  return { Recognition, calls };
}

// Cada teste carrega o módulo de novo (a escolha de qualidade fica guardada por idioma dentro dele).
const load = (name) => import(`../extension/lib/speech.js?${name}`);
const lastCall = (calls, name, lang) => calls.filter(([call, options]) => call === name && options.langs[0] === lang).at(-1)?.[1];

afterEach(() => {
  delete globalThis.SpeechRecognition;
});

test('voz no computador: a mesma qualidade ao conferir, baixar e ouvir (a padrão quando o idioma não tem ditado)', async () => {
  const { Recognition, calls } = fakeRecognition({ dictation: ['en-US'] });
  globalThis.SpeechRecognition = Recognition;
  const speech = await load('com-qualidade');

  assert.equal(await speech.localStatus('pt-BR'), 'downloadable');
  assert.equal(await speech.installLocal('pt-BR'), true);
  assert.equal(lastCall(calls, 'available', 'pt-BR').quality, 'command');
  assert.equal(lastCall(calls, 'install', 'pt-BR').quality, 'command');
  const portuguese = Object.assign(new Recognition(), { lang: 'pt-BR' });
  speech.useLocal(portuguese);
  assert.deepEqual([portuguese.processLocally, portuguese.quality], [true, 'command']);

  assert.equal(await speech.localStatus('en-US'), 'downloadable');
  await speech.installLocal('en-US');
  assert.equal(lastCall(calls, 'install', 'en-US').quality, 'dictation');
  const english = Object.assign(new Recognition(), { lang: 'en-US' });
  speech.useLocal(english);
  assert.equal(english.quality, 'dictation');
});

test('voz no computador: sem a escolha de qualidade no Chrome, nenhuma é pedida', async () => {
  const { Recognition, calls } = fakeRecognition({ quality: false });
  globalThis.SpeechRecognition = Recognition;
  const speech = await load('sem-qualidade');

  assert.equal(await speech.localStatus('pt-BR'), 'downloadable');
  await speech.installLocal('pt-BR');
  assert.ok(calls.every(([, options]) => !('quality' in options)), JSON.stringify(calls));
  const recognition = Object.assign(new Recognition(), { lang: 'pt-BR' });
  speech.useLocal(recognition);
  assert.equal(recognition.processLocally, true);
  assert.ok(!('quality' in recognition));
});

test('voz no computador: sem o reconhecimento de voz, o idioma é indisponível e nada é baixado', async () => {
  const speech = await load('sem-reconhecimento');
  assert.equal(await speech.localStatus('pt-BR'), 'unavailable');
  assert.equal(await speech.installLocal('pt-BR'), false);
});
