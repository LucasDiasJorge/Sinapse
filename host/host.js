// Host de native messaging da Estudoteca. A extensão abre uma porta (chrome.runtime.connectNative) e manda pedidos
// { id, type, ... }; o host atende um por vez e responde { id, ok, ... }. Cada mensagem é 4 bytes de tamanho + JSON,
// e nada além das respostas pode ir para o stdout. O processo termina quando a extensão fecha a porta.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostError, createWorkspace, normalizeConfig } from './workspace.js';

// O Chrome recusa mensagens do host com mais de 1 MB.
const MAX_RESPONSE_BYTES = 1000 * 1024;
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
  const workspace = createWorkspace(loadConfig(), { saveConfig });
  const operation = Object.hasOwn(workspace, message?.type) ? workspace[message.type] : null;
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

let buffer = Buffer.alloc(0);
let queue = Promise.resolve();
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (buffer.length < 4 + length) break;
    const body = buffer.subarray(4, 4 + length).toString('utf8');
    buffer = buffer.subarray(4 + length);
    queue = queue.then(async () => {
      let message = null;
      try {
        message = JSON.parse(body);
        send({ id: message.id, ok: true, ...(await handle(message)) });
      } catch (error) {
        send({ id: message?.id, ok: false, error: error.message, code: error instanceof HostError ? error.code : 'ERROR' });
      }
    });
  }
});
process.stdin.on('end', () => queue.then(() => process.exit(0)));
