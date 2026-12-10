// O que o host faz no workspace: lê e grava os arquivos da pasta de dados, entrega os PDFs de books/ em blocos e
// roda o Git (pull, commit e push). Tudo fica dentro do workspace configurado; a extensão só grava em <dados>/library.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class HostError extends Error {
  constructor(message, code = 'ERROR') {
    super(message);
    this.code = code;
  }
}

export const VERSION = 1;
const DEFAULTS = { dataDir: 'docs/estudoteca', booksDir: 'books', reposDir: 'Projetos', branch: '', commitMessage: 'estudoteca: sincroniza estudos', includeTexts: true };
const LIBRARY = 'library/';
const LIST_PAGE = 3000;
// As respostas precisam caber em 1 MB já em JSON: os limites abaixo deixam folga para o escape.
const READ_BUDGET_BYTES = 600 * 1024;
const CHUNK_CHARS = 150_000;
// Múltiplo de 3: os blocos em base64 podem ser concatenados sem preenchimento no meio.
const BOOK_CHUNK_BYTES = 510 * 1024;

const posix = (value) => String(value ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
const unix = (text) => text.replace(/\r\n/g, '\n');

/** Caminho relativo dentro de base, já absoluto. Recusa caminho absoluto e saída da pasta (..). */
export function inside(base, relative) {
  const clean = posix(relative);
  const target = path.resolve(base, clean);
  if (!clean || path.isAbsolute(clean) || /^[a-z]:/i.test(clean) || (target !== base && !target.startsWith(base + path.sep))) {
    throw new HostError(`Caminho fora da pasta permitida: ${relative}`, 'INVALID');
  }
  return target;
}

/** Um caminho dentro da pasta de dados, relativo ao workspace ("." é a raiz do workspace: os dados num repositório só deles). */
export const underData = (config, relative) => (config.dataDir === '.' ? relative : `${config.dataDir}/${relative}`);

/**
 * A pasta dos clones dos projetos e a base dos caminhos que o repoScan devolve: reposDir relativo ao workspace ou um
 * caminho absoluto (com os dados num repositório só deles, os clones ficam fora dele).
 */
export const reposRoot = (config) => (path.isAbsolute(config.reposDir) ? config.reposDir : inside(config.workspace, config.reposDir));
export const reposBase = (config) => (path.isAbsolute(config.reposDir) ? config.reposDir : config.workspace);

export function normalizeConfig(raw) {
  if (typeof raw?.workspace !== 'string' || !path.isAbsolute(raw.workspace)) throw new HostError('config.json precisa de "workspace" com caminho absoluto: rode o install.ps1.', 'CONFIG');
  const workspace = path.resolve(raw.workspace);
  if (!fs.existsSync(path.join(workspace, '.git'))) throw new HostError(`${workspace} não é um repositório Git.`, 'CONFIG');
  const config = {
    workspace,
    dataDir: posix(raw.dataDir) || DEFAULTS.dataDir,
    booksDir: posix(raw.booksDir) || DEFAULTS.booksDir,
    reposDir: typeof raw.reposDir === 'string' && path.isAbsolute(raw.reposDir) ? path.resolve(raw.reposDir) : posix(raw.reposDir) || DEFAULTS.reposDir,
    branch: String(raw.branch ?? DEFAULTS.branch).trim(),
    commitMessage: String(raw.commitMessage || DEFAULTS.commitMessage).trim().slice(0, 200),
    includeTexts: raw.includeTexts !== false,
    gitExe: typeof raw.gitExe === 'string' && path.isAbsolute(raw.gitExe) ? raw.gitExe : 'git',
    // Opcional: o executável do Claude Code, para as aulas (sem ele, o host procura sozinho).
    claudeExe: typeof raw.claudeExe === 'string' && path.isAbsolute(raw.claudeExe) ? raw.claudeExe : '',
  };
  inside(workspace, config.dataDir);
  inside(workspace, config.booksDir);
  if (!path.isAbsolute(config.reposDir)) inside(workspace, config.reposDir);
  return config;
}

/** Roda o Git em cwd e resolve com { code, stdout, stderr }. Rejeita se o comando falhar, a não ser com allowFail. */
export function runGit(config, cwd, args, { allowFail = false, timeout = 180_000, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const options = { cwd, windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...env } };
    execFile(config.gitExe, ['-c', 'core.quotepath=false', ...args], options, (error, stdout, stderr) => {
      const result = { code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout.trim(), stderr: stderr.trim() };
      if (error?.code === 'ENOENT') reject(new HostError('Não achei o Git: rode o install.ps1 de novo.', 'CONFIG'));
      else if (result.code && !allowFail) reject(new HostError(`git ${args[0]} falhou: ${result.stderr || result.stdout || error.message}`, 'GIT'));
      else resolve(result);
    });
  });
}

export function createWorkspace(config, { saveConfig = () => {} } = {}) {
  const dataRoot = inside(config.workspace, config.dataDir);
  const booksRoot = inside(config.workspace, config.booksDir);

  const git = (args, options) => runGit(config, config.workspace, args, options);
  const gitText = async (args) => (await git(args, { allowFail: true })).stdout;

  async function repoState() {
    const upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFail: true });
    return {
      branch: await gitText(['symbolic-ref', '--short', '-q', 'HEAD']),
      upstream: upstream.code ? '' : upstream.stdout,
      merging: (await git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true })).code === 0,
    };
  }

  /** Antes de mexer no histórico: a branch é a configurada e não há merge pela metade. */
  async function guard() {
    const state = await repoState();
    if (!state.branch) throw new HostError('O workspace não está em nenhuma branch (HEAD destacado).', 'BRANCH');
    if (config.branch && state.branch !== config.branch) {
      throw new HostError(`O workspace está na branch "${state.branch}", mas a sincronização está configurada para "${config.branch}".`, 'BRANCH');
    }
    if (state.merging) throw new HostError('Há um merge em andamento no workspace. Conclua ou cancele (git merge --abort) e tente de novo.', 'MERGING');
    return state;
  }

  function walk(dir, prefix, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      // Com os dados na raiz do workspace, a pasta dos livros fica dentro deles: os PDFs não são dados da biblioteca.
      if (entry.isDirectory() && path.join(dir, entry.name) === booksRoot) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), relative, out);
      else if (entry.isFile()) out.push(relative);
    }
    return out;
  }
  const readText = (relative) => unix(fs.readFileSync(inside(dataRoot, relative), 'utf8').replace(/^\uFEFF/, ''));
  const libraryPath = (relative) => {
    const clean = posix(relative);
    // Além da biblioteca, o que é deste aparelho no plano: as respostas das perguntas do dia e a atividade dos projetos.
    const answers = /^plano\/(?:respostas|projetos)\/[\w-]+\.json$/.test(clean);
    if (!answers && (!clean.startsWith(LIBRARY) || !clean.endsWith('.json'))) throw new HostError(`A extensão só grava JSON em ${underData(config, 'library')}: ${relative}`, 'INVALID');
    return inside(dataRoot, clean);
  };

  return {
    async ping() {
      return { version: VERSION, config: { ...config, booksPath: booksRoot, dataPath: dataRoot } };
    },

    /** Muda as opções de sincronização. As pastas continuam dentro do workspace; o caminho dele só muda no install.ps1. */
    async configure({ options = {} }) {
      const next = normalizeConfig({ ...config, ...Object.fromEntries(Object.entries(options).filter(([key]) => key in DEFAULTS)) });
      saveConfig(next);
      return { config: next };
    },

    async status({ fetch = false }) {
      const state = await repoState();
      let fetchError = '';
      if (fetch && state.upstream) fetchError = (await git(['fetch', '--quiet'], { allowFail: true })).stderr;
      const [behind = 0, ahead = 0] = state.upstream ? (await gitText(['rev-list', '--left-right', '--count', '@{u}...HEAD'])).split(/\s+/).map(Number) : [];
      const pending = (await gitText(['status', '--porcelain', '--untracked-files=all', '--', config.dataDir])).split('\n').filter(Boolean).length;
      const [hash, date, ...subject] = (await gitText(['log', '-1', '--format=%h%x09%cI%x09%s', '--', config.dataDir])).split('\t');
      return { ...state, ahead, behind, pending, fetchError, last: hash ? { hash, date, subject: subject.join('\t') } : null, remote: await gitText(['remote', 'get-url', 'origin']) };
    },

    /**
     * git pull com merge. Conflito só em arquivos da biblioteca é resolvido ficando com a versão de fora: a versão
     * daqui continua na extensão, que mescla as duas e regrava o arquivo. Conflito em qualquer outro lugar cancela o merge.
     */
    async pull() {
      const state = await guard();
      if (!state.upstream) return { pulled: false };
      const before = await gitText(['rev-parse', 'HEAD']);
      const pull = await git(['pull', '--no-rebase', '--no-edit'], { allowFail: true });
      let resolved = 0;
      if (pull.code) {
        const unmerged = (await gitText(['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean);
        if (!unmerged.length) throw new HostError(`O git pull falhou: ${pull.stderr || pull.stdout}`, 'GIT');
        const outside = unmerged.filter((file) => !file.startsWith(underData(config, LIBRARY)));
        if (outside.length) {
          await git(['merge', '--abort'], { allowFail: true });
          throw new HostError(`O pull encontrou conflito fora da biblioteca e foi cancelado. Resolva no Git e tente de novo: ${outside.join(', ')}`, 'CONFLICT');
        }
        for (const file of unmerged) {
          const theirs = (await gitText(['ls-files', '-u', '--', file])).split('\n').some((line) => /^\d+ \w+ 3\t/.test(line));
          if (theirs) {
            await git(['checkout', '--theirs', '--', file]);
            await git(['add', '--', file]);
          } else await git(['rm', '-q', '--', file]);
        }
        await git(['commit', '-q', '--no-edit']);
        resolved = unmerged.length;
      }
      return { pulled: true, changed: before !== (await gitText(['rev-parse', 'HEAD'])), resolved };
    },

    /** Commit só da pasta de dados; o que mais estiver alterado ou preparado no workspace fica como está. */
    async commit({ message }) {
      await guard();
      await git(['add', '-A', '--', config.dataDir]);
      if ((await git(['diff', '--cached', '--quiet', '--', config.dataDir], { allowFail: true })).code === 0) return { committed: false, files: 0 };
      const files = (await gitText(['diff', '--cached', '--name-only', '--', config.dataDir])).split('\n').filter(Boolean).length;
      await git(['commit', '-q', '-m', String(message || config.commitMessage).slice(0, 300), '--', config.dataDir]);
      return { committed: true, files, hash: await gitText(['rev-parse', '--short', 'HEAD']) };
    },

    async push() {
      const state = await guard();
      if (!(await gitText(['remote']))) return { pushed: false };
      const push = await git(state.upstream ? ['push'] : ['push', '-u', 'origin', state.branch], { allowFail: true });
      if (push.code) {
        const rejected = /rejected|fetch first|non-fast-forward/i.test(push.stderr);
        throw new HostError(rejected ? 'O remoto tem commits que ainda não estão aqui: puxe antes de enviar.' : `O git push falhou: ${push.stderr || push.stdout}`, rejected ? 'REJECTED' : 'GIT');
      }
      return { pushed: true };
    },

    /** Arquivos da pasta de dados, em páginas: caminho, tamanho e um hash do texto (sem diferença de fim de linha). */
    async list({ offset = 0 }) {
      const all = fs.existsSync(dataRoot) ? walk(dataRoot, '', []).sort() : [];
      const start = Math.max(0, Number(offset) || 0);
      const files = all.slice(start, start + LIST_PAGE).map((relative) => {
        const text = readText(relative);
        return { path: relative, size: text.length, hash: crypto.createHash('sha1').update(text).digest('hex').slice(0, 16) };
      });
      return { files, next: start + LIST_PAGE < all.length ? start + LIST_PAGE : null };
    },

    /**
     * Lê arquivos de texto até encher a resposta. Devolve os que couberam (files), os que não existem (missing) e,
     * se o primeiro for grande demais para uma resposta, um pedaço dele (partial: peça de novo com offset = next).
     */
    async read({ paths = [], offset = 0 }) {
      const files = [];
      const missing = [];
      let used = 0;
      for (const relative of paths) {
        const absolute = inside(dataRoot, relative);
        if (!fs.existsSync(absolute)) {
          missing.push(relative);
          continue;
        }
        const text = readText(relative);
        const bytes = Buffer.byteLength(JSON.stringify(text));
        if (!files.length && (offset > 0 || bytes > READ_BUDGET_BYTES)) {
          let length = CHUNK_CHARS;
          while (Buffer.byteLength(JSON.stringify(text.slice(offset, offset + length))) > READ_BUDGET_BYTES) length = Math.floor(length / 2);
          return { files, missing, partial: { path: relative, text: text.slice(offset, offset + length), next: offset + length < text.length ? offset + length : null } };
        }
        if (used + bytes > READ_BUDGET_BYTES) break;
        used += bytes;
        files.push({ path: relative, text });
      }
      return { files, missing, partial: null };
    },

    /** Grava e remove arquivos da biblioteca. Arquivo com o mesmo texto não é regravado. */
    async write({ files = [], remove = [] }) {
      let written = 0;
      let removed = 0;
      for (const file of files) {
        const absolute = libraryPath(file.path);
        const text = unix(String(file.text));
        if (fs.existsSync(absolute) && unix(fs.readFileSync(absolute, 'utf8')) === text) continue;
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
        fs.writeFileSync(absolute, text);
        written++;
      }
      for (const relative of remove) {
        const absolute = libraryPath(relative);
        if (!fs.existsSync(absolute)) continue;
        fs.unlinkSync(absolute);
        removed++;
      }
      return { written, removed };
    },

    /** Bloco de um PDF de books/, em base64 (peça o próximo com offset = next). */
    async bookChunk({ file, offset = 0 }) {
      const name = String(file ?? '');
      if (!/^[^\\/]+\.pdf$/i.test(name)) throw new HostError(`Livro inválido: ${name}`, 'INVALID');
      const absolute = inside(booksRoot, name);
      if (!fs.existsSync(absolute)) throw new HostError(`Não achei ${name} em ${config.booksDir}.`, 'NOT_FOUND');
      const { size } = fs.statSync(absolute);
      const start = Math.max(0, Number(offset) || 0);
      const chunk = Buffer.alloc(Math.min(BOOK_CHUNK_BYTES, Math.max(0, size - start)));
      const handle = fs.openSync(absolute, 'r');
      try {
        fs.readSync(handle, chunk, 0, chunk.length, start);
      } finally {
        fs.closeSync(handle);
      }
      return { data: chunk.toString('base64'), size, next: start + chunk.length < size ? start + chunk.length : null };
    },
  };
}
