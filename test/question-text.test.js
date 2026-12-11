import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleBlocks, textBlocks, textSpans } from '../extension/lib/question-text.js';

test('a situação com texto e código vira parágrafos e blocos, na ordem', () => {
  assert.deepEqual(exampleBlocks('Um **cache** guarda.\n\nOutro.\n\n```fluxo\nA ──► B\n```\n\n```\nx = 1\n\n  y\n```'), [
    { code: false, text: 'Um **cache** guarda.' },
    { code: false, text: 'Outro.' },
    { code: true, text: 'A ──► B' },
    { code: true, text: 'x = 1\n\n  y' },
  ]);
  assert.deepEqual(exampleBlocks('Só texto.\n\n```\n\n```'), [{ code: false, text: 'Só texto.' }]);
});

test('a situação antiga, sem cercas, é só código', () => {
  assert.deepEqual(exampleBlocks('a();\n\nb();'), [{ code: true, text: 'a();\n\nb();' }]);
});

test('crases e negrito; asterisco sozinho continua texto', () => {
  assert.deepEqual(textSpans('Use `SELECT *` **só** em 2 * 3'), [
    { kind: '', text: 'Use ' },
    { kind: 'code', text: 'SELECT *' },
    { kind: '', text: ' ' },
    { kind: 'bold', text: 'só' },
    { kind: '', text: ' em 2 * 3' },
  ]);
  assert.deepEqual(textBlocks(''), []);
});
