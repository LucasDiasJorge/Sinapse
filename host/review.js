// Análise de um projeto pelo Claude Code, neste PC. A extensão manda o pedido (o texto já montado, com o contexto do
// projeto) e o caminho do clone; o host roda o Claude Code sem interação (claude -p) dentro do clone, só com
// ferramentas de leitura (Read, Glob, Grep e git log/ls-files), e grava a resposta em <dados>/analises/<nome>.md.
// Enquanto isso avisa a extensão a cada etapa com { event: 'review', projectId, stage }.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HostError, inside, reposBase } from './workspace.js';
import { findClaude } from './lessons.js';

const TIMEOUT_MS = 20 * 60 * 1000;
const MAX_PROMPT = 60000;
// Só leitura: nada de Edit, Write ou Bash livre no repositório da pessoa.
const ALLOWED_TOOLS = ['Read', 'Glob', 'Grep', 'Bash(git log:*)', 'Bash(git ls-files:*)'];
const REPORTS = 'analises';

/** O que o Claude Code está fazendo, a partir de um uso de ferramenta do stream-json. */
export function reviewStageOf(tool) {
  if (tool?.name === 'Glob' || (tool?.name === 'Bash' && /ls-files/.test(tool.input?.command || ''))) return 'Mapeando os arquivos';
  if (tool?.name === 'Grep') return 'Procurando no código';
  if (tool?.name === 'Read') return `Lendo ${path.basename(String(tool.input?.file_path || 'o código'))}`;
  if (tool?.name === 'Bash' && /git log/.test(tool.input?.command || '')) return 'Lendo o histórico do Git';
  return '';
}

/** O nome do arquivo do relatório: "dono/repo" → "dono-repo". */
export const reportName = (fullName) => `${String(fullName || 'projeto').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto'}.md`;

/** O relatório em Markdown com um cabeçalho de onde veio. */
export function reportMarkdown({ name, fullName, text, at = new Date() }) {
  const when = at.toISOString().slice(0, 16).replace('T', ' ');
  return `# Análise do Claude Code: ${name || fullName}\n\n> Repositório \`${fullName}\` · ${when} (UTC) · gerada pela Sinapse com o Claude Code, só lendo o código.\n\n${String(text).trim()}\n`;
}

export function createReviews(send = () => {}, { run = spawn } = {}) {
  const running = new Map();

  async function review(config, { projectId, path: where, fullName, name, prompt }) {
    const id = String(projectId || '');
    if (!/^[\w-]{1,80}$/.test(id)) throw new HostError('Projeto inválido.', 'INVALID');
    if (!/^[\w.-]+\/[\w.-]+$/.test(String(fullName || ''))) throw new HostError('Repositório inválido.', 'INVALID');
    const text = String(prompt || '').trim();
    if (!text || text.length > MAX_PROMPT) throw new HostError('Pedido de análise vazio ou grande demais.', 'INVALID');
    const base = reposBase(config);
    const dir = where === '.' ? base : inside(base, String(where || ''));
    if (!fs.existsSync(path.join(dir, '.git'))) throw new HostError(`${where} não é um clone neste PC: clone o repositório antes.`, 'NOT_CLONED');
    const exe = findClaude(config);
    if (!exe) throw new HostError('Não achei o Claude Code neste PC. Instale-o (ou a extensão do VS Code) ou ponha "claudeExe" no config.json do host.', 'NO_CLAUDE');

    const started = Date.now();
    const stage = (value) => value && send({ event: 'review', projectId: id, stage: value });
    stage('Abrindo o Claude Code');
    // O pedido vai pela entrada padrão: na linha de comando, o Windows corta em ~32 mil caracteres.
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--allowedTools', ...ALLOWED_TOOLS];
    const result = await new Promise((resolve, reject) => {
      const child = run(exe, args, { cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'sinapse' } });
      child.stdin?.on('error', () => {}); // o processo pode fechar antes de ler tudo; o erro aparece no 'close'
      child.stdin?.end(text, 'utf8');
      let pending = '';
      let final = null;
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new HostError('O Claude Code passou de 20 minutos e foi interrompido.', 'TIMEOUT'));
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
          if (event.type === 'assistant') for (const part of event.message?.content || []) if (part.type === 'tool_use') stage(reviewStageOf(part));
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
    const answer = String(result.final?.result || '').trim();
    if (!answer || result.final?.is_error) {
      throw new HostError(`O Claude Code não terminou a análise: ${String(answer || result.stderr || `saiu com o código ${result.code}`).slice(-600)}`, 'REVIEW');
    }
    stage('Gravando o relatório');
    const dataRoot = inside(config.workspace, config.dataDir);
    const folder = path.join(dataRoot, REPORTS);
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, reportName(fullName));
    fs.writeFileSync(file, reportMarkdown({ name, fullName, text: answer }));
    return { text: answer, report: `${REPORTS}/${path.basename(file)}`, seconds: Math.round((Date.now() - started) / 1000), costUsd: result.final?.total_cost_usd ?? null };
  }

  return {
    /** Analisa um projeto. Um pedido por projeto de cada vez: o repetido espera o mesmo resultado. */
    async reviewRun(message, config) {
      const id = String(message.projectId || '');
      if (running.has(id)) return running.get(id);
      const task = review(config, message).finally(() => running.delete(id));
      running.set(id, task);
      return task;
    },

    /** Os projetos sendo analisados agora e se há Claude Code neste PC. */
    async reviewRunning(message, config) {
      return { projectIds: [...running.keys()], claude: !!findClaude(config) };
    },
  };
}
