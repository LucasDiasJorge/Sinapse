import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginWithToken, parseTokenExpiration } from '../extension/lib/github.js';

const user = { login: 'lucas', name: 'Lucas', avatar_url: 'https://a/x.png' };
function fakeFetch(status, headers = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    return new Response(JSON.stringify(user), { status, headers });
  };
  return calls;
}

test('a validade do token pessoal vem do cabeçalho do GitHub, com ou sem fuso', () => {
  assert.equal(parseTokenExpiration('2026-12-29 14:00:00 -0300'), Date.parse('2026-12-29T17:00:00Z'));
  assert.equal(parseTokenExpiration('2026-12-29 17:00:00 UTC'), Date.parse('2026-12-29T17:00:00Z'));
  assert.equal(parseTokenExpiration(null), 0, 'token sem validade');
});

test('entrar com token pessoal confere o token no GitHub e guarda o tipo, os escopos e a validade', async () => {
  const calls = fakeFetch(200, { 'x-oauth-scopes': 'repo, read:user', 'github-authentication-token-expiration': '2026-12-29 17:00:00 UTC' });
  const auth = await loginWithToken('  Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789 ');
  assert.equal(calls[0].url, 'https://api.github.com/user');
  assert.equal(calls[0].auth, 'Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'sem espaços nem o "Bearer" colado junto');
  assert.deepEqual(
    { kind: auth.kind, classic: auth.classic, scope: auth.scope, login: auth.login, expiresAt: auth.expiresAt },
    { kind: 'pat', classic: true, scope: 'repo, read:user', login: 'lucas', expiresAt: Date.parse('2026-12-29T17:00:00Z') },
  );

  fakeFetch(200);
  const fine = await loginWithToken('github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz');
  assert.equal(fine.classic, false, 'o fine-grained não informa escopos');
});

test('token recusado ou com formato errado: mensagem clara, sem ir ao GitHub no segundo caso', async () => {
  fakeFetch(401);
  await assert.rejects(loginWithToken('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), /recusou o token/);
  const calls = fakeFetch(200);
  await assert.rejects(loginWithToken('minha senha do github'), /não parece um token/);
  assert.equal(calls.length, 0);
});
