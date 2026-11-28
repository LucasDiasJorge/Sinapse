import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_COMMIT_PHRASE, displayPhrase, matchWake, parsePhrases, phrasesOrDefault } from '../extension/lib/wake.js';
import { createVad } from '../extension/lib/vad.js';

const JORGE = parsePhrases('oi jorge');

test('frase de ativação: acha "oi jorge" do jeito que o reconhecimento escreve, e o que veio depois começa a anotação', () => {
  assert.deepEqual(matchWake('Oi, Jorge.', JORGE), { phrase: 'oi jorge', rest: '' });
  assert.deepEqual(matchWake('oi jorge anota que eu preciso estudar Kafka', JORGE), { phrase: 'oi jorge', rest: 'anota que eu preciso estudar Kafka' });
  assert.equal(matchWake('Oi Jorgi, lembrar de revisar o PR', JORGE)?.rest, 'lembrar de revisar o PR');
  for (const heard of ['Oie Jorge', 'hoi jorge', 'Ói, Jorge!', 'oi George']) assert.ok(matchWake(heard, JORGE), heard);
});

test('frase de ativação: conversa comum não abre anotação na sensibilidade normal', () => {
  for (const heard of ['conversei com o jorge hoje', 'hoje Jorge foi ao mercado', 'o Jorge pediu o relatório', 'oi tudo bem', 'Jorge', 'oi jorginho do pneu']) {
    assert.equal(matchWake(heard, JORGE), null, heard);
  }
});

test('frase de ativação: exata só com o mesmo som; tolerante aceita outro cumprimento e palavra comida, só no começo da fala', () => {
  assert.ok(matchWake('Oi, Jorge', JORGE, 'exact'));
  assert.ok(matchWake('oi jorgi', JORGE, 'exact'));
  assert.equal(matchWake('oi george', JORGE, 'exact'), null);
  assert.ok(matchWake('Ei, Jorge, anota isso', JORGE, 'loose'));
  assert.equal(matchWake('Ei, Jorge, anota isso', JORGE), null);
  assert.ok(matchWake('o jorge, anota isso', JORGE, 'loose'));
  assert.equal(matchWake('eu falei com o jorge ontem', JORGE, 'loose'), null);
});

test('frases configuradas: vírgula dentro da frase, alternativas, as curtas demais e a padrão', () => {
  assert.deepEqual(parsePhrases('Oi, Jorge!'), [['oi', 'jorge']]);
  assert.deepEqual(parsePhrases('oi jorge, ei jorge'), [['oi', 'jorge'], ['ei', 'jorge']]);
  assert.deepEqual(parsePhrases('oi jorge; Olá Sinapse | ok'), [['oi', 'jorge'], ['ola', 'sinapse']]);
  assert.deepEqual(parsePhrases('oi jorge; OI JORGE'), [['oi', 'jorge']]);
  assert.deepEqual(parsePhrases('  '), []);
  assert.deepEqual(phrasesOrDefault(''), [['oi', 'jorge']]);
  assert.ok(matchWake('olá sinapse, nova ideia', parsePhrases('oi jorge; Olá Sinapse')));
  assert.equal(displayPhrase('Oi, Jorge!; ei jorge'), 'Oi, Jorge');
  assert.equal(displayPhrase(''), 'oi jorge');
});

// Áudio sintético a 16 kHz, em blocos de 128 amostras como no AudioWorklet. A "fala" é um tom com a intensidade
// subindo e descendo 4 vezes por segundo (as sílabas); o ruído, aleatório e constante.
const RATE = 16000;
const amplitude = (db) => Math.sqrt(2) * 10 ** (db / 20);
function audio(vad, log, clock) {
  let phase = 0;
  let t = 0;
  return (seconds, db, kind = 'noise') => {
    for (let done = 0; done < seconds * RATE; done += 128) {
      const block = new Float32Array(128);
      for (let i = 0; i < 128; i++, t += 1 / RATE) {
        if (!Number.isFinite(db)) continue;
        const syllables = kind === 'speech' ? 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t) : 1;
        block[i] = kind === 'speech' ? amplitude(db) * syllables * Math.sin((phase += (2 * Math.PI * 220) / RATE)) : amplitude(db) * (Math.random() * 2 - 1) * 1.2;
      }
      vad.push(block);
      clock.now += 128 / RATE;
    }
  };
}
function setup() {
  const clock = { now: 0 };
  const log = [];
  const vad = createVad({}, (type) => log.push({ type, at: clock.now }));
  return { vad, log, clock, play: audio(vad, log, clock) };
}

test('comando "fiz commit hoje?": as frases padrão do jeito que o reconhecimento escreve, também depois de "oi jorge"', () => {
  const commit = parsePhrases(DEFAULT_COMMIT_PHRASE);
  assert.deepEqual(commit.map((p) => p.join(' ')), ['jorge fiz commit hoje', 'jorge commitei hoje', 'jorge ja commitei']);
  for (const said of ['Jorge, fiz commit hoje?', 'jorge fiz comit hoje', 'Oi Jorge, fiz commit hoje?', 'Jorge, commitei hoje?', 'jorge já comitei']) assert.ok(matchWake(said, commit), said);
  for (const said of ['oi jorge, estudar kafka amanhã', 'fiz commit hoje de manhã', 'jorge, fiz o almoço hoje']) assert.equal(matchWake(said, commit), null, said);
  // Na tolerante, ele também precisa estar no começo da fala.
  assert.ok(matchWake('oi jorge fiz commit hoje', commit, 'loose'));
  assert.equal(matchWake('ontem eu falei pro jorge que fiz commit hoje', commit, 'loose'), null);
});

test('detector de fala: o ruído do ambiente desde o começo não liga o reconhecimento', () => {
  const { log, play } = setup();
  play(10, -50);
  assert.deepEqual(log, []);
});

test('detector de fala: ruído constante que aparece depois (microfone que estava mudo) para de contar como fala em segundos', () => {
  const { log, clock, play } = setup();
  play(3, -Infinity);
  const start = clock.now;
  play(15, -50);
  const last = log.at(-1);
  assert.ok(!last || (last.type === 'silence' && last.at - start < 4), JSON.stringify(log));
});

test('detector de fala: a fala liga em ~0,1 s e desliga ~0,9 s depois do fim; TV ou música sem parar viram o novo piso', () => {
  const { log, clock, play } = setup();
  play(2, -55);
  const start = clock.now;
  play(1.2, -22, 'speech');
  assert.equal(log[0]?.type, 'speech');
  assert.ok(log[0].at - start <= 0.15, `liga em ${(log[0].at - start).toFixed(3)} s`);
  assert.equal(log.length, 1, 'continua ligado durante a fala');
  const end = clock.now;
  play(2, -55);
  assert.equal(log[1]?.type, 'silence');
  assert.ok(log[1].at - end >= 0.8 && log[1].at - end <= 1.1, `desliga em ${(log[1].at - end).toFixed(3)} s`);
  const loud = clock.now;
  play(30, -30);
  assert.equal(log.at(-1).type, 'silence');
  assert.ok(log.at(-1).at - loud < 6, `som constante deixa de contar em ${(log.at(-1).at - loud).toFixed(1)} s`);
});