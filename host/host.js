// Host de native messaging da Sinapse. A extensão abre uma porta (chrome.runtime.connectNative) e manda pedidos
// { id, type, ... }; o host atende um por vez (menos os dos repositórios e da barra de estudo, em paralelo) e responde
// { id, ok, ... }. Os cliques na barra de estudo chegam sem pedido, como { event: 'bar', ... }. Cada mensagem é 4 bytes
// de tamanho + JSON, e nada além disso pode ir para o stdout. O processo termina quando a extensão fecha a porta.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostError, createWorkspace, normalizeConfig } from './workspace.js';
import { createRepos } from './repos.js';
import { readSystemAccent, readSystemWallpaper } from './system.js';
import { raiseWindow, stretchWindow, frameWindow } from './window.js';
import { createBar } from './bar.js';
import { createTts } from './tts.js';
import { createLessons } from './lessons.js';
import { createReviews } from './review.js';

// O Chrome recusa mensagens do host com mais de 1 MB.
const MAX_RESPONSE_BYTES = 1000 * 1024;
// Os pedidos dos repositórios dos projetos (clonar, atualizar, abrir) mexem em outras pastas, não no workspace: rodam em
// paralelo, sem esperar a fila da sincronização, e um clone demorado não segura o resto. Os da barra de estudo e os da
// voz (baixar uma voz leva minutos; falar, até o áudio acabar) também, e os das aulas (o Claude Code leva minutos
// para escrever uma).
const PARALLEL = /^(repo|bar|tts|lesson|review)[A-Z]/;
const configFile = process.env.ESTUDOTECA_HOST_CONFIG || path.join(path.dirname(fileURLToPath(import.meta.url)), 'config.json');

function loadConfig() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new HostError(`Não consegui ler ${configFile}: rode o install.ps1 de tools\\estudoteca\\host. (${error.message})`, 'CONFIG');
  }
  return normalizeConfig(raw);
}

const saveConfig = (config) => fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);

async function handle(message) {
  // A cor de destaque e o papel de parede do Windows são para o tema da extensão, a barra de estudo é do desktop e trazer
  // a anotação para a frente ou acertar a janela do app (esticar, moldura) são do Windows: não precisam do workspace.
  if (message?.type === 'systemAccent') return readSystemAccent();
  if (message?.type === 'systemWallpaper') return readSystemWallpaper(message);
  if (message?.type === 'windowRaise') return raiseWindow(message);
  if (message?.type === 'windowStretch') return stretchWindow(message);
  if (message?.type === 'windowFrame') return frameWindow(message);
  if (message?.type === 'barState') return bar.update(message.state);
  if (message?.type === 'barOpen') return bar.open();
  // As vozes neurais (Piper) ficam na pasta do usuário, fora do workspace.
  if (/^tts[A-Z]/.test(message?.type) && Object.hasOwn(tts, message.type)) return tts[message.type](message);
  const config = loadConfig();
  // As aulas escritas pelo Claude Code: avisam cada etapa à extensão com { event: 'lesson' }.
  if (/^lesson[A-Z]/.test(message?.type) && Object.hasOwn(lessons, message.type)) return lessons[message.type](message, config);
  // A análise de um projeto pelo Claude Code (só leitura, no clone): avisa cada etapa com { event: 'review' }.
  if (/^review[A-Z]/.test(message?.type) && Object.hasOwn(reviews, message.type)) return reviews[message.type](message, config);
  const operations = { ...createWorkspace(config, { saveConfig }), ...createRepos(config) };
  const operation = Object.hasOwn(operations, message?.type) ? operations[message.type] : null;
  if (!operation) throw new HostError(`Pedido desconhecido: ${message?.type}`, 'INVALID');
  return operation(message);
}

function send(message) {
  let body = Buffer.from(JSON.stringify(message), 'utf8');
  if (body.length > MAX_RESPONSE_BYTES) body = Buffer.from(JSON.stringify({ id: message.id, ok: false, code: 'TOO_BIG', error: 'A resposta do host passou de 1 MB.' }), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

const bar = createBar(send);
const tts = createTts();
const lessons = createLessons(send);
const reviews = createReviews(send);

let buffer = Buffer.alloc(0);
let queue = Promise.resolve();
const running = new Set();
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (buffer.length < 4 + length) break;
    const body = buffer.subarray(4, 4 + length).toString('utf8');
    buffer = buffer.subarray(4 + length);
    let message = null;
    try {
      message = JSON.parse(body);
    } catch {
      // Respondido abaixo como pedido inválido.
    }
    const reply = async () => {
      try {
        if (!message) throw new HostError('Mensagem inválida.', 'INVALID');
        send({ id: message.id, ok: true, ...(await handle(message)) });
      } catch (error) {
        send({ id: message?.id, ok: false, error: error.message, code: error instanceof HostError ? error.code : 'ERROR' });
      }
    };
    if (PARALLEL.test(message?.type)) {
      const task = reply();
      running.add(task);
      task.finally(() => running.delete(task));
    } else {
      queue = queue.then(reply);
    }
  }
});
// Sem a extensão do outro lado, termina o que está em andamento (um clone pela metade ficaria como pasta quebrada).
process.stdin.on('end', () => Promise.allSettled([queue, ...running]).then(() => process.exit(0)));
