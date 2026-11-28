// Barra de estudo (desktop\barra): uma faixa fina presa no topo da tela, como uma barra de tarefas. A
// Sinapse aberta manda o estado (foco e tópicos) ao host, que o repassa à barra por um pipe nomeado do Windows, uma
// linha de JSON por mensagem; os cliques na barra voltam pelo mesmo pipe e viram eventos para a extensão. Com mais de
// uma janela da Sinapse aberta, só o host de uma delas atende o pipe; os outros tentam de novo e assumem depois.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HostError } from './workspace.js';

const COMMANDS = new Set(['focus', 'pause', 'stop', 'open', 'app']);
const MAX_TOPICS = 12;
const MAX_LINE = 4096;
// Só links internos da Sinapse: com a Sinapse fechada, a barra monta com eles a linha de comando que abre o app.
const HREF = /^#\/[\w\-./%?=&]{0,300}$/;
const DESKTOP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'desktop');
const EXPLORER = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');

// O atalho "Barra de estudo" é aberto pelo Explorer, como num clique: a barra nasce fora do host (que fecha junto com a
// Sinapse; o Node encerra os filhos que não são "detached", e o PowerShell "detached" fica sem console e não roda).
function openLink(link) {
  const child = spawn(EXPLORER, [link], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** Um pipe por usuário do Windows: a barra monta o mesmo nome com Environment.UserName. */
export const barPipe = (user = os.userInfo().username) => `\\\\.\\pipe\\estudoteca-barra-${user}`;

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const number = (value) => (Number.isFinite(value) ? value : 0);

/** O estado que vai para a barra: só o que ela usa, com tamanhos limitados. */
export function barState(state) {
  const source = state && typeof state === 'object' ? state : {};
  const focus = source.focus && typeof source.focus === 'object' ? source.focus : null;
  return {
    type: 'state',
    focusMinutes: Math.round(number(source.focusMinutes)) || 25,
    accent: /^#[0-9a-f]{6}$/i.test(source.accent) ? source.accent.toLowerCase() : '',
    topics: (Array.isArray(source.topics) ? source.topics : [])
      .filter((topic) => typeof topic?.id === 'string' && topic.id)
      .slice(0, MAX_TOPICS)
      .map((topic) => ({
        id: text(topic.id, 200),
        title: text(topic.title, 200),
        group: text(topic.group, 60),
        meta: text(topic.meta, 120),
        color: /^#[0-9a-f]{6}$/i.test(topic.color) ? topic.color : '',
        href: HREF.test(topic.href) ? topic.href : '',
        focusable: topic.focusable === true,
        active: topic.active === true,
      })),
    focus: focus && {
      itemId: text(focus.itemId, 200),
      title: text(focus.title, 200),
      phase: focus.phase === 'break' ? 'break' : 'focus',
      paused: focus.paused === true,
      endsAt: number(focus.endsAt),
      remainingMs: number(focus.remainingMs),
      totalMs: number(focus.totalMs),
    },
  };
}

/** Uma linha mandada pela barra → { command, itemId }, ou null se não for um comando conhecido. */
export function parseCommand(line) {
  let data;
  try {
    data = JSON.parse(line);
  } catch {
    return null;
  }
  const id = data?.id ?? '';
  if (!COMMANDS.has(data?.command) || typeof id !== 'string' || id.length > 200) return null;
  return { command: data.command, itemId: id };
}

/**
 * update(estado) guarda o estado e o manda a cada barra conectada; o pipe só abre no primeiro estado, que vem da tela
 * principal (outras páginas que falam com o host não o ocupam). emit recebe { event: 'bar', command, itemId } por clique.
 * installed: o EstudotecaBarra.json gravado pelo desktop\install.ps1, com o atalho que abre a barra (link).
 */
export function createBar(emit, { pipe = barPipe(), installed = path.join(DESKTOP, 'EstudotecaBarra.json'), launch = openLink, retryMs = 5000 } = {}) {
  let state = barState({});
  let server = null;
  let starting = null;
  let retry = null;
  let closed = false;
  const sockets = new Set();
  const line = () => `${JSON.stringify(state)}\n`;

  function onSocket(socket) {
    sockets.add(socket);
    socket.setEncoding('utf8');
    let buffer = '';
    const take = (row) => {
      const command = parseCommand(row);
      if (command) emit({ event: 'bar', ...command });
    };
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) {
        take(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
      if (buffer.length > MAX_LINE) socket.destroy();
    });
    socket.on('end', () => {
      if (buffer.trim()) take(buffer);
      buffer = '';
    });
    // A barra abre uma conexão curta para cada clique e a fecha em seguida: o estado mandado nela pode não chegar.
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.write(line());
  }

  function listen() {
    retry = null;
    starting = new Promise((resolve) => {
      const candidate = net.createServer(onSocket);
      candidate.on('error', () => {
        if (server === candidate) return;
        // Outra janela da Sinapse já atende a barra: tenta de novo, para assumir quando ela fechar.
        if (!closed) {
          retry = setTimeout(listen, retryMs);
          retry.unref();
        }
        resolve(false);
      });
      candidate.listen(pipe, () => {
        if (closed) {
          candidate.close();
          resolve(false);
          return;
        }
        server = candidate;
        resolve(true);
      });
    });
    return starting;
  }

  return {
    async update(next) {
      state = barState(next);
      for (const socket of sockets) socket.write(line());
      return { listening: await (starting ?? listen()) };
    },

    open() {
      let link = '';
      try {
        link = String(JSON.parse(fs.readFileSync(installed, 'utf8').replace(/^\uFEFF/, '')).link || '');
      } catch {
        // Sem a configuração: o desktop\install.ps1 não rodou.
      }
      if (!/\.lnk$/i.test(link) || !fs.existsSync(link)) throw new HostError('A barra de estudo ainda não foi instalada: rode tools\\estudoteca\\desktop\\install.ps1.', 'NOT_FOUND');
      // Uma segunda barra só se fecha: abrir com ela já aberta não muda nada.
      launch(link);
      return {};
    },

    close() {
      closed = true;
      clearTimeout(retry);
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
    },
  };
}
