import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { createTts, findPython } from '../host/tts.js';
import { DEFAULT_TTS_VOICE, normalizeVoice, parseVoice } from '../extension/lib/tts.js';

const touch = (file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
};

/** Um Python de mentira: cada comando deixa na pasta o que o de verdade deixaria. */
function fakeRun(dir, calls) {
  return async (file, args, options = {}) => {
    calls.push({ file: path.basename(file), args: args.map((a) => (path.isAbsolute(a) ? path.basename(a) : a)), input: options.input });
    if (args.includes('venv')) touch(path.join(dir, 'venv', 'Scripts', 'python.exe'));
    if (args.includes('pip')) fs.mkdirSync(path.join(dir, 'venv', 'Lib', 'site-packages', 'piper'), { recursive: true });
    if (args.includes('piper.download_voices')) {
      const voice = args.at(-1);
      touch(path.join(dir, 'voices', `${voice}.onnx`));
      touch(path.join(dir, 'voices', `${voice}.onnx.json`));
    }
    return '';
  };
}

test('voz das respostas: piper:<voz>, system:<nome> ou a padrão do Windows; valor estranho vira a neural padrão', () => {
  assert.deepEqual(parseVoice('piper:pt_BR-faber-medium'), { engine: 'piper', id: 'pt_BR-faber-medium' });
  assert.deepEqual(parseVoice('system:Microsoft Maria - Portuguese (Brazil)'), { engine: 'system', name: 'Microsoft Maria - Portuguese (Brazil)' });
  assert.deepEqual(parseVoice(''), { engine: 'system', name: '' });
  assert.deepEqual(parseVoice('piper:../../x'), { engine: 'system', name: '' });
  assert.equal(normalizeVoice(''), '');
  assert.equal(normalizeVoice('system:Daniel'), 'system:Daniel');
  assert.equal(normalizeVoice(undefined), DEFAULT_TTS_VOICE);
  assert.equal(normalizeVoice('piper:pt_BR-faber-medium & calc'), DEFAULT_TTS_VOICE);
});

test('host: o Python mais novo instalado, ou o launcher py -3', () => {
  const base = path.join('L', 'Programs', 'Python');
  const files = new Set([path.join(base, 'Python311', 'python.exe'), path.join(base, 'Python313', 'python.exe')]);
  const list = (dir) => (dir === base ? ['Python311', 'Python313', 'Launcher'] : []);
  assert.deepEqual(findPython({ LOCALAPPDATA: 'L' }, (f) => files.has(f), list), [path.join(base, 'Python313', 'python.exe'), []]);
  const launcher = path.join('W', 'py.exe');
  assert.deepEqual(findPython({ LOCALAPPDATA: 'L', SystemRoot: 'W' }, (f) => f === launcher, () => []), [launcher, ['-3']]);
  assert.equal(findPython({ LOCALAPPDATA: 'L', SystemRoot: 'W' }, () => false, () => []), null);
});

test('host: baixar a voz cria o ambiente e instala o Piper só na primeira vez; falar manda o texto pelo stdin', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sinapse-tts-'));
  const calls = [];
  try {
    const tts = createTts({ dir, run: fakeRun(dir, calls), python: () => ['python.exe', []] });
    assert.deepEqual(await tts.ttsStatus(), { python: true, runtime: false, voices: [] });
    await assert.rejects(tts.ttsSpeak({ voice: 'pt_BR-faber-medium', text: 'oi' }), { code: 'NOT_INSTALLED' });
    assert.deepEqual(await tts.ttsInstall({ voice: 'pt_BR-faber-medium' }), { voices: ['pt_BR-faber-medium'] });
    assert.deepEqual(calls.map((c) => c.args.slice(0, 3).join(' ')), ['-m venv venv', '-m pip install', '-m piper.download_voices --download-dir']);
    // A segunda voz só baixa a voz.
    calls.length = 0;
    await tts.ttsInstall({ voice: 'pt_BR-cadu-medium' });
    assert.deepEqual(calls.map((c) => c.args[1]), ['piper.download_voices']);
    assert.deepEqual((await tts.ttsStatus()).voices.sort(), ['pt_BR-cadu-medium', 'pt_BR-faber-medium']);

    calls.length = 0;
    assert.deepEqual(await tts.ttsSpeak({ voice: 'pt_BR-faber-medium', text: `  Sim!\n Você ${'já '.repeat(400)}`, speed: 9 }), { spoken: true });
    assert.deepEqual(calls[0].args, ['tts.py', 'pt_BR-faber-medium.onnx', '2']);
    assert.ok(calls[0].input.startsWith('Sim! Você já') && calls[0].input.length === 600);
    // O nome da voz vai para a linha de comando e para o caminho: fora do formato, nada roda.
    await assert.rejects(tts.ttsSpeak({ voice: 'pt_BR-faber-medium" & calc', text: 'oi' }), { code: 'INVALID' });
    await assert.rejects(tts.ttsInstall({ voice: '../voices/x' }), { code: 'INVALID' });
    await assert.rejects(tts.ttsSpeak({ voice: 'pt_BR-faber-medium', text: '   ' }), { code: 'INVALID' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('host: sem Python, baixar a voz explica como instalar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sinapse-tts-'));
  try {
    const tts = createTts({ dir, run: async () => '', python: () => null });
    assert.equal((await tts.ttsStatus()).python, false);
    await assert.rejects(tts.ttsInstall({ voice: 'pt_BR-faber-medium' }), { code: 'NO_PYTHON', message: /Python 3/ });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('host: o player pede trecho por trecho a um Piper que fica aberto, com a voz carregada, e fecha quando para', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sinapse-tts-'));
  const spawned = [];
  const spawn = (file, args) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.setEncoding('utf8');
    let buffer = '';
    let queue = Promise.resolve();
    child.stdin.on('data', (chunk) => {
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const request = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        child.requests.push(request);
        const reply = request.text === 'quebra' ? { id: request.id, error: 'falhou' } : { id: request.id, wav: Buffer.from(request.text).toString('base64') };
        // As respostas podem chegar em pedaços.
        const line = JSON.stringify(reply) + '\n';
        queue = queue.then(() => new Promise((done) => {
          child.stdout.write(line.slice(0, 5));
          setImmediate(() => done(child.stdout.write(line.slice(5))));
        }));
      }
    });
    child.stdin.on('end', () => child.emit('exit', 0));
    child.requests = [];
    spawned.push({ file: path.basename(file), args: args.map((a) => path.basename(a)), child });
    return child;
  };
  try {
    const tts = createTts({ dir, run: fakeRun(dir, []), python: () => ['python.exe', []], spawn, idleMs: 50 });
    await assert.rejects(tts.ttsSynth({ voice: 'pt_BR-faber-medium', text: 'oi' }), { code: 'NOT_INSTALLED' });
    await tts.ttsInstall({ voice: 'pt_BR-faber-medium' });
    const [a, b] = await Promise.all([tts.ttsSynth({ voice: 'pt_BR-faber-medium', text: ' Primeira  frase. ' }), tts.ttsSynth({ voice: 'pt_BR-faber-medium', text: 'Segunda.', speed: 9 })]);
    assert.equal(Buffer.from(a.wav, 'base64').toString(), 'Primeira frase.');
    assert.equal(Buffer.from(b.wav, 'base64').toString(), 'Segunda.');
    assert.equal(spawned.length, 1, 'um processo só para os dois trechos');
    assert.deepEqual(spawned[0].args, ['tts.py', '--serve']);
    assert.deepEqual(spawned[0].child.requests.map((r) => [path.basename(r.model), r.speed]), [['pt_BR-faber-medium.onnx', 1], ['pt_BR-faber-medium.onnx', 2]]);
    await assert.rejects(tts.ttsSynth({ voice: 'pt_BR-faber-medium', text: 'quebra' }), { code: 'TTS', message: /falhou/ });
    // Parado, o processo fecha; o próximo pedido abre outro.
    await once(spawned[0].child, 'exit');
    await tts.ttsSynth({ voice: 'pt_BR-faber-medium', text: 'De novo.' });
    assert.equal(spawned.length, 2);
    await once(spawned[1].child, 'exit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
