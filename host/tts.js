// Vozes neurais do Piper para as respostas faladas da Sinapse ("fiz commit hoje?"), no computador e sem serviço na
// internet. O Piper roda no Python (um .exe baixado não roda com o Smart App Control do Windows ligado; o Python,
// assinado, roda): um ambiente próprio em %LOCALAPPDATA%\Estudoteca\tts\venv com o pacote piper-tts, e as vozes (uns 60
// MB cada) em tts\voices. ttsInstall cria o ambiente e baixa a voz; ttsSpeak fala com o host/tts.py; ttsSynth devolve o
// áudio de um trecho para o player de leitura (um tts.py --serve fica aberto, com a voz carregada); ttsStatus diz o que
// já está instalado.
import { execFile, spawn as nodeSpawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostError } from './workspace.js';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tts.py');
// Uma voz do Piper em português: pt_BR-faber-medium, por exemplo (só letras ASCII no nome: a pasta e a linha de comando).
const VOICE = /^pt_(BR|PT)-[a-z]+-(x_low|low|medium|high)$/;
const MAX_TEXT = 600;
// O processo do player fecha depois deste tempo sem pedidos (a voz carregada ocupa uns 200 MB).
const SERVER_IDLE_MS = 3 * 60_000;
const SYNTH_TIMEOUT_MS = 60_000;

export const ttsDir = (env = process.env) => env.ESTUDOTECA_TTS_DIR || path.join(env.LOCALAPPDATA || '', 'Estudoteca', 'tts');

function paths(dir) {
  return {
    python: path.join(dir, 'venv', 'Scripts', 'python.exe'),
    voices: path.join(dir, 'voices'),
    model: (voice) => path.join(dir, 'voices', `${voice}.onnx`),
  };
}

/** O Python 3 instalado (do mais novo ao mais antigo), como [arquivo, argumentos]; null sem nenhum. */
export function findPython(env = process.env, exists = fs.existsSync, list = (dir) => fs.readdirSync(dir)) {
  const found = [];
  for (const base of [path.join(env.LOCALAPPDATA || '', 'Programs', 'Python'), env.ProgramFiles || '']) {
    let names = [];
    try {
      names = list(base);
    } catch {
      // Sem a pasta.
    }
    names
      .filter((name) => /^Python3\d+$/.test(name))
      .sort((a, b) => Number(b.slice(7)) - Number(a.slice(7)))
      .forEach((name) => found.push([path.join(base, name, 'python.exe'), []]));
  }
  // O launcher do Python ("py -3"), de quem instalou de outro jeito.
  found.push([path.join(env.LOCALAPPDATA || '', 'Programs', 'Python', 'Launcher', 'py.exe'), ['-3']], [path.join(env.SystemRoot || 'C:\\Windows', 'py.exe'), ['-3']]);
  return found.find(([file]) => exists(file)) || null;
}

const checkVoice = (voice) => {
  if (!VOICE.test(String(voice || ''))) throw new HostError(`Voz inválida: ${voice}`, 'INVALID');
  return voice;
};

/** execFile numa promessa, com a última parte do erro (pip e Python escrevem o motivo no fim). */
function runFile(file, args, { timeout, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const detail = String(stderr || error.message).trim().split(/\r?\n/).slice(-3).join(' ');
      reject(new HostError(error.killed ? 'Demorou demais.' : detail || 'O Python parou com erro.', 'TTS'));
    });
    if (input != null) child.stdin.end(Buffer.from(input, 'utf8'));
  });
}

/**
 * As operações de voz. dir: a pasta do ambiente e das vozes; run(file, args, options): o execFile (troca nos testes);
 * python(): o Python do sistema, para criar o ambiente; output: para testes, grava o áudio nesse .wav em vez de tocar
 * (ESTUDOTECA_TTS_OUT, como ESTUDOTECA_TTS_DIR troca a pasta); spawn: o do node:child_process (troca nos testes).
 */
export function createTts({ dir = ttsDir(), run = runFile, python = () => findPython(), exists = fs.existsSync, output = process.env.ESTUDOTECA_TTS_OUT || '', spawn = nodeSpawn, idleMs = SERVER_IDLE_MS } = {}) {
  const p = paths(dir);
  const installed = () => {
    try {
      return fs
        .readdirSync(p.voices)
        .filter((name) => name.endsWith('.onnx') && exists(path.join(p.voices, `${name}.json`)))
        .map((name) => name.slice(0, -5))
        .filter((voice) => VOICE.test(voice));
    } catch {
      return [];
    }
  };
  const ready = () => exists(p.python) && exists(path.join(dir, 'venv', 'Lib', 'site-packages', 'piper'));

  // O tts.py --serve do player: um por host, aberto no primeiro pedido e fechado depois de um tempo parado.
  let server = null;
  const startServer = () => {
    const child = spawn(p.python, [SCRIPT, '--serve'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    const state = { child, pending: new Map(), nextId: 1, buffer: '', stderr: '', idle: null };
    const fail = (message) => {
      for (const { reject } of state.pending.values()) reject(new HostError(message, 'TTS'));
      state.pending.clear();
      if (server === state) server = null;
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      state.buffer += chunk;
      for (let at = state.buffer.indexOf('\n'); at >= 0; at = state.buffer.indexOf('\n')) {
        const line = state.buffer.slice(0, at);
        state.buffer = state.buffer.slice(at + 1);
        let reply;
        try {
          reply = JSON.parse(line);
        } catch {
          continue;
        }
        const waiter = state.pending.get(reply.id);
        if (!waiter) continue;
        state.pending.delete(reply.id);
        if (reply.error) waiter.reject(new HostError(`O Piper não falou: ${reply.error}`, 'TTS'));
        else waiter.resolve(reply.wav);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => (state.stderr = (state.stderr + chunk).slice(-2000)));
    child.on('error', (error) => fail(`O Piper não abriu: ${error.message}`));
    child.on('exit', () => fail(`O Piper parou: ${state.stderr.trim().split(/\r?\n/).slice(-2).join(' ') || 'sem motivo'}`));
    return state;
  };
  const touch = (state) => {
    clearTimeout(state.idle);
    state.idle = setTimeout(() => {
      if (state.pending.size) return touch(state);
      if (server === state) server = null;
      state.child.stdin.end();
    }, idleMs);
    state.idle.unref?.();
  };

  return {
    /** → { python, runtime, voices }: tem Python, o Piper já está no ambiente e as vozes baixadas. */
    async ttsStatus() {
      return { python: !!python(), runtime: ready(), voices: installed() };
    },

    /** { voice } → { voices }: cria o ambiente (na primeira vez, 1 a 2 min) e baixa a voz (uns 60 MB). */
    async ttsInstall({ voice } = {}) {
      checkVoice(voice);
      if (!exists(p.python)) {
        const system = python();
        if (!system) throw new HostError('As vozes neurais precisam do Python 3: instale-o (python.org ou winget install Python.Python.3.13) e tente de novo.', 'NO_PYTHON');
        await run(system[0], [...system[1], '-m', 'venv', path.join(dir, 'venv')], { timeout: 180_000 });
      }
      if (!ready()) await run(p.python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--quiet', 'piper-tts'], { timeout: 900_000 });
      if (!installed().includes(voice)) {
        fs.mkdirSync(p.voices, { recursive: true });
        await run(p.python, ['-m', 'piper.download_voices', '--download-dir', p.voices, voice], { timeout: 900_000 });
      }
      if (!installed().includes(voice)) throw new HostError(`A voz ${voice} não foi baixada.`, 'TTS');
      return { voices: installed() };
    },

    /**
     * { voice, text, speed? } → { wav }: o áudio de um trecho (WAV em base64), para o player de leitura tocar. A resposta
     * ao Chrome tem limite de 1 MB: trechos de até uns 15 s de fala (o player manda frases curtas).
     */
    async ttsSynth({ voice, text, speed = 1 } = {}) {
      checkVoice(voice);
      const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
      if (!words) throw new HostError('Nada para falar.', 'INVALID');
      if (!ready() || !installed().includes(voice)) throw new HostError(`A voz ${voice} não está instalada: baixe-a nas Configurações da Sinapse.`, 'NOT_INSTALLED');
      const rate = Number.isFinite(Number(speed)) ? Math.min(2, Math.max(0.5, Number(speed))) : 1;
      server ??= startServer();
      const state = server;
      touch(state);
      const id = state.nextId++;
      const wav = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          state.pending.delete(id);
          reject(new HostError('O Piper demorou demais.', 'TTS'));
        }, SYNTH_TIMEOUT_MS);
        state.pending.set(id, {
          resolve: (value) => (clearTimeout(timer), resolve(value)),
          reject: (error) => (clearTimeout(timer), reject(error)),
        });
        state.child.stdin.write(`${JSON.stringify({ id, model: p.model(voice), text: words, speed: rate })}\n`);
      });
      touch(state);
      return { wav };
    },

    /** { voice, text, speed? } → { spoken }: fala e só responde quando o áudio acaba. */
    async ttsSpeak({ voice, text, speed = 1 } = {}) {
      checkVoice(voice);
      const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
      if (!words) throw new HostError('Nada para falar.', 'INVALID');
      if (!ready() || !installed().includes(voice)) throw new HostError(`A voz ${voice} não está instalada: baixe-a nas Configurações da Sinapse.`, 'NOT_INSTALLED');
      const rate = Number.isFinite(Number(speed)) ? Math.min(2, Math.max(0.5, Number(speed))) : 1;
      await run(p.python, [SCRIPT, p.model(voice), String(rate), ...(output ? [output] : [])], { timeout: 120_000, input: words });
      return { spoken: true };
    },
  };
}
