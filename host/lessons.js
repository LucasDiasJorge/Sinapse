// Aulas do curso da aba Estudar escritas pelo Claude Code. lessonCreate roda o Claude Code sem interação (claude -p)
// na pasta do app (a do código) com a skill /criar-aula (.claude/skills/criar-aula) e a pasta de dados liberada
// (--add-dir): ele prepara o texto do estudo, escreve <dados>/aulas/<área>/<id>.json e confere com o check-aulas.mjs. Enquanto isso, o host manda à extensão
// { event: 'lesson', itemId, stage } a cada passo (lendo, escrevendo, conferindo). lessonDelete apaga uma aula.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HostError, inside } from './workspace.js';
import { parseLessonFile } from '../extension/lib/course.js';
import { hasLessonText } from './lesson-text.js';

const LESSONS = 'aulas';
const TIMEOUT_MS = 25 * 60 * 1000;
// A pasta do app: os scripts e a skill moram aqui; os dados ficam no workspace.
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash(node scripts/aula-conteudo.mjs:*)', 'Bash(node scripts/check-aulas.mjs:*)'];
const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * O executável do Claude Code: o do config (claudeExe), o do PATH, o do instalador nativo ou o que vem com a extensão
 * do VS Code (a pasta muda a cada versão: fica a mais nova).
 */
export function findClaude(config = {}, env = process.env, platform = process.platform) {
  if (config.claudeExe && isFile(config.claudeExe)) return config.claudeExe;
  const windows = platform === 'win32';
  const names = windows ? ['claude.exe'] : ['claude'];
  const dirs = String(env.PATH || '').split(windows ? ';' : path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) if (isFile(path.join(dir, name))) return path.join(dir, name);
  }
  // O npm do Windows põe no PATH só o claude.cmd, que o Node não abre sem shell (spawn EINVAL): usa o .exe por trás dele.
  if (windows) {
    for (const dir of dirs) {
      const real = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
      if (isFile(path.join(dir, 'claude.cmd')) && isFile(real)) return real;
    }
  }
  const home = env.USERPROFILE || env.HOME || os.homedir();
  for (const file of [path.join(home, '.local', 'bin', names[0]), path.join(home, '.claude', 'local', names[0])]) if (isFile(file)) return file;
  for (const editor of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf']) {
    const root = path.join(home, editor, 'extensions');
    let dirs = [];
    try {
      dirs = fs.readdirSync(root).filter((name) => name.startsWith('anthropic.claude-code-'));
    } catch {
      continue;
    }
    const version = (name) => (name.match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
    dirs.sort((a, b) => {
      const [x, y] = [version(a), version(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
    for (const dir of dirs) {
      const file = path.join(root, dir, 'resources', 'native-binary', names[0]);
      if (isFile(file)) return file;
    }
  }
  return null;
}

/** O que o Claude Code está fazendo, a partir de um uso de ferramenta do stream-json. */
export function stageOf(tool) {
  const command = String(tool?.input?.command || '');
  if (tool?.name === 'Bash' && command.includes('aula-conteudo')) return 'Preparando o texto do estudo';
  if (tool?.name === 'Bash' && command.includes('check-aulas')) return 'Conferindo a aula';
  if (tool?.name === 'Read' && /\.cache[\\/]aulas/.test(tool.input?.file_path || '')) return 'Lendo o estudo';
  if (tool?.name === 'Read' && /exemplo\.json|SKILL\.md/.test(tool.input?.file_path || '')) return 'Vendo o formato das aulas';
  if (tool?.name === 'Write') return 'Escrevendo a aula';
  if (tool?.name === 'Edit') return 'Ajustando a aula';
  if (tool?.name === 'Skill') return 'Abrindo a skill /criar-aula';
  return '';
}

/** O pedido à skill. focus: parte do material (capítulo, seção); redo: substituir a aula que já existe. */
export function lessonPrompt({ itemId, focus = '', redo = false }) {
  const clean = String(focus || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const extra = [clean && `foco: ${clean}`, redo && '--refazer'].filter(Boolean).join(' ');
  return `/criar-aula ${itemId}${extra ? ` ${extra}` : ''}`;
}

function lessonFiles(root) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  for (const area of fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const name of fs.readdirSync(path.join(root, area.name)).filter((f) => f.endsWith('.json'))) {
      const file = path.join(root, area.name, name);
      out.push({ file, relative: `${LESSONS}/${area.name}/${name}`, mtime: fs.statSync(file).mtimeMs });
    }
  }
  return out;
}

export function createLessons(send = () => {}, { run = spawn } = {}) {
  const running = new Map();

  async function create(config, { itemId, focus = '', redo = false }) {
    const id = String(itemId || '');
    if (!/^[\w-]{1,80}$/.test(id)) throw new HostError('Estudo inválido.', 'INVALID');
    const dataRoot = inside(config.workspace, config.dataDir);
    if (!isFile(path.join(dataRoot, 'library', 'items', `${id}.json`))) throw new HostError('Esse estudo ainda não está na pasta do workspace: sincronize antes de criar a aula.', 'NOT_SYNCED');
    if (!hasLessonText(dataRoot, id)) throw new HostError('Esse estudo não tem texto na pasta do workspace (artigo, transcrição ou PDF): busque o texto e sincronize.', 'NOT_SYNCED');
    if (!isFile(path.join(APP_DIR, '.claude', 'skills', 'criar-aula', 'SKILL.md'))) throw new HostError('A skill /criar-aula não está na pasta do app (.claude/skills/criar-aula).', 'CONFIG');
    const exe = findClaude(config);
    if (!exe) throw new HostError('Não achei o Claude Code nesta máquina. Instale-o (ou a extensão do VS Code) ou ponha "claudeExe" no config.json do host.', 'NO_CLAUDE');

    const lessonsRoot = path.join(dataRoot, LESSONS);
    const started = Date.now();
    const stage = (text) => text && send({ event: 'lesson', itemId: id, stage: text });
    stage('Abrindo o Claude Code');
    const args = ['-p', lessonPrompt({ itemId: id, focus, redo }), '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--add-dir', dataRoot, '--allowedTools', ...ALLOWED_TOOLS];
    const result = await new Promise((resolve, reject) => {
      const child = run(exe, args, { cwd: APP_DIR, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'sinapse', SINAPSE_DADOS: dataRoot } });
      let pending = '';
      let final = null;
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new HostError('O Claude Code passou de 25 minutos e foi interrompido.', 'TIMEOUT'));
      }, TIMEOUT_MS);
      child.stdout.on('data', (chunk) => {
        pending += chunk.toString('utf8');
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) {
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          if (event.type === 'result') final = event;
          if (event.type === 'assistant') for (const part of event.message?.content || []) if (part.type === 'tool_use') stage(stageOf(part));
        }
      });
      child.stderr.on('data', (chunk) => (stderr = (stderr + chunk.toString('utf8')).slice(-4000)));
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(new HostError(`Não consegui abrir o Claude Code (${exe}): ${error.message}`, 'NO_CLAUDE'));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, final, stderr });
      });
    });

    // A aula é o arquivo deste estudo gravado durante a execução (o mais novo, se houver mais de um).
    const made = lessonFiles(lessonsRoot)
      .filter((entry) => entry.mtime >= started - 1000)
      .map((entry) => ({ ...entry, parsed: parseLessonFile(fs.readFileSync(entry.file, 'utf8'), entry.relative) }))
      .filter((entry) => (entry.parsed.lesson?.source?.itemId || '') === id || (entry.parsed.error && fs.readFileSync(entry.file, 'utf8').includes(id)))
      .sort((a, b) => b.mtime - a.mtime)[0];
    const summary = String(result.final?.result || result.stderr || '').trim().slice(-600);
    if (!made) {
      const why = result.final?.is_error || result.code ? `O Claude Code falhou: ${summary || `saiu com o código ${result.code}`}` : `O Claude Code terminou sem gravar a aula. ${summary}`;
      throw new HostError(why, 'LESSON');
    }
    if (made.parsed.error) throw new HostError(`A aula foi gravada com problemas (${made.relative}): ${made.parsed.error}`, 'LESSON');
    const { lesson } = made.parsed;
    return { path: made.relative, lessonId: lesson.id, title: lesson.title, area: lesson.area, steps: lesson.steps.length, seconds: Math.round((Date.now() - started) / 1000), costUsd: result.final?.total_cost_usd ?? null, summary };
  }

  return {
    /** Cria (ou refaz) a aula de um estudo. Um pedido por estudo de cada vez. */
    async lessonCreate(message, config) {
      const id = String(message.itemId || '');
      if (running.has(id)) return running.get(id);
      const task = create(config, message).finally(() => running.delete(id));
      running.set(id, task);
      return task;
    },

    /** Os estudos com aula sendo escrita agora. */
    async lessonRunning(message, config) {
      return { itemIds: [...running.keys()], claude: !!findClaude(config) };
    },

    /** Apaga uma aula do workspace (só arquivos .json de aulas/). */
    async lessonDelete({ path: relative }, config) {
      const clean = String(relative || '').replace(/\\/g, '/');
      if (!/^aulas\/[a-z0-9-]+\/[a-z0-9-]+\.json$/.test(clean)) throw new HostError(`Só dá para apagar aulas: ${relative}`, 'INVALID');
      const file = inside(inside(config.workspace, config.dataDir), clean);
      if (isFile(file)) fs.unlinkSync(file);
      return { removed: clean };
    },
  };
}
