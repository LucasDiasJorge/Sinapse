import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blobSha, connectRepo, createRemote, getLink, openRemote, parseRepoLink, tokenUrl } from '../extension/lib/github-workspace.js';

const TOKEN = 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz';

/** Um GitHub de mentira: guarda os commits de um repositório e responde às rotas que a sincronização usa. */
async function fakeGitHub(files, { empty = false, readOnly = false } = {}) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  let count = 0;
  const id = (kind) => `${kind}${String(++count).padStart(8, '0')}`;
  const addTree = async (texts) => {
    const entries = new Map();
    for (const [path, text] of Object.entries(texts)) {
      const sha = await blobSha(text);
      blobs.set(sha, text);
      entries.set(path, sha);
    }
    const sha = id('tree');
    trees.set(sha, entries);
    return sha;
  };
  const gh = { head: null, calls: [], texts: () => Object.fromEntries([...trees.get(commits.get(gh.head).tree)].map(([path, sha]) => [path, blobs.get(sha)])) };
  gh.commit = async (changes) => {
    const sha = id('commit');
    commits.set(sha, { tree: await addTree({ ...(gh.head ? gh.texts() : {}), ...changes }) });
    gh.head = sha;
  };
  if (!empty) await gh.commit(files);

  const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  globalThis.fetch = async (url, { method = 'GET', body, headers } = {}) => {
    const path = url.replace('https://api.github.com', '');
    const data = body ? JSON.parse(body) : null;
    gh.calls.push(`${method} ${path}`);
    assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
    if (path === '/user') return reply(200, { login: 'lucas' });
    if (path === '/graphql') {
      const fields = Object.entries(data.variables).filter(([key]) => /^o\d+$/.test(key));
      return reply(200, { data: { repository: Object.fromEntries(fields.map(([key, sha]) => [key.replace('o', 'f'), { text: blobs.get(sha), isTruncated: blobs.get(sha).includes('cortado') }])) } });
    }
    const route = path.replace('/repos/lucas/dados', '');
    if (route === path) return reply(404, { message: 'Not Found' });
    if (route === '') return reply(200, { full_name: 'lucas/dados', default_branch: 'main', private: true, permissions: { push: true } });
    if (method === 'PUT' && route.startsWith('/contents/')) return await gh.commit({ [route.slice(10)]: atob(data.content) }), reply(201, {});
    if (!gh.head) return reply(409, { message: 'Git Repository is empty.' });
    if (readOnly && method !== 'GET') return reply(403, { message: 'Resource not accessible by personal access token' });
    if (route === '/git/ref/heads/main') return reply(200, { object: { sha: gh.head } });
    if (method === 'POST' && route === '/git/blobs') return reply(201, { sha: 'x' });
    if (method === 'POST' && route === '/git/trees') {
      const texts = Object.fromEntries([...trees.get(data.base_tree)].map(([name, sha]) => [name, blobs.get(sha)]));
      for (const entry of data.tree) {
        if (entry.sha === null) delete texts[entry.path];
        else texts[entry.path] = entry.content;
      }
      return reply(201, { sha: await addTree(texts) });
    }
    if (method === 'POST' && route === '/git/commits') {
      const sha = id('commit');
      commits.set(sha, { tree: data.tree, parent: data.parents[0] });
      return reply(201, { sha });
    }
    if (method === 'PATCH' && route === '/git/refs/heads/main') {
      assert.equal(data.force, false);
      if (commits.get(data.sha).parent !== gh.head) return reply(422, { message: 'Update is not a fast forward' });
      gh.head = data.sha;
      return reply(200, {});
    }
    const [, kind, sha] = /^\/git\/(commits|trees|blobs)\/(\w+)/.exec(route) ?? [];
    if (kind === 'commits') return reply(200, { tree: { sha: commits.get(sha).tree } });
    if (kind === 'trees') return reply(200, { truncated: false, tree: [...trees.get(sha)].map(([name, blob]) => ({ path: name, type: 'blob', sha: blob, size: blobs.get(blob).length })) });
    if (kind === 'blobs') return reply(200, blobs.get(sha));
    return reply(404, { message: 'Not Found' });
  };
  return gh;
}

function fakeStorage(data = {}) {
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: data[key] }),
        set: async (values) => void Object.assign(data, values),
        remove: async (key) => void delete data[key],
      },
    },
  };
  return data;
}

const remote = () => createRemote({ owner: 'lucas', repo: 'dados', branch: 'main', token: TOKEN });

test('o link do repositório vale em qualquer formato que o GitHub mostra', () => {
  const main = { owner: 'LucasDiasJorge', repo: 'sinapse-dados', branch: '' };
  for (const link of [
    'https://github.com/LucasDiasJorge/sinapse-dados',
    '  https://github.com/LucasDiasJorge/sinapse-dados.git ',
    'http://www.github.com/LucasDiasJorge/sinapse-dados/',
    'github.com/LucasDiasJorge/sinapse-dados?tab=readme',
    'https://github.com/LucasDiasJorge/sinapse-dados/pulls',
    'git@github.com:LucasDiasJorge/sinapse-dados.git',
    'ssh://git@github.com/LucasDiasJorge/sinapse-dados.git',
    'LucasDiasJorge/sinapse-dados',
  ]) assert.deepEqual(parseRepoLink(link), main, link);
  assert.deepEqual(parseRepoLink('https://github.com/a/b.c/tree/feat/x'), { owner: 'a', repo: 'b.c', branch: 'feat/x' });
  for (const bad of ['', 'sinapse-dados', 'https://gitlab.com/a/b', 'https://github.com/a', 'a/..', 'javascript:alert(1)', 'a/b c', 'a/b/tree/%', 'a/b/tree/%zz']) assert.equal(parseRepoLink(bad), null, bad);
});

test('o link de criar o token já leva o dono e a permissão de gravar', () => {
  const url = new URL(tokenUrl('lucas'));
  assert.equal(url.origin + url.pathname, 'https://github.com/settings/personal-access-tokens/new');
  assert.deepEqual([url.searchParams.get('target_name'), url.searchParams.get('contents')], ['lucas', 'write']);
  assert.ok(url.searchParams.get('name').length <= 40);
});

test('o hash de um texto é o do Git', async () => {
  assert.equal(await blobSha(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  assert.equal(await blobSha('ação\n'), 'bdfaf42a180656bf7b6569e93d56580087d2b697');
});

test('lista e lê o repositório como o host: sem os livros e os ocultos, com os textos normalizados', async () => {
  await fakeGitHub({ 'library/meta.json': '﻿{\r\n}\r\n', 'books/a.pdf': '%PDF', '.gitignore': 'x', 'aulas/dados/a.json': 'texto cortado', 'library/contents/g.json': 'g'.repeat(500_000) });
  const io = remote();
  const { files, next } = await io.call('list');
  assert.deepEqual(files.map((file) => file.path).sort(), ['aulas/dados/a.json', 'library/contents/g.json', 'library/meta.json']);
  assert.equal(next, null);
  const read = await io.call('read', { paths: ['library/meta.json', 'aulas/dados/a.json', 'library/contents/g.json', 'sumiu.json'] });
  const texts = Object.fromEntries(read.files.map((file) => [file.path, file.text]));
  assert.equal(texts['library/meta.json'], '{\n}\n');
  assert.equal(texts['aulas/dados/a.json'], 'texto cortado', 'cortado pela GraphQL: lido inteiro pela REST');
  assert.equal(texts['library/contents/g.json'].length, 500_000);
  assert.deepEqual(read.missing, ['sumiu.json']);
  assert.equal(await (await io.book('a.pdf')).text(), '%PDF');
  await assert.rejects(io.call('lessonCreate'), { code: 'NOT_INSTALLED' });
});

test('grava num commit só o que mudou, e a lista seguinte já é a do commit enviado', async () => {
  const gh = await fakeGitHub({ 'library/items/a.json': '1\n', 'library/items/b.json': '2\n', 'aulas/x/y.json': '{}' });
  const io = remote();
  await io.call('pull');
  const written = await io.call('write', { files: [{ path: 'library/items/a.json', text: '1\n' }, { path: 'library/items/c.json', text: 'três\n' }, { path: 'plano/respostas/desktop-1.json', text: '{}\n' }], remove: ['library/items/b.json', 'library/items/nunca.json'] });
  assert.deepEqual(written, { written: 2, removed: 1 });
  const commit = await io.call('commit', {});
  assert.deepEqual([commit.committed, commit.files], [true, 3]);
  assert.deepEqual(await io.call('push'), { pushed: true });
  assert.deepEqual(gh.texts(), { 'library/items/a.json': '1\n', 'aulas/x/y.json': '{}', 'library/items/c.json': 'três\n', 'plano/respostas/desktop-1.json': '{}\n' });
  const listed = (await io.call('list')).files;
  assert.equal(listed.find((file) => file.path === 'library/items/c.json').hash, await blobSha('três\n'));
  assert.ok(!listed.some((file) => file.path === 'library/items/b.json'));
  // Nada novo: nem commit, nem envio.
  assert.deepEqual(await io.call('commit', {}), { committed: false, files: 0 });
});

test('só grava a biblioteca e as respostas, mesmo que peçam outro caminho', async () => {
  const gh = await fakeGitHub({ 'library/meta.json': '{}' });
  const io = remote();
  for (const path of ['README.md', 'aulas/x/y.json', 'library/../books.json', 'library/a.txt', '.github/workflows/x.json', 'plano/hoje.json']) {
    await assert.rejects(io.call('write', { files: [{ path, text: 'x' }] }), { code: 'INVALID' }, path);
    await assert.rejects(io.call('write', { remove: [path] }), { code: 'INVALID' }, path);
  }
  assert.ok(gh.calls.every((call) => call.startsWith('GET')));
});

test('outro aparelho enviou um commit no meio: o envio é recusado, sem apagar o que ele mandou', async () => {
  const gh = await fakeGitHub({ 'library/items/a.json': '1\n' });
  const io = remote();
  await io.call('pull');
  await gh.commit({ 'library/items/celular.json': 'novo\n' });
  await io.call('write', { files: [{ path: 'library/items/a.json', text: '2\n' }] });
  await io.call('commit', {});
  await assert.rejects(io.call('push'), { code: 'REJECTED' });
  assert.deepEqual(gh.texts(), { 'library/items/a.json': '1\n', 'library/items/celular.json': 'novo\n' });
});

test('conectar: um link e um token bastam, e o mesmo token vira o login do GitHub', async () => {
  const data = fakeStorage();
  await fakeGitHub({ 'library/meta.json': '{}' });
  const { link, empty, changed } = await connectRepo({ link: 'https://github.com/lucas/dados', token: ` ${TOKEN} ` });
  assert.deepEqual([link.owner, link.repo, link.branch, link.public, empty, changed], ['lucas', 'dados', 'main', false, false, true]);
  assert.match(link.device, /^desktop-[0-9a-f]{6}$/);
  assert.equal(data['github:auth'].token, TOKEN);
  assert.deepEqual(await getLink(), link);
  assert.equal((await openRemote()).device, link.device);
  // De novo, sem digitar o token: vale o que está guardado, e o aparelho continua o mesmo.
  const again = await connectRepo({ link: 'lucas/dados' });
  assert.deepEqual([again.link.device, again.link.token, again.changed], [link.device, TOKEN, false]);
});

test('conectar: um repositório vazio ganha o primeiro commit', async () => {
  fakeStorage();
  const gh = await fakeGitHub({}, { empty: true });
  assert.equal((await connectRepo({ link: 'lucas/dados', token: TOKEN })).empty, true);
  assert.deepEqual(Object.keys(gh.texts()), ['README.md']);
});

test('conectar: cada problema tem a sua mensagem, e nada fica guardado', async () => {
  const data = fakeStorage();
  await fakeGitHub({ 'library/meta.json': '{}' });
  await assert.rejects(connectRepo({ link: 'nada', token: TOKEN }), { code: 'LINK' });
  await assert.rejects(connectRepo({ link: 'lucas/dados' }), { code: 'TOKEN' });
  await assert.rejects(connectRepo({ link: 'lucas/outro', token: TOKEN }), { code: 'NOT_FOUND' });
  await fakeGitHub({ 'library/meta.json': '{}' }, { readOnly: true });
  await assert.rejects(connectRepo({ link: 'lucas/dados', token: TOKEN }), { code: 'PERMISSION', message: /Contents: Read and write/ });
  await fakeGitHub({ 'extension/manifest.json': '{}', 'README.md': 'x' });
  await assert.rejects(connectRepo({ link: 'lucas/dados', token: TOKEN }), { code: 'NOT_DATA' });
  assert.deepEqual(data, {});
  assert.equal(await openRemote(), null);
});

test('sincronizar de ponta a ponta não apaga do repositório o que esta máquina não consegue ler', async () => {
  const gh = await fakeGitHub({
    'library/items/itm_a.json': '{"id":"itm_a","title":"Estudo A","type":"topic","createdAt":5,"updatedAt":5}',
    'library/contents/itm_a.json': '{"content":{"article":{"text":"sem o id"}}}',
    'library/items/itm_ruim.json': '<<<<<<< conflito',
    'library/contents/itm_ruim.json': '{"id":"itm_ruim","content":{"article":{"text":"do estudo ilegível"}}}',
    'library/notes/nte_x.json': '{"id":"nte_x","text":"Fica","createdAt":1,"updatedAt":1}',
  });
  const data = { 'github:workspace': { owner: 'lucas', repo: 'dados', branch: 'main', token: TOKEN, device: 'desktop-1' } };
  fakeStorage(data);
  Object.assign(chrome.storage.local, {
    get: async (keys) => (keys === null ? { ...data } : Object.fromEntries([keys].flat().filter((key) => key in data).map((key) => [key, data[key]]))),
    remove: async (keys) => [keys].flat().forEach((key) => delete data[key]),
  });
  globalThis.window = { dispatchEvent() {} };
  const { sync } = await import('../extension/app/sync.js');
  const { pendingPhonePull, savePull } = await import('../extension/app/project-activity.js');
  const before = gh.texts();
  for (let round = 1; round <= 3; round++) {
    const result = await sync();
    assert.equal(result.removed, 0, `rodada ${round}`);
    assert.deepEqual(result.unreadable.sort(), ['library/contents/itm_a.json', 'library/items/itm_ruim.json'], `rodada ${round}`);
    for (const path of Object.keys(before)) assert.ok(path in gh.texts(), `rodada ${round}: ${path}`);
  }
  assert.equal(data['item:itm_a'].title, 'Estudo A');

  // Consertado no repositório: entra.
  await gh.commit({ 'library/contents/itm_a.json': '{"id":"itm_a","content":{"article":{"text":"agora sim"}}}' });
  await sync();
  assert.equal(data['content:itm_a'].article.text, 'agora sim');

  // Perdido na base daqui, sem ter sido excluído: volta do repositório, em vez de sumir de lá.
  delete data['note:nte_x'];
  await sync();
  assert.equal(data['note:nte_x'].text, 'Fica');

  // O "atualizar todos" do celular chega, e o resultado vai no arquivo deste PC, sem tocar no do celular.
  const asked = Date.now();
  await gh.commit({ 'plano/projetos/android.json': JSON.stringify({ pull: { at: asked } }) });
  await sync({ push: false });
  assert.equal(await pendingPhonePull(), asked);
  await savePull({ at: asked, state: 'done', message: 'Em dia: 2' });
  // A sequência: só os dias com commit, e só os do dono do token.
  data['github:contributions'] = { login: 'lucas', years: { 2026: { days: { '2026-12-09': 3, '2026-12-08': 0 } } } };
  assert.equal(await pendingPhonePull(), 0);
  await sync();
  assert.equal(JSON.parse(gh.texts()['plano/projetos/desktop-1.json']).pull.message, 'Em dia: 2');
  assert.equal(JSON.parse(gh.texts()['plano/projetos/android.json']).pull.at, asked);
  assert.deepEqual(JSON.parse(gh.texts()['plano/projetos/desktop-1.json']).contributions, { '2026-12-09': 3 });

  // Excluído aqui: a lápide fica e o texto sai.
  const { deleteItems } = await import('../extension/lib/db.js');
  await deleteItems(['itm_a']);
  await sync();
  assert.equal(JSON.parse(gh.texts()['library/items/itm_a.json']).deleted, true);
  assert.ok(!('library/contents/itm_a.json' in gh.texts()));
});
