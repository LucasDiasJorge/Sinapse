// Login no GitHub pelo Device Flow (sem segredo na extensão) ou por um token pessoal (PAT), e leitura dos repositórios pela API REST, com o código dos
// arquivos pela API GraphQL (uma consulta traz vários arquivos).
import { pickSourceFiles } from './code-analysis.js';
import { parseContributionsHtml } from './contributions.js';

const API = 'https://api.github.com';
const GRAPHQL = 'https://api.github.com/graphql';
const AUTH_KEY = 'github:auth';
// Quantos arquivos cada consulta GraphQL traz, e quantos a API REST lê se a GraphQL falhar.
const BLOBS_PER_QUERY = 25;
const REST_FALLBACK_FILES = 20;
// repo: ler repositórios privados (o GitHub não tem escopo só de leitura para OAuth Apps). A Sinapse só faz GET.
export const GITHUB_SCOPES = 'repo read:user';
export const OAUTH_APP_URL = 'https://github.com/settings/applications/new';
export const AUTHORIZED_APPS_URL = 'https://github.com/settings/applications';
// Token pessoal: o fine-grained pode ser só de leitura (Contents: Read-only); o clássico já vem com os escopos marcados.
export const PAT_FINE_URL = 'https://github.com/settings/personal-access-tokens/new';
export const PAT_CLASSIC_URL = 'https://github.com/settings/tokens/new?scopes=repo,read:user&description=Sinapse';
export const TOKENS_URL = 'https://github.com/settings/tokens';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class GitHubAuthError extends Error {}

// ---------- sessão ----------

/** O token fica fora do "meta": não vai para os backups exportados. */
export async function getAuth() {
  const { [AUTH_KEY]: auth } = await chrome.storage.local.get(AUTH_KEY);
  return auth?.token ? auth : null;
}

export const saveAuth = (auth) => chrome.storage.local.set({ [AUTH_KEY]: auth });
export const clearAuth = () => chrome.storage.local.remove(AUTH_KEY);

// ---------- Device Flow ----------

async function postForm(url, params) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });
  } catch {
    throw new Error('Sem conexão com o GitHub.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 404 || data.error === 'incorrect_client_credentials') {
    throw new Error('O GitHub não reconheceu o Client ID. Confira se copiou o Client ID do OAuth App (não o segredo).');
  }
  return data;
}

const DEVICE_ERRORS = {
  device_flow_disabled: 'O Device Flow está desligado no seu OAuth App. Em github.com/settings/developers, abra o app, marque "Enable Device Flow" e salve.',
  expired_token: 'O código expirou antes da autorização. Clique em "Entrar com GitHub" de novo.',
  access_denied: 'A autorização foi recusada no GitHub.',
  unsupported_grant_type: 'O GitHub recusou o tipo de login.',
  incorrect_device_code: 'Código de dispositivo inválido. Tente entrar de novo.',
};

/** Pede um código ao GitHub: { device_code, user_code, verification_uri, expires_in, interval }. */
export async function startDeviceLogin(clientId) {
  const data = await postForm('https://github.com/login/device/code', { client_id: clientId, scope: GITHUB_SCOPES });
  if (data.error) throw new Error(DEVICE_ERRORS[data.error] || data.error_description || data.error);
  return data;
}

/** Espera o usuário digitar o código em github.com/login/device. Devolve { token, scope } ou null se job.cancelled. */
export async function waitForDeviceToken(clientId, flow, job) {
  let intervalMs = Math.max(5, Number(flow.interval) || 5) * 1000;
  const deadline = Date.now() + (Number(flow.expires_in) || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(intervalMs);
    if (job.cancelled) return null;
    const data = await postForm('https://github.com/login/oauth/access_token', {
      client_id: clientId,
      device_code: flow.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (job.cancelled) return null;
    if (data.access_token) return { token: data.access_token, scope: data.scope || '' };
    if (data.error === 'authorization_pending') continue;
    if (data.error === 'slow_down') {
      intervalMs = (Number(data.interval) || intervalMs / 1000 + 5) * 1000;
      continue;
    }
    throw new Error(DEVICE_ERRORS[data.error] || data.error_description || data.error || 'O GitHub não devolveu o token.');
  }
  throw new Error(DEVICE_ERRORS.expired_token);
}

// ---------- token pessoal (PAT) ----------

/** O token colado, sem espaços nem "Bearer"/"token" na frente. */
export const cleanToken = (raw) => String(raw || '').trim().replace(/^(?:bearer|token)\s+/i, '').trim();

/** "2026-12-29 14:00:00 -0300" ou "… UTC" (o cabeçalho de validade do token) → ms; 0 se não há validade. */
export function parseTokenExpiration(value) {
  const m = String(value || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|Z|[+-]\d{2}:?\d{2})?/);
  if (!m) return 0;
  const zone = !m[3] || /^(UTC|Z)$/.test(m[3]) ? 'Z' : `${m[3].slice(0, 3)}:${m[3].slice(-2)}`;
  return Date.parse(`${m[1]}T${m[2]}${zone}`) || 0;
}

/**
 * Entra com um token pessoal (fine-grained ou clássico): confere o token no GitHub e devolve a sessão
 * { token, scope, kind: 'pat', expiresAt, login, name, avatar }. Erros chegam com uma mensagem legível.
 */
export async function loginWithToken(raw) {
  const token = cleanToken(raw);
  if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) throw new Error('Isso não parece um token do GitHub: ele começa com github_pat_ ou ghp_ e não tem espaços.');
  let res;
  try {
    res = await fetch(`${API}/user`, { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' }, cache: 'no-store' });
  } catch {
    throw new Error('Sem conexão com a API do GitHub.');
  }
  if (res.status === 401) throw new Error('O GitHub recusou o token: confira se ele foi copiado inteiro e se ainda não expirou.');
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status} ao conferir o token.`);
  const body = await res.json();
  return {
    token,
    kind: 'pat',
    // Só o clássico informa os escopos; o fine-grained tem as permissões escolhidas na criação dele.
    scope: res.headers.get('x-oauth-scopes') ?? '',
    classic: res.headers.has('x-oauth-scopes'),
    expiresAt: parseTokenExpiration(res.headers.get('github-authentication-token-expiration')),
    login: body.login,
    name: body.name || '',
    avatar: body.avatar_url || '',
  };
}

// ---------- API ----------

async function request(token, path, { raw = false, optional = false } = {}) {
  let res;
  try {
    res = await fetch(path.startsWith('https://') ? path : API + path, {
      headers: {
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      cache: 'no-store',
    });
  } catch {
    throw new Error('Sem conexão com a API do GitHub.');
  }
  if (res.status === 401) throw new GitHubAuthError('O acesso ao GitHub (login ou token) expirou ou foi revogado. Entre de novo.');
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = new Date(Number(res.headers.get('x-ratelimit-reset')) * 1000);
    throw new Error(`Limite da API do GitHub atingido. Tente de novo às ${reset.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`);
  }
  // 404: arquivo ou README ausente; 409: repositório vazio (sem commits).
  if (optional && (res.status === 404 || res.status === 409)) return null;
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status} em ${path.split('?')[0]}.`);
  return { body: raw ? await res.text() : await res.json(), link: res.headers.get('link') || '' };
}

const nextPage = (link) => (link.match(/<([^>]+)>;\s*rel="next"/) || [])[1] || '';

export async function getViewer(token) {
  const { body } = await request(token, '/user');
  return { login: body.login, name: body.name || '', avatar: body.avatar_url || '' };
}

/** Repositórios a que o usuário tem acesso (próprios, de organizações e como colaborador), do push mais recente ao mais antigo. */
export async function listRepos(token) {
  const repos = [];
  let url = '/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member';
  for (let page = 0; url && page < 10; page++) {
    const { body, link } = await request(token, url);
    repos.push(...body);
    url = nextPage(link);
  }
  return repos.map(repoSummary);
}

/**
 * O último push de cada repositório do usuário: { "dono/nome": quando }. Só nomes e datas, 100 por página: serve para
 * conferir todos os projetos de uma vez.
 */
export async function listPushed(token) {
  const out = {};
  let after = null;
  for (let page = 0; page < 20; page++) {
    const data = await graphql(token, PUSHED_QUERY, { after });
    const { nodes, pageInfo } = data.viewer.repositories;
    for (const node of nodes) if (node?.pushedAt) out[node.nameWithOwner] = Date.parse(node.pushedAt) || 0;
    if (!pageInfo.hasNextPage) break;
    after = pageInfo.endCursor;
  }
  return out;
}
const PUSHED_QUERY = `query($after: String) { viewer { repositories(first: 100, after: $after, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) { pageInfo { hasNextPage endCursor } nodes { nameWithOwner pushedAt } } } }`;

export const repoSummary = (r) => ({
  fullName: r.full_name,
  name: r.name,
  owner: r.owner?.login || '',
  description: r.description || '',
  private: !!r.private,
  fork: !!r.fork,
  archived: !!r.archived,
  language: r.language || '',
  stars: r.stargazers_count || 0,
  pushedAt: Date.parse(r.pushed_at) || 0,
  htmlUrl: r.html_url,
});

/** "dono/repo" a partir de uma URL do GitHub (https://github.com/dono/repo[.git][/...]). */
export function parseRepoUrl(url) {
  const m = String(url || '').match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  return m ? `${m[1]}/${m[2]}` : '';
}

const MANIFEST = /(^|\/)(package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt|composer\.json|Gemfile|pubspec\.yaml|pom\.xml|build\.gradle(\.kts)?|[^/]+\.csproj)$/;
const MAX_MANIFESTS = 6;

/** Uma consulta à API GraphQL (só leitura). Erros de um campo (arquivo que não existe) vêm como null nos dados. */
export async function graphql(token, query, variables) {
  let res;
  try {
    res = await fetch(GRAPHQL, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Sem conexão com a API do GitHub.');
  }
  if (res.status === 401) throw new GitHubAuthError('O acesso ao GitHub (login ou token) expirou ou foi revogado. Entre de novo.');
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status} na consulta do código.`);
  const body = await res.json().catch(() => ({}));
  if (!body.data) throw new Error(body.errors?.[0]?.message || 'O GitHub não devolveu o código.');
  return body.data;
}

/**
 * O texto destes arquivos no ref (branch), em consultas GraphQL de BLOBS_PER_QUERY arquivos (binários ficam de fora).
 * Se a GraphQL falhar, os que faltarem são lidos pela API REST, um por um, até REST_FALLBACK_FILES.
 */
export async function fetchBlobs(token, fullName, ref, paths) {
  const [owner, name] = fullName.split('/');
  const out = [];
  try {
    for (let start = 0; start < paths.length; start += BLOBS_PER_QUERY) {
      const chunk = paths.slice(start, start + BLOBS_PER_QUERY);
      const variables = { owner, name };
      const declared = ['$owner: String!', '$name: String!'];
      const fields = chunk.map((path, k) => {
        variables[`e${k}`] = `${ref || 'HEAD'}:${path}`;
        declared.push(`$e${k}: String!`);
        return `f${k}: object(expression: $e${k}) { ... on Blob { text isBinary } }`;
      });
      const data = await graphql(token, `query(${declared.join(', ')}) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`, variables);
      chunk.forEach((path, k) => {
        const blob = data.repository?.[`f${k}`];
        if (blob && !blob.isBinary && typeof blob.text === 'string') out.push({ path, text: blob.text });
      });
    }
    return out;
  } catch (error) {
    if (error instanceof GitHubAuthError) throw error;
    const done = new Set(out.map((file) => file.path));
    for (const path of paths.filter((p) => !done.has(p)).slice(0, REST_FALLBACK_FILES)) {
      const encoded = path.split('/').map(encodeURIComponent).join('/');
      const res = await request(token, `/repos/${fullName}/contents/${encoded}?ref=${encodeURIComponent(ref || 'HEAD')}`, { raw: true, optional: true }).catch(() => null);
      if (res?.body != null) out.push({ path, text: String(res.body) });
    }
    return out;
  }
}

/**
 * Tudo o que a análise usa: metadados, linguagens, árvore de arquivos, README, commits recentes, manifestos de
 * dependências e o código de uma amostra dos arquivos (code-analysis.pickSourceFiles), com o ref (a branch padrão).
 */
export async function collectRepo(token, fullName) {
  const base = `/repos/${fullName}`;
  const { body: repo } = await request(token, base);
  const ref = repo.default_branch || 'HEAD';
  const branch = encodeURIComponent(ref);
  const [languages, tree, readme, commits] = await Promise.all([
    request(token, `${base}/languages`).then((r) => r.body),
    request(token, `${base}/git/trees/${branch}?recursive=1`, { optional: true }).then((r) => r?.body || { tree: [], truncated: false }),
    request(token, `${base}/readme`, { raw: true, optional: true }).then((r) => r?.body || ''),
    request(token, `${base}/commits?per_page=100&sha=${branch}`, { optional: true }).then((r) => r?.body || []),
  ]);
  const files = (tree.tree || []).filter((n) => n.type === 'blob').map((n) => ({ path: n.path, size: n.size || 0 }));
  // Manifestos mais rasos primeiro (o da raiz descreve o projeto melhor que os de exemplos).
  const manifestPaths = files
    .map((f) => f.path)
    .filter((p) => MANIFEST.test(p) && !/(^|\/)(node_modules|vendor|examples?|samples?|test|tests)\//.test(p))
    .sort((a, b) => a.split('/').length - b.split('/').length)
    .slice(0, MAX_MANIFESTS);
  const manifests = await Promise.all(
    manifestPaths.map(async (path) => {
      const encoded = path.split('/').map(encodeURIComponent).join('/');
      const res = await request(token, `${base}/contents/${encoded}?ref=${branch}`, { raw: true, optional: true });
      return { path, text: String(res?.body || '').slice(0, 20000) };
    }),
  );
  const sources = files.length ? await fetchBlobs(token, fullName, ref, pickSourceFiles(files)) : [];
  return {
    repo: { ...repoSummary(repo), topics: repo.topics || [], license: repo.license?.spdx_id || repo.license?.name || '', homepage: repo.homepage || '', openIssues: repo.open_issues_count || 0, forks: repo.forks_count || 0, defaultBranch: repo.default_branch || '', createdAt: Date.parse(repo.created_at) || 0, sizeKb: repo.size || 0 },
    languages,
    files,
    truncated: !!tree.truncated,
    readme: String(readme).slice(0, 60000),
    commits: (Array.isArray(commits) ? commits : []).map((c) => ({ at: Date.parse(c.commit?.author?.date) || 0, author: c.author?.login || c.commit?.author?.name || '', message: String(c.commit?.message || '').split('\n')[0].slice(0, 120) })),
    manifests: manifests.filter((m) => m.text),
    sources,
  };
}

// ---------- contribuições do perfil ----------

/**
 * As contribuições de cada dia dos anos pedidos, numa consulta GraphQL (um contributionsCollection por ano, o limite da
 * API). Com o token da própria pessoa, entram as contribuições privadas, como no perfil dela. { createdAt, days }.
 */
export async function fetchContributionCalendar(token, login, years) {
  const variables = { login };
  const declared = ['$login: String!'];
  const fields = years.map((year) => {
    variables[`f${year}`] = `${year}-01-01T00:00:00Z`;
    variables[`t${year}`] = `${year}-12-31T23:59:59Z`;
    declared.push(`$f${year}: DateTime!`, `$t${year}: DateTime!`);
    return `y${year}: contributionsCollection(from: $f${year}, to: $t${year}) { contributionCalendar { weeks { contributionDays { date contributionCount } } } }`;
  });
  const data = await graphql(token, `query(${declared.join(', ')}) { user(login: $login) { createdAt ${fields.join(' ')} } }`, variables);
  if (!data.user) throw new Error(`Não achei o usuário ${login} no GitHub.`);
  const days = {};
  for (const year of years) {
    for (const week of data.user[`y${year}`]?.contributionCalendar?.weeks || []) {
      for (const day of week.contributionDays || []) if (day.date.startsWith(String(year))) days[day.date] = day.contributionCount;
    }
  }
  return { createdAt: Date.parse(data.user.createdAt) || 0, days };
}

/** Sem login: o dia em que a conta foi criada, pela API pública (sem token). */
export async function fetchPublicCreatedAt(login) {
  let res;
  try {
    res = await fetch(`${API}/users/${encodeURIComponent(login)}`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  } catch {
    throw new Error('Sem conexão com o GitHub.');
  }
  if (res.status === 404) throw new Error(`Não achei o usuário ${login} no GitHub.`);
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status} ao ler o perfil de ${login}.`);
  return Date.parse((await res.json()).created_at) || 0;
}

/** Sem login: as contribuições de um ano na página pública do perfil (só as públicas, se o perfil esconde as privadas). */
export async function fetchPublicContributions(login, year) {
  let res;
  try {
    res = await fetch(`https://github.com/users/${encodeURIComponent(login)}/contributions?from=${year}-01-01&to=${year}-12-31`, { cache: 'no-store', credentials: 'omit' });
  } catch {
    throw new Error('Sem conexão com o GitHub.');
  }
  if (res.status === 404) throw new Error(`Não achei o usuário ${login} no GitHub.`);
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status} ao ler as contribuições de ${login}.`);
  return Object.fromEntries(Object.entries(parseContributionsHtml(await res.text())).filter(([date]) => date.startsWith(String(year))));
}
