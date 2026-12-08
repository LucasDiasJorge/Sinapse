import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createWorkspace, normalizeConfig } from '../host/workspace.js';
import { raiseWindow, stretchWindow, frameWindow } from '../host/window.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudoteca-host-'));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (clone, relative, text) => {
  const file = path.join(clone, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** Um remoto e dois clones (duas máquinas), cada um com o seu host. */
function machines(name) {
  const remote = path.join(root, `${name}.git`);
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const clone = (label) => {
    const dir = path.join(root, `${name}-${label}`);
    git(root, 'clone', '-q', remote, dir);
    git(dir, 'config', 'user.name', label);
    git(dir, 'config', 'user.email', `${label}@example.com`);
    git(dir, 'config', 'core.autocrlf', 'false');
    return dir;
  };
  const a = clone('a');
  put(a, 'README.md', 'workspace\n');
  put(a, 'books/livro.pdf', Buffer.from(Array.from({ length: 1_200_000 }, (_, index) => index % 251)));
  git(a, 'add', '-A');
  git(a, 'commit', '-q', '-m', 'início');
  git(a, 'push', '-q', '-u', 'origin', 'main');
  const b = clone('b');
  const host = (dir, extra = {}) => createWorkspace(normalizeConfig({ workspace: dir, ...extra }));
  return { a, b, hostA: host(a), hostB: host(b), host };
}

test('arquivos: a extensão só grava JSON na biblioteca, e a leitura devolve tudo em respostas de menos de 1 MB', async () => {
  const { a, hostA } = machines('arquivos');
  const big = `{"texto":"${'ação "citada" '.repeat(160_000)}"}\n`;
  const files = [
    { path: 'library/items/a.json', text: '{"id":"a"}\n' },
    { path: 'library/contents/a.json', text: big },
  ];
  assert.deepEqual(await hostA.write({ files }), { written: 2, removed: 0 });
  // Mesmo texto (ainda que com CRLF): nada é regravado.
  assert.deepEqual(await hostA.write({ files: [{ path: 'library/items/a.json', text: '{"id":"a"}\r\n' }] }), { written: 0, removed: 0 });
  for (const bad of ['../fora.json', 'library/../../fora.json', 'roadmaps/dev/roadmap.json', 'library/nota.md', 'C:/fora.json']) {
    await assert.rejects(hostA.write({ files: [{ path: bad, text: '{}' }] }), { code: 'INVALID' }, bad);
  }
  assert.equal(fs.existsSync(path.join(a, 'docs', 'fora.json')), false);

  const listed = await hostA.list({});
  assert.deepEqual(listed.files.map((file) => file.path), ['library/contents/a.json', 'library/items/a.json']);
  assert.match(listed.files[1].hash, /^[0-9a-f]{16}$/);

  const paths = ['library/items/a.json', 'library/items/nao-existe.json', 'library/contents/a.json'];
  const first = await hostA.read({ paths });
  assert.deepEqual([first.files, first.missing, first.partial], [[files[0]], ['library/items/nao-existe.json'], null]);
  let text = '';
  let offset = 0;
  let parts = 0;
  while (offset != null) {
    const response = await hostA.read({ paths: ['library/contents/a.json'], offset });
    assert.ok(Buffer.byteLength(JSON.stringify(response)) < 1000 * 1024);
    text += response.partial.text;
    offset = response.partial.next;
    parts++;
  }
  assert.ok(parts > 1);
  assert.equal(text, big);
  assert.deepEqual(await hostA.write({ remove: ['library/contents/a.json', 'library/items/sumiu.json'] }), { written: 0, removed: 1 });
});

test('git: o commit leva só a pasta de dados, e o pull da outra máquina traz o que foi enviado', async () => {
  const { a, b, hostA, hostB } = machines('git');
  put(a, 'tools/rascunho.txt', 'trabalho em andamento\n');
  git(a, 'add', 'tools/rascunho.txt');
  await hostA.write({ files: [{ path: 'library/items/x.json', text: '{"id":"x"}\n' }] });
  put(a, 'docs/estudoteca/roadmaps/dev/about.md', 'editado à mão\n');

  assert.deepEqual([(await hostA.status({})).pending, (await hostA.status({})).ahead], [2, 0]);
  const commit = await hostA.commit({ message: 'estudoteca: teste' });
  assert.deepEqual([commit.committed, commit.files], [true, 2]);
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'estudoteca: teste');
  assert.equal(git(a, 'show', '--name-only', '--format=', 'HEAD'), 'docs/estudoteca/library/items/x.json\ndocs/estudoteca/roadmaps/dev/about.md');
  // O que já estava preparado fora da pasta continua preparado, fora do commit.
  assert.equal(git(a, 'status', '--porcelain'), 'A  tools/rascunho.txt');
  assert.deepEqual(await hostA.commit({}), { committed: false, files: 0 });
  assert.deepEqual(await hostA.push(), { pushed: true });

  assert.deepEqual(await hostB.pull(), { pulled: true, changed: true, resolved: 0 });
  assert.equal(fs.readFileSync(path.join(b, 'docs/estudoteca/library/items/x.json'), 'utf8'), '{"id":"x"}\n');
  const status = await hostB.status({ fetch: true });
  assert.deepEqual([status.branch, status.upstream, status.ahead, status.behind, status.pending, status.last.subject], ['main', 'origin/main', 0, 0, 0, 'estudoteca: teste']);
});

test('git: conflito na biblioteca fica com a versão de fora; conflito fora dela cancela o merge', async () => {
  const { a, b, hostA, hostB, host } = machines('conflito');
  const item = 'library/items/x.json';
  const edit = async (machine, text, message) => {
    await machine.write({ files: [{ path: item, text }] });
    await machine.commit({ message });
  };
  await edit(hostA, '{"id":"x","v":1}\n', 'base');
  await hostA.push();
  await hostB.pull();

  await edit(hostA, '{"id":"x","v":"A"}\n', 'de A');
  await hostA.push();
  await edit(hostB, '{"id":"x","v":"B"}\n', 'de B');
  await assert.rejects(hostB.push(), { code: 'REJECTED' });
  assert.deepEqual(await hostB.pull(), { pulled: true, changed: true, resolved: 1 });
  assert.equal(fs.readFileSync(path.join(b, 'docs/estudoteca', item), 'utf8'), '{"id":"x","v":"A"}\n');
  assert.equal((await hostB.status({})).merging, false);
  await hostB.push();
  await hostA.pull();

  put(a, 'README.md', 'de A\n');
  git(a, 'commit', '-q', '-am', 'readme A');
  git(a, 'push', '-q');
  put(b, 'README.md', 'de B\n');
  git(b, 'commit', '-q', '-am', 'readme B');
  await assert.rejects(hostB.pull(), { code: 'CONFLICT', message: /README\.md/ });
  assert.deepEqual([(await hostB.status({})).merging, fs.readFileSync(path.join(b, 'README.md'), 'utf8')], [false, 'de B\n']);

  await assert.rejects(host(b, { branch: 'estudos' }).commit({}), { code: 'BRANCH' });
});

test('livros: o PDF de books/ chega inteiro, em blocos, e só de dentro da pasta de livros', async () => {
  const { a, hostA } = machines('livros');
  const parts = [];
  let offset = 0;
  while (offset != null) {
    const chunk = await hostA.bookChunk({ file: 'livro.pdf', offset });
    assert.ok(chunk.data.length < 700 * 1024);
    parts.push(chunk.data);
    offset = chunk.next;
  }
  assert.ok(parts.length > 1);
  // Blocos múltiplos de 3 bytes: o base64 pode ser concatenado direto.
  assert.ok(Buffer.from(parts.join(''), 'base64').equals(fs.readFileSync(path.join(a, 'books', 'livro.pdf'))));
  await assert.rejects(hostA.bookChunk({ file: '../README.md' }), { code: 'INVALID' });
  await assert.rejects(hostA.bookChunk({ file: 'outro.pdf' }), { code: 'NOT_FOUND' });
  assert.throws(() => normalizeConfig({ workspace: a, dataDir: '../fora' }), { code: 'INVALID' });
});

test('trazer janela para a frente: só janelas da Sinapse, com o título passado como argumento (sem montar comando)', async () => {
  const calls = [];
  const run = (file, args, options, done) => {
    calls.push({ file, args });
    done(null, 'raised (on top)\n');
  };
  const result = await raiseWindow({ title: 'Nova anotação · Sinapse' }, { run, platform: 'win32' });
  assert.deepEqual(result, { raised: true, detail: 'raised (on top)' });
  assert.match(calls[0].file, /powershell\.exe$/i);
  assert.deepEqual(calls[0].args.slice(-2), ['-Title', 'Nova anotação · Sinapse']);
  for (const title of ['Gerenciador de Tarefas', 'x · Sinapse & calc.exe', '', 'Nova anotação · Sinapse\n']) {
    assert.throws(() => raiseWindow({ title }, { run, platform: 'win32' }), /janelas da Sinapse/, JSON.stringify(title));
  }
  assert.equal(calls.length, 1);
});

test('esticar a janela do app: só janelas da Sinapse, só um pouco, com o título em base64 (aspas viram argumento seguro)', async () => {
  const calls = [];
  const run = (file, args, options, done) => {
    calls.push({ file, args });
    done(null, 'stretched 1870\n');
  };
  const title = 'Livro "Clean Code" & cia · Sinapse';
  const result = await stretchWindow({ title, width: 2908, height: 1820, to: 1870 }, { run, platform: 'win32' });
  assert.deepEqual(result, { stretched: true, detail: 'stretched 1870' });
  const args = calls[0].args;
  assert.deepEqual(args.slice(args.indexOf('-Action')), ['-Action', 'Stretch', '-Width', '2908', '-Height', '1820', '-To', '1870', '-TitleBase64', Buffer.from(title).toString('base64')]);
  assert.throws(() => stretchWindow({ title: 'Gerenciador de Tarefas', width: 2908, height: 1820, to: 1870 }, { run, platform: 'win32' }), /janelas da Sinapse/);
  for (const size of [{ width: 2908, height: 1820, to: 1820 }, { width: 2908, height: 1820, to: 3000 }, { width: 0, height: 1820, to: 1870 }, { width: 2908, height: 18.5, to: 60 }]) {
    assert.throws(() => stretchWindow({ title, ...size }, { run, platform: 'win32' }), /Tamanho de janela inválido/, JSON.stringify(size));
  }
  assert.equal(calls.length, 1);
  assert.deepEqual(await stretchWindow({ title, width: 2908, height: 1820, to: 1870 }, { run, platform: 'linux' }), { stretched: false, detail: 'só no Windows' });
});

test('moldura da janela do app: encaixada ou solta, só janelas da Sinapse', async () => {
  const calls = [];
  const run = (file, args, options, done) => {
    calls.push(args);
    done(null, 'framed\n');
  };
  const title = 'Painel · Sinapse';
  assert.deepEqual(await frameWindow({ title, width: 2576, height: 1119, docked: true }, { run, platform: 'win32' }), { framed: true, detail: 'framed' });
  await frameWindow({ title, width: 2576, height: 1119, docked: false }, { run, platform: 'win32' });
  assert.deepEqual(calls.map((args) => args.slice(args.indexOf('-Action'), -2)), [
    ['-Action', 'Frame', '-Width', '2576', '-Height', '1119', '-Docked', '1'],
    ['-Action', 'Frame', '-Width', '2576', '-Height', '1119', '-Docked', '0'],
  ]);
  assert.throws(() => frameWindow({ title: 'Explorador de Arquivos', width: 2576, height: 1119, docked: true }, { run, platform: 'win32' }), /janelas da Sinapse/);
  assert.throws(() => frameWindow({ title, width: 2576, height: 1119, docked: 'sim' }, { run, platform: 'win32' }), /encaixada/);
  assert.equal(calls.length, 2);
});
test('repositório só de dados: dataDir "." usa a raiz, e os clones podem ficar numa pasta fora dele', async () => {
  const { a, b, host } = machines('so-dados');
  const hostA = host(a, { dataDir: '.' });
  const hostB = host(b, { dataDir: '.' });
  await hostA.write({ files: [{ path: 'library/items/x.json', text: '{"id":"x"}\n' }] });
  assert.equal(fs.readFileSync(path.join(a, 'library', 'items', 'x.json'), 'utf8'), '{"id":"x"}\n');
  assert.equal((await hostA.status({})).pending, 1);
  assert.equal((await hostA.commit({ message: 'estudoteca: raiz' })).committed, true);
  assert.deepEqual(await hostA.push(), { pushed: true });
  assert.deepEqual(await hostB.pull(), { pulled: true, changed: true, resolved: 0 });
  assert.equal(fs.readFileSync(path.join(b, 'library', 'items', 'x.json'), 'utf8'), '{"id":"x"}\n');
  await assert.rejects(hostA.write({ files: [{ path: 'README.json', text: '{}' }] }), { code: 'INVALID' });
  // Os livros (books/, na raiz junto com os dados) não entram na lista dos dados.
  assert.ok((await hostA.list({})).files.every((file) => !file.path.startsWith('books/')));

  const clones = path.join(root, 'clones-fora');
  fs.mkdirSync(path.join(clones, 'Ferramentas', 'app', '.git'), { recursive: true });
  fs.writeFileSync(path.join(clones, 'Ferramentas', 'app', '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/dono/app.git\n');
  const config = normalizeConfig({ workspace: a, dataDir: '.', reposDir: clones });
  assert.equal(config.reposDir, clones);
  const { createRepos } = await import('../host/repos.js');
  const scan = await createRepos(config).repoScan();
  assert.equal(scan.workspace, clones);
  assert.deepEqual(scan.folders, ['Ferramentas']);
  assert.deepEqual(scan.repos.map((r) => [r.id, r.path]), [['dono/app', 'Ferramentas/app']]);
});
