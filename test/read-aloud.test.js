import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, halve, locate, speakable, speechChunks } from '../extension/lib/read-aloud.js';

test('leitura em voz alta: o texto sem links nem marcações, em trechos de frases inteiras; os dois primeiros são curtos', () => {
  assert.equal(speakable('Veja `Map` em https://x.dev/a?b=1 e **isso** [12].'), 'Veja Map em e isso .');
  const paragraphs = [
    'Designing Data-Intensive Applications',
    'Replicação mantém cópias dos dados em várias máquinas. Isso traz disponibilidade. E também latência menor para quem lê perto de uma réplica.',
    '',
    `Uma frase muito longa, ${'com muitas vírgulas e partes, '.repeat(12)}termina aqui.`,
  ];
  const chunks = speechChunks(paragraphs, { max: 120, first: 60 });
  assert.deepEqual(chunks[0], { text: 'Designing Data-Intensive Applications', para: 0 });
  assert.ok(chunks.every((c) => c.text.length <= 120 && c.text === c.text.trim() && c.text), JSON.stringify(chunks));
  // Os dois primeiros trechos são curtos (a voz começa logo e o segundo fica pronto antes de o primeiro acabar); depois,
  // frases do mesmo parágrafo vão juntas até o limite, e parágrafos não se misturam.
  assert.equal(chunks[1].text, 'Replicação mantém cópias dos dados em várias máquinas.');
  assert.equal(chunks[2].text, 'Isso traz disponibilidade. E também latência menor para quem lê perto de uma réplica.');
  assert.ok(chunks.filter((c) => c.para === 3).length >= 3);
  assert.ok(chunks.filter((c) => c.para === 3).slice(0, -1).every((c) => c.text.endsWith(',')), 'a frase longa é cortada nas vírgulas');
  assert.equal(chunks.map((c) => c.text).join(' ').replace(/\s+/g, ' '), paragraphs.filter(Boolean).map(speakable).join(' '));
  // Um primeiro parágrafo longo também começa com um trecho curto.
  assert.ok(speechChunks([`${'palavra '.repeat(40)}fim.`], { max: 120, first: 60 })[0].text.length <= 60);
});

test('leitura em voz alta: um trecho grande demais vira dois no espaço do meio; o tempo como m:ss', () => {
  assert.deepEqual(halve('um dois três quatro'), ['um dois', 'três quatro']);
  assert.deepEqual(halve('abcdef'), ['abc', 'def']);
  assert.equal(clock(0), '0:00');
  assert.equal(clock(75.9), '1:15');
  assert.equal(clock(3725), '1:02:05');
});

test('leitura em voz alta: os saltos de 10 s atravessam os trechos e esperam os que ainda não foram gerados', () => {
  const durations = [4, 6, 5];
  assert.deepEqual(locate(durations, 0, 5), { index: 0, offset: 0 });
  assert.deepEqual(locate(durations, 12, 5), { index: 2, offset: 2 });
  assert.equal(locate(durations, 16, 5), null, 'o 4º trecho ainda não veio');
  assert.deepEqual(locate(durations, 16, 3), { end: true });
});
