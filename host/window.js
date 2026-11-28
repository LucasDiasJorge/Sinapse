// Mexe nas janelas da Sinapse pelo Windows: o host roda o PowerShell do Windows (window.ps1), que acha a janela pelo
// título. Só janelas da Sinapse (título terminado em " · Sinapse").
// - Trazer para a frente: a anotação aberta pela frase de ativação. Com o Chrome em segundo plano, o Windows não deixa
//   ele ativar uma janela sozinho (só pisca o botão dela na barra de tarefas).
// - Esticar e moldura: a janela do app encaixada com a barra do Chrome acima da tela (app/window-frame.js da extensão).
//   O Windows não deixa uma janela normal mais alta que a área de todos os monitores juntos (num monitor tão alto quanto
//   essa área, ela ficaria mais curta que a tela), e a borda colorida de 1 pixel dela sobraria no monitor ao lado.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostError } from './workspace.js';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'window.ps1');
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const SINAPSE_TITLE = /^[^\u0000-\u001f]{1,400} · Sinapse$/;
// Esticar é só o que falta até a borda de baixo da tela: a barra de título e a borda de baixo da janela.
const MAX_STRETCH = 400;
const MAX_PIXELS = 32_767;

const isSinapse = (title) => typeof title === 'string' && SINAPSE_TITLE.test(title);
const isPixels = (value) => Number.isInteger(value) && value > 0 && value <= MAX_PIXELS;

/** Roda o window.ps1 com estes argumentos → { ok (a saída bate com done), detail }. */
function script(run, args, done) {
  return new Promise((resolve) => {
    run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args], { windowsHide: true, timeout: 20_000 }, (error, stdout) => {
      const detail = String(stdout || '').trim();
      resolve({ ok: !error && done.test(detail), detail });
    });
  });
}

/**
 * Os argumentos de uma ação na janela do app com esse título e esse tamanho (em pixels reais; é o tamanho que separa
 * janelas de mesmo título). O título vai em base64: aspas e acentos de qualquer título viram um argumento seguro.
 */
function sizedWindow(action, { title, width, height }, extra, verb) {
  if (!isSinapse(title)) throw new HostError(`Só dá para ${verb} janelas da Sinapse.`, 'INVALID');
  if (![width, height].every(isPixels)) throw new HostError('Tamanho de janela inválido.', 'INVALID');
  return ['-Action', action, '-Width', String(width), '-Height', String(height), ...extra, '-TitleBase64', Buffer.from(title, 'utf8').toString('base64')];
}

/** { title } → { raised, detail }. run: o execFile (troca nos testes). */
export function raiseWindow({ title } = {}, { run = execFile, platform = process.platform } = {}) {
  if (!isSinapse(title)) throw new HostError('Só dá para trazer para a frente janelas da Sinapse.', 'INVALID');
  if (platform !== 'win32') return Promise.resolve({ raised: false, detail: 'só no Windows' });
  return script(run, ['-Title', title], /^raised/m).then(({ ok, detail }) => ({ raised: ok, detail }));
}

/** { title, width, height, to } → { stretched, detail }: a janela passa a ter a altura to, sem sair do lugar. Só cresce um pouco. */
export function stretchWindow({ title, width, height, to } = {}, { run = execFile, platform = process.platform } = {}) {
  const args = sizedWindow('Stretch', { title, width, height }, ['-To', String(to)], 'esticar');
  if (!isPixels(to) || to <= height || to - height > MAX_STRETCH) throw new HostError('Tamanho de janela inválido.', 'INVALID');
  if (platform !== 'win32') return Promise.resolve({ stretched: false, detail: 'só no Windows' });
  return script(run, args, /^stretched/m).then(({ ok, detail }) => ({ stretched: ok, detail }));
}

/**
 * { title, width, height, docked } → { framed, detail }: encaixada (docked), a janela fica sem a borda colorida e com os
 * cantos retos, como uma maximizada; solta, volta ao padrão do Windows 11.
 */
export function frameWindow({ title, width, height, docked } = {}, { run = execFile, platform = process.platform } = {}) {
  const args = sizedWindow('Frame', { title, width, height }, ['-Docked', docked ? '1' : '0'], 'mudar a moldura de');
  if (typeof docked !== 'boolean') throw new HostError('Diga se a janela está encaixada.', 'INVALID');
  if (platform !== 'win32') return Promise.resolve({ framed: false, detail: 'só no Windows' });
  return script(run, args, /^framed/m).then(({ ok, detail }) => ({ framed: ok, detail }));
}