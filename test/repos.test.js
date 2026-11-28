import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { createRepos, githubIdentity, parseRemotes } from '../host/repos.js';
import { normalizeConfig } from '../host/workspace.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudoteca-repos-'));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function repo(dir, remote) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  if (remote) git(dir, 'remote', 'add', 'origin', remote);
  return dir;
}
function commit(dir, file, text, message = `muda ${file}`) {
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}
const push = (dir) => git(dir, 'push', '-q');
/** Clone com autor e sem conversão de fim de linha (senão o Windows acusa arquivos alterados que ninguém mexeu). */
function clone(remote, dir) {
  git(root, 'clone', '-q', '-c', 'core.autocrlf=false', remote, dir);
  git(dir, 'config', 'user.name', path.basename(dir));
  git(dir, 'config', 'user.email', 'teste@example.com');
  return dir;
}

/** Um remoto (repositório bare), uma máquina que publica nele e o clone dentro do workspace. */
function remoteAndClone(ws, name, { branch = 'main' } = {}) {
  const remote = path.join(root, 'remotos', `${name}.git`);
  fs.mkdirSync(path.dirname(remote), { recursive: true });
  git(root, 'init', '-q', '--bare', '-b', branch, remote);
  const seed = clone(remote, path.join(root, 'outra-maquina', name));
  git(seed, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`);
  commit(seed, 'README.md', 'início\n', 'início');
  git(seed, 'push', '-q', '-u', 'origin', branch);
  return { seed, clone: clone(remote, path.join(ws, 'Projetos', 'Cat', name)), where: `Projetos/Cat/${name}` };
}

test('identidade do GitHub a partir da URL do remoto, como na skill de clonar', () => {
  const cases = {
    'https://github.com/Dono/Repo.git': 'dono/repo',
    'https://github.com/Dono/Repo': 'dono/repo',
    'https://github.com/Dono/Repo/': 'dono/repo',
    'https://token@github.com/Dono/Repo.git': 'dono/repo',
    'git@github.com:Dono/Repo.git': 'dono/repo',
    'ssh://git@github.com/Dono/Repo.git': 'dono/repo',
    'git://github.com/Dono/Repo.git': 'dono/repo',
    '  https://github.com/Dono/Repo.git  ': 'dono/repo',
    'https://github.com/Dono/Repo/tree/main': '',
    'https://github.com/Dono': '',
    'https://gitlab.com/Dono/Repo.git': '',
    'https://github.com.exemplo.com/Dono/Repo.git': '',
    '': '',
  };
  for (const [url, id] of Object.entries(cases)) assert.equal(githubIdentity(url), id, url);
});

test('remotos lidos direto do .git/config', () => {
  const text = [
    '[core]',
    '\turl = nao/e/remoto',
    '[remote "origin"]',
    '\turl = https://github.com/Dono/Repo.git',
    '\tfetch = +refs/heads/*:refs/remotes/origin/*',
    '[branch "main"]',
    '\tremote = origin',
    '[remote "espelho"]',
    '\tURL = "git@github.com:Dono/Espelho.git" ; comentário',
    '\turl = https://gitlab.com/Dono/Repo.git # outro',
    '[remote.antigo]',
    '\turl=https://github.com/Dono/Antigo',
  ].join('\r\n');
  assert.deepEqual(parseRemotes(text), [
    { name: 'origin', url: 'https://github.com/Dono/Repo.git' },
    { name: 'espelho', url: 'git@github.com:Dono/Espelho.git' },
    { name: 'espelho', url: 'https://gitlab.com/Dono/Repo.git' },
    { name: 'antigo', url: 'https://github.com/Dono/Antigo' },
  ]);
});

test('varredura: clones do GitHub no workspace (com a raiz), sem entrar em dependências, e as pastas para clonar', async () => {
  const ws = repo(path.join(root, 'ws-varredura'), 'https://github.com/Dono/Workspace.git');
  repo(path.join(ws, 'Projetos', 'Cat-A', 'alpha'), 'git@github.com:Dono/Alpha.git');
  repo(path.join(ws, 'Projetos', 'Cat-A', 'alpha', 'node_modules', 'dep'), 'https://github.com/outro/dep.git');
  repo(path.join(ws, 'Projetos', 'Cat-A', 'gamma'), 'https://gitlab.com/Dono/Gamma.git');
  repo(path.join(ws, 'Projetos', 'Repo-Cat'), 'https://github.com/Dono/RepoCat');
  fs.mkdirSync(path.join(ws, 'Projetos', 'Cat-B'));
  repo(path.join(ws, 'outros', 'alpha-copia'), 'https://github.com/dono/alpha.git');

  const scan = await createRepos(normalizeConfig({ workspace: ws })).repoScan();
  assert.equal(scan.workspace, ws);
  assert.equal(scan.reposDir, 'Projetos');
  // Repo-Cat é um repositório: clonar dentro dele criaria um repositório aninhado.
  assert.deepEqual(scan.folders, ['Cat-A', 'Cat-B']);
  assert.deepEqual(
    scan.repos.sort((a, b) => a.id.localeCompare(b.id)),
    [
      { id: 'dono/alpha', path: 'Projetos/Cat-A/alpha', count: 2 },
      { id: 'dono/repocat', path: 'Projetos/Repo-Cat', count: 1 },
      { id: 'dono/workspace', path: '.', count: 1 },
    ],
  );
  assert.throws(() => normalizeConfig({ workspace: ws, reposDir: '../fora' }), { code: 'INVALID' });
});

test('atualizar: fast-forward da main só sem trabalho local, como na skill de atualizar', async () => {
  const ws = repo(path.join(root, 'ws-atualizar'));
  const repos = createRepos(normalizeConfig({ workspace: ws }));

  const a = remoteAndClone(ws, 'principal');
  assert.deepEqual(await repos.repoUpdate({ path: a.where }), { status: 'Em dia', branch: 'main', detail: '' });
  commit(a.seed, 'novo.txt', 'x\n');
  push(a.seed);
  assert.deepEqual(await repos.repoUpdate({ path: a.where }), { status: 'Atualizado', branch: 'main', detail: '1 commit de origin/main.' });
  assert.equal(git(a.clone, 'rev-parse', 'HEAD'), git(a.seed, 'rev-parse', 'HEAD'));
  assert.ok(fs.existsSync(path.join(a.clone, 'novo.txt')));

  commit(a.clone, 'local.txt', 'y\n');
  assert.deepEqual(await repos.repoUpdate({ path: a.where }), { status: 'À frente', branch: 'main', detail: '1 commit local ainda não enviado.' });
  commit(a.seed, 'remoto.txt', 'z\n');
  push(a.seed);
  const head = git(a.clone, 'rev-parse', 'HEAD');
  assert.deepEqual(await repos.repoUpdate({ path: a.where }), { status: 'Divergente', branch: 'main', detail: '1 commit só no local e 1 commit só no remoto; nada foi alterado.' });
  assert.equal(git(a.clone, 'rev-parse', 'HEAD'), head);

  // Em outra branch: a main avança por update-ref, sem trocar a branch nem mexer nos arquivos.
  const b = remoteAndClone(ws, 'outra-branch');
  git(b.clone, 'checkout', '-q', '-b', 'feature');
  commit(b.seed, 'novo.txt', 'x\n');
  commit(b.seed, 'outro.txt', 'x\n');
  push(b.seed);
  assert.deepEqual(await repos.repoUpdate({ path: b.where }), { status: 'Atualizado', branch: 'main', detail: '2 commits de origin/main; branch atual "feature" mantida.' });
  assert.equal(git(b.clone, 'rev-parse', 'main'), git(b.seed, 'rev-parse', 'HEAD'));
  assert.equal(git(b.clone, 'symbolic-ref', '--short', 'HEAD'), 'feature');
  assert.equal(fs.existsSync(path.join(b.clone, 'novo.txt')), false);

  // Alteração local num arquivo que veio mudado: o merge --ff-only recusa e a alteração fica.
  const c = remoteAndClone(ws, 'alterado');
  fs.writeFileSync(path.join(c.clone, 'README.md'), 'mudança local\n');
  commit(c.seed, 'README.md', 'mudança remota\n');
  push(c.seed);
  const refused = await repos.repoUpdate({ path: c.where });
  assert.equal(refused.status, 'Falha');
  assert.match(refused.detail, /^Fast-forward recusado: .*local changes/);
  assert.equal(fs.readFileSync(path.join(c.clone, 'README.md'), 'utf8'), 'mudança local\n');
});

test('atualizar: o que é ignorado e o que é recusado', async () => {
  const ws = repo(path.join(root, 'ws-ignorar'));
  const repos = createRepos(normalizeConfig({ workspace: ws }));

  const rebase = remoteAndClone(ws, 'rebase');
  fs.mkdirSync(path.join(rebase.clone, '.git', 'rebase-merge'));
  assert.deepEqual(await repos.repoUpdate({ path: rebase.where }), { status: 'Ignorado', branch: '', detail: 'Rebase em andamento.' });
  repo(path.join(ws, 'Projetos', 'Cat', 'sem-remoto'));
  assert.deepEqual(await repos.repoUpdate({ path: 'Projetos/Cat/sem-remoto' }), { status: 'Ignorado', branch: '', detail: 'Sem remoto configurado.' });
  const develop = remoteAndClone(ws, 'develop', { branch: 'develop' });
  assert.deepEqual(await repos.repoUpdate({ path: develop.where }), { status: 'Ignorado', branch: '', detail: 'O remoto "origin" não tem main nem master (padrão: origin/develop).' });

  // O workspace é do Sincronizar; fora dele ou sem repositório, nada roda (nem o VS Code abre).
  for (const where of ['.', '../fora', 'Projetos/Cat', '']) {
    await assert.rejects(repos.repoUpdate({ path: where }), { code: 'INVALID' }, where);
  }
  await assert.rejects(repos.repoOpen({ path: 'Projetos/Cat' }), { code: 'INVALID' });
  await assert.rejects(repos.repoOpen({ path: '../fora' }), { code: 'INVALID' });
});

test('estado do clone: branch, alterações e commits a enviar, sem rede', async () => {
  const ws = repo(path.join(root, 'ws-estado'));
  const { clone: dir, where } = remoteAndClone(ws, 'estado');
  commit(dir, 'local.txt', 'y\n', 'commit local');
  fs.writeFileSync(path.join(dir, 'rascunho.txt'), 'z');
  const status = await createRepos(normalizeConfig({ workspace: ws })).repoStatus({ path: where });
  assert.match(status.last.hash, /^[0-9a-f]{7,}$/);
  assert.ok(Date.parse(status.last.date));
  assert.deepEqual({ ...status, last: status.last.subject }, { branch: 'main', upstream: 'origin/main', ahead: 1, behind: 0, changes: 1, last: 'commit local' });
});

test('clonar: valida, preserva o que existe e confere o origin do clone', async () => {
  const ws = repo(path.join(root, 'ws-clonar'));
  fs.mkdirSync(path.join(ws, 'Projetos', 'Cat-A'), { recursive: true });
  repo(path.join(ws, 'Projetos', 'Repo-Cat'), 'https://github.com/Dono/RepoCat.git');
  const repos = createRepos(normalizeConfig({ workspace: ws }));

  for (const bad of ['semdono', 'a/b/c', '../x', 'a/..', 'a/b c', '']) {
    await assert.rejects(repos.repoClone({ repo: bad, folder: 'Cat-A' }), { code: 'INVALID' }, bad);
  }
  for (const bad of ['../fora', 'a/b', '.oculta', 'x:y', 'fim.']) {
    await assert.rejects(repos.repoClone({ repo: 'Dono/Novo', folder: bad }), { code: 'INVALID' }, bad);
  }
  await assert.rejects(repos.repoClone({ repo: 'Dono/Novo', folder: 'Repo-Cat' }), { code: 'INVALID' });
  // Já clonado (o nome não diferencia maiúsculas): devolve o clone que existe.
  assert.deepEqual(await repos.repoClone({ repo: 'dono/repocat', folder: 'Cat-A' }), { path: 'Projetos/Repo-Cat', already: true });
  fs.mkdirSync(path.join(ws, 'Projetos', 'Cat-A', 'Ocupado'));
  await assert.rejects(repos.repoClone({ repo: 'Dono/Ocupado', folder: 'Cat-A' }), { code: 'CONFLICT' });
  assert.deepEqual(fs.readdirSync(path.join(ws, 'Projetos', 'Cat-A', 'Ocupado')), []);

  // Clone de verdade, com https://github.com/ desviado para remotos locais (sem rede).
  const github = path.join(root, 'github');
  const { seed } = remoteAndClone(repo(path.join(root, 'ws-semente')), 'Novo');
  git(root, 'clone', '-q', '--bare', seed, path.join(github, 'Dono', 'Novo.git'));
  const env = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${pathToFileURL(github).href}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/' };
  Object.assign(process.env, env);
  try {
    assert.deepEqual(await repos.repoClone({ repo: 'Dono/Novo', folder: 'Nova' }), { path: 'Projetos/Nova/Novo' });
  } finally {
    for (const key of Object.keys(env)) delete process.env[key];
  }
  const cloned = path.join(ws, 'Projetos', 'Nova', 'Novo');
  assert.equal(git(cloned, 'remote', 'get-url', 'origin'), 'https://github.com/Dono/Novo.git');
  assert.ok(fs.existsSync(path.join(cloned, 'README.md')));
  assert.deepEqual(await repos.repoClone({ repo: 'Dono/Novo', folder: 'Cat-A' }), { path: 'Projetos/Nova/Novo', already: true });
  assert.deepEqual((await repos.repoScan()).folders, ['Cat-A', 'Nova']);
});
