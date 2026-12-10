// Os repositórios dos projetos neste computador: acha os clones dentro do workspace, clona o que falta, atualiza a
// main/master só com fast-forward e abre a pasta no VS Code. As regras são as das skills workspace-clone-github-projects
// e workspace-update-projects (.github/skills): nenhuma pasta é sobrescrita e trabalho local nunca é descartado.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HostError, inside, reposBase, reposRoot as reposRootOf, runGit } from './workspace.js';

// Pastas de dependências, builds e caches: a varredura não entra nelas.
const SKIPPED = new Set(['.git', 'node_modules', 'vendor', 'bin', 'obj', '.venv', 'venv', '__pycache__', '.next', '.nuxt', 'dist', 'build', 'out', 'target', '.vs', 'coverage', '.cache']);
const GITHUB_REMOTE = /^(?:https?:\/\/(?:[^/@]+@)?github\.com\/|git:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^?#]+?)(?:\.git)?\/?$/i;
const FULL_NAME = /^[A-Za-z0-9-]+\/[\w.-]+$/;
// Um nível só, com nome que o Windows aceita.
const FOLDER_NAME = /^(?!\.)[^\\/:*?"<>|\x00-\x1f]{1,80}(?<![. ])$/;
// Sem pergunta no terminal nem janela de login: sem credencial, o comando falha e a mensagem vai para a tela.
const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
const CLONE_TIMEOUT = 15 * 60_000;

function stat(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}
const isDir = (file) => !!stat(file)?.isDirectory();
const isFile = (file) => !!stat(file)?.isFile();
const lines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const commits = (count) => (count === 1 ? '1 commit' : `${count} commits`);

/** "dono/nome" em minúsculas a partir da URL de um remoto do GitHub; '' para qualquer outra URL. */
export function githubIdentity(url) {
  const match = String(url ?? '').trim().match(GITHUB_REMOTE);
  const segments = match ? match[1].replace(/^\/+|\/+$/g, '').split('/') : [];
  return segments.length === 2 && segments.every((segment) => segment.trim()) ? segments.join('/').toLowerCase() : '';
}

/** Valor de uma linha do config do Git, sem as aspas, os escapes e o comentário (; ou #) do fim. */
function configValue(raw) {
  let value = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === '"') quoted = !quoted;
    else if (char === '\\') value += raw[++i] ?? '';
    else if (!quoted && (char === ';' || char === '#')) break;
    else value += char;
  }
  return value.trim();
}

/** Remotos de um .git/config: [{ name, url }]. Ler o arquivo evita rodar o Git centenas de vezes na varredura. */
export function parseRemotes(text) {
  const remotes = [];
  let remote = null;
  for (const line of String(text).split(/\r?\n/)) {
    const header = line.match(/^\s*\[\s*([\w.-]+)\s*(?:"((?:[^"\\]|\\.)*)")?\s*\]/);
    if (header) {
      // [remote "origin"] ou a forma antiga [remote.origin].
      const [section, ...dotted] = header[1].split('.');
      remote = section.toLowerCase() !== 'remote' ? null : header[2] != null ? header[2].replace(/\\(.)/g, '$1') : dotted.join('.') || null;
      continue;
    }
    const entry = remote != null && line.match(/^\s*url\s*=(.*)$/i);
    if (entry) remotes.push({ name: remote, url: configValue(entry[1]) });
  }
  return remotes;
}

/** Pastas com um diretório .git abaixo de root (a própria root fica de fora). Atalhos e junções não são seguidos. */
export function findRepositories(root) {
  const found = [];
  const pending = [root];
  while (pending.length) {
    const dir = pending.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = path.join(dir, entry.name);
      if (isDir(path.join(child, '.git'))) found.push(child);
      if (!SKIPPED.has(entry.name)) pending.push(child);
    }
  }
  return found.sort();
}

// Um pedido por vez em cada repositório (o host atende os pedidos de repositórios em paralelo).
const locks = new Map();
function exclusive(key, run) {
  const task = (locks.get(key) || Promise.resolve()).then(run);
  const done = task.catch(() => {});
  locks.set(key, done);
  done.then(() => locks.get(key) === done && locks.delete(key));
  return task;
}

/** O primeiro executável que existir: os do PATH antes dos lugares de instalação padrão. */
function locate(fromPath, defaults) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return [...dirs.flatMap(fromPath), ...defaults.filter(Boolean)].find(isFile) || '';
}

// O code.cmd do PATH fica em <instalação>\bin; o editor é o Code.exe da pasta de cima.
const findVsCode = () =>
  locate((dir) => (isFile(path.join(dir, 'code.cmd')) ? [path.join(dir, '..', 'Code.exe')] : []), [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'),
  ]);

/** Abre um programa de janela que continua aberto quando o host termina. */
function launch(file, args) {
  // Variáveis do VS Code ou do Electron herdadas de quem abriu o navegador (ELECTRON_RUN_AS_NODE, por exemplo) fariam o
  // Code.exe rodar como Node em vez de abrir a janela. Mesma regra do sanitizeProcessEnvironment do VS Code.
  const inherited = /^(ELECTRON_.+|VSCODE_(?!(PORTABLE|SHELL_LOGIN|ENV_REPLACE|ENV_APPEND|ENV_PREPEND)).+)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !inherited.test(key)));
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', env });
    child.once('error', (error) => reject(new HostError(`Não deu para abrir ${path.basename(file)}: ${error.message}`)));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

const result = (status, branch = '', detail = '') => ({ status, branch, detail });

/**
 * git fetch e fast-forward da main/master, como a skill workspace-update-projects: a branch só avança se não tiver
 * commits locais; se for a atual, por merge --ff-only (que recusa sobrescrever alterações); senão, por update-ref, sem
 * trocar a branch atual. Status: Atualizado, Em dia, À frente, Divergente, Ignorado ou Falha.
 */
async function fastForward(dir, git) {
  for (const operation of ['rebase-merge', 'rebase-apply']) {
    if (fs.existsSync(path.join(dir, '.git', operation))) return result('Ignorado', '', 'Rebase em andamento.');
  }
  const text = (run) => [run.stdout, run.stderr].filter(Boolean).join(' ').replace(/\s+/g, ' ');

  let remote = '';
  for (const candidate of ['main', 'master']) {
    const configured = await git(['config', '--get', `branch.${candidate}.remote`]);
    if (!configured.code && configured.stdout && configured.stdout !== '.') {
      remote = configured.stdout;
      break;
    }
  }
  if (!remote) {
    const remotes = await git(['remote']);
    if (remotes.code) return result('Falha', '', `git remote: ${text(remotes)}`);
    const names = lines(remotes.stdout);
    if (names.includes('origin')) remote = 'origin';
    else if (names.length === 1) [remote] = names;
    else if (!names.length) return result('Ignorado', '', 'Sem remoto configurado.');
    else return result('Ignorado', '', `Vários remotos e nenhum "origin": ${names.join(', ')}.`);
  }

  const fetched = await git(['fetch', '--quiet', '--prune', remote]);
  if (fetched.code) return result('Falha', '', `git fetch ${remote}: ${text(fetched)}`);

  const remoteHead = await git(['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`]);
  const candidates = !remoteHead.code && remoteHead.stdout === `${remote}/master` ? ['master', 'main'] : ['main', 'master'];
  let branch = '';
  for (const candidate of candidates) {
    if (!(await git(['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${candidate}`])).code) {
      branch = candidate;
      break;
    }
  }
  if (!branch) return result('Ignorado', '', `O remoto "${remote}" não tem main nem master${remoteHead.code ? '' : ` (padrão: ${remoteHead.stdout})`}.`);
  if ((await git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])).code) {
    return result('Ignorado', branch, `Sem branch local "${branch}"; só ${remote}/${branch} foi buscada.`);
  }

  const counts = await git(['rev-list', '--left-right', '--count', `refs/heads/${branch}...refs/remotes/${remote}/${branch}`]);
  if (counts.code) return result('Falha', branch, `git rev-list: ${text(counts)}`);
  const [ahead, behind] = counts.stdout.split(/\s+/).map(Number);
  if (!behind) return ahead ? result('À frente', branch, `${commits(ahead)} ${ahead === 1 ? 'local ainda não enviado' : 'locais ainda não enviados'}.`) : result('Em dia', branch);
  if (ahead) return result('Divergente', branch, `${commits(ahead)} só no local e ${commits(behind)} só no remoto; nada foi alterado.`);

  const incoming = `${commits(behind)} de ${remote}/${branch}`;
  const current = await git(['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!current.code && current.stdout === branch) {
    const merged = await git(['merge', '--ff-only', '--quiet', `refs/remotes/${remote}/${branch}`]);
    if (merged.code) return result('Falha', branch, `Fast-forward recusado: ${text(merged)}`);
    return result('Atualizado', branch, `${incoming}.`);
  }
  // Fora de uso, a branch avança sem trocar a branch atual nem tocar nos arquivos.
  if (lines((await git(['worktree', 'list', '--porcelain'])).stdout).includes(`branch refs/heads/${branch}`)) {
    return result('Ignorado', branch, `"${branch}" está em uso em outra worktree.`);
  }
  const before = (await git(['rev-parse', `refs/heads/${branch}`])).stdout;
  const after = (await git(['rev-parse', `refs/remotes/${remote}/${branch}`])).stdout;
  const moved = await git(['update-ref', '-m', `estudoteca: fast-forward para ${remote}/${branch}`, `refs/heads/${branch}`, after, before]);
  if (moved.code) return result('Falha', branch, `git update-ref: ${text(moved)}`);
  return result('Atualizado', branch, `${incoming}; branch atual ${current.code ? 'HEAD destacado' : `"${current.stdout}"`} mantida.`);
}

export function createRepos(config) {
  const reposRoot = reposRootOf(config);
  // Os caminhos do repoScan são relativos a esta base: o workspace ou, com reposDir absoluto, a pasta dos clones.
  const base = reposBase(config);
  const git = (cwd) => (args, options = {}) => runGit(config, cwd, args, { allowFail: true, env: QUIET, ...options });
  const relative = (dir) => path.relative(base, dir).split(path.sep).join('/') || '.';
  const isUnder = (dir) => dir === base || dir.startsWith(base + path.sep);

  /** Os clones do workspace por "dono/nome" do GitHub, contando a raiz. Um clone com dois remotos do GitHub vale para os dois. */
  function scan() {
    const repos = new Map();
    for (const dir of new Set([...(isUnder(config.workspace) ? [config.workspace] : []), ...findRepositories(base)])) {
      let text;
      try {
        text = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8');
      } catch {
        continue;
      }
      for (const id of new Set(parseRemotes(text).map((remote) => githubIdentity(remote.url)).filter(Boolean))) {
        const known = repos.get(id);
        if (known) known.count++;
        else repos.set(id, { id, path: relative(dir), count: 1 });
      }
    }
    return repos;
  }

  /** Onde dá para clonar: as pastas de primeiro nível da pasta dos repositórios que não são, elas mesmas, repositórios. */
  function folders() {
    let entries = [];
    try {
      entries = fs.readdirSync(reposRoot, { withFileTypes: true });
    } catch {
      return [];
    }
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED.has(entry.name) && !fs.existsSync(path.join(reposRoot, entry.name, '.git')))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  /** A pasta de um clone a partir do caminho relativo que o repoScan devolveu ("." é o próprio workspace). */
  function repoDir(where) {
    const dir = where === '.' ? base : inside(base, where);
    if (!isDir(path.join(dir, '.git'))) throw new HostError(`${where} não é um repositório Git.`, 'INVALID');
    return dir;
  }

  return {
    async repoScan() {
      // data: o clone do repositório de dados, que é atualizado pelo Sincronizar.
      return { workspace: base, reposDir: config.reposDir, folders: folders(), repos: [...scan().values()], data: isUnder(config.workspace) ? relative(config.workspace) : '' };
    },

    /** Branch, arquivos alterados e commits a enviar ou a receber (pelo último fetch). Não acessa a rede. */
    async repoStatus({ path: where }) {
      const run = git(repoDir(where));
      const status = await run(['status', '--porcelain=v2', '--branch']);
      if (status.code) throw new HostError(`git status falhou: ${status.stderr || status.stdout}`, 'GIT');
      const branch = {};
      let changes = 0;
      for (const line of status.stdout.split('\n')) {
        const header = line.match(/^# branch\.(\w+) (.*)$/);
        if (header) branch[header[1]] = header[2].trim();
        else if (line.trim()) changes++;
      }
      const [ahead = 0, behind = 0] = (branch.ab?.match(/\d+/g) || []).map(Number);
      const [hash, date, ...subject] = (await run(['log', '-1', '--format=%h%x09%cI%x09%s'])).stdout.split('\t');
      return {
        branch: branch.head && branch.head !== '(detached)' ? branch.head : '',
        upstream: branch.upstream || '',
        ahead,
        behind,
        changes,
        last: hash ? { hash, date, subject: subject.join('\t') } : null,
      };
    },

    /** Clona em <pasta dos repositórios>/<folder>/<nome> se ainda não houver clone; pasta que já existe é preservada. */
    async repoClone({ repo, folder = '' }) {
      const fullName = String(repo ?? '').trim();
      const name = fullName.split('/')[1];
      if (!FULL_NAME.test(fullName) || name === '.' || name === '..') throw new HostError(`Repositório inválido: ${repo}`, 'INVALID');
      const group = String(folder ?? '').trim();
      if (group && !FOLDER_NAME.test(group)) throw new HostError(`Nome de pasta inválido: ${folder}`, 'INVALID');
      const id = fullName.toLowerCase();
      return exclusive(`clone:${id}`, async () => {
        const existing = scan().get(id);
        if (existing) return { path: existing.path, already: true };
        const parent = group ? path.join(reposRoot, group) : reposRoot;
        const target = path.join(parent, name);
        if (fs.existsSync(path.join(parent, '.git'))) throw new HostError(`${relative(parent)} é a raiz de um repositório Git: escolha outra pasta para o clone.`, 'INVALID');
        if (fs.existsSync(target)) throw new HostError(`A pasta ${relative(target)} já existe e não é um clone de ${fullName}: nada foi alterado.`, 'CONFLICT');
        fs.mkdirSync(parent, { recursive: true });
        const cloned = await git(parent)(['clone', '--quiet', `https://github.com/${fullName}.git`, target], { timeout: CLONE_TIMEOUT });
        if (cloned.code) throw new HostError(`Não deu para clonar ${fullName}: ${lines(cloned.stderr || cloned.stdout).join(' ')}`, 'GIT');
        const remotes = parseRemotes(fs.readFileSync(path.join(target, '.git', 'config'), 'utf8'));
        if (!remotes.some((remote) => remote.name === 'origin' && githubIdentity(remote.url) === id)) {
          throw new HostError(`O clone de ${fullName} foi criado em ${relative(target)}, mas o remoto origin não aponta para ele.`, 'GIT');
        }
        return { path: relative(target) };
      });
    },

    async repoUpdate({ path: where }) {
      const dir = repoDir(where);
      if (dir === config.workspace) throw new HostError('O próprio workspace é atualizado pelo botão Sincronizar.', 'INVALID');
      return exclusive(dir, () => fastForward(dir, git(dir)));
    },

    async repoOpen({ path: where }) {
      const dir = repoDir(where);
      const editor = findVsCode();
      if (!editor) throw new HostError('Não achei o VS Code neste computador (nem o comando code no PATH).', 'NOT_FOUND');
      await launch(editor, [dir]);
      return { opened: dir };
    },
  };
}
