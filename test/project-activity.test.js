import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listPushed } from '../extension/lib/github.js';
import { ACTIVITY_FILE, lastCommitAt, mergePushed, pendingPull, pullSummary } from '../extension/lib/project-activity.js';

const DAY = 86_400_000;

test('o commit do projeto é o mais recente entre a análise e o último push, sem diferenciar maiúsculas', () => {
  const pushed = mergePushed({ 'Dono/App': 50 }, { 'dono/app': 70, 'dono/velho': 1 }, null);
  assert.deepEqual(pushed, { 'dono/app': 70, 'dono/velho': 1 });
  const project = (at) => ({ repo: { analysis: { stats: { lastCommitAt: at } } } });
  assert.equal(lastCommitAt(project(20), 'Dono/App', pushed), 70);
  assert.equal(lastCommitAt(project(90), 'Dono/App', pushed), 90);
  assert.equal(lastCommitAt({}, '', pushed), 0);
});

test('o pedido do celular vale uma vez, até 3 dias; um "atualizar todos" feito depois dele já o atende', () => {
  const now = 100 * DAY;
  const phone = { pull: { at: now - DAY } };
  assert.equal(pendingPull(phone, null, now), now - DAY);
  assert.equal(pendingPull(phone, { pull: { at: now - DAY } }, now), 0);
  assert.equal(pendingPull(phone, { pull: { at: now - DAY / 2 } }, now), 0);
  assert.equal(pendingPull({ pull: { at: now - 4 * DAY } }, null, now), 0);
  assert.equal(pendingPull(null, null, now), 0);
});

test('o resumo: primeiro o que deu certo, e os avisos do mais grave ao mais leve', () => {
  const statuses = ['Falha', 'Divergente', 'Ignorado', 'À frente', 'Atualizado', 'Em dia'];
  const results = [
    { path: 'Cat/a', status: 'Em dia' },
    { path: 'Cat/b', status: 'À frente', detail: '1 commit local ainda não enviado.' },
    { path: 'Cat/c', status: 'Atualizado' },
    { path: 'Cat/d', status: 'Falha', detail: 'git fetch' },
    { path: 'Cat/e', status: 'Em dia' },
  ];
  assert.deepEqual(pullSummary(results, statuses, ['Atualizado', 'Em dia']), {
    message: 'Atualizado: 1 · Em dia: 2 · Falha: 1 · À frente: 1',
    warnings: ['d: Falha. git fetch', 'b: À frente. 1 commit local ainda não enviado.'],
  });
});

test('só o arquivo de um aparelho em plano/projetos conta', () => {
  assert.ok(ACTIVITY_FILE.test('plano/projetos/desktop-a1b2c3.json'));
  assert.ok(!ACTIVITY_FILE.test('plano/projetos/x/y.json') && !ACTIVITY_FILE.test('plano/hoje.json'));
});

test('o último push de todos os repositórios, página a página', async () => {
  const asked = [];
  globalThis.fetch = async (url, { body }) => {
    const { variables } = JSON.parse(body);
    asked.push(variables.after);
    const page = variables.after ? { nodes: [{ nameWithOwner: 'a/vazio', pushedAt: null }, { nameWithOwner: 'a/dois', pushedAt: '2026-12-01T00:00:00Z' }], pageInfo: { hasNextPage: false } } : { nodes: [{ nameWithOwner: 'a/um', pushedAt: '2026-12-10T18:13:05Z' }], pageInfo: { hasNextPage: true, endCursor: 'x' } };
    return new Response(JSON.stringify({ data: { viewer: { repositories: page } } }));
  };
  assert.deepEqual(await listPushed('t'), { 'a/um': Date.parse('2026-12-10T18:13:05Z'), 'a/dois': Date.parse('2026-12-01T00:00:00Z') });
  assert.deepEqual(asked, [null, 'x']);
});
