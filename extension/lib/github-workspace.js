// O workspace direto no GitHub, sem host local, Node, Git nem clone: só o link do repositório de dados e um token.
// createRemote responde aos mesmos pedidos que o host responde na sincronização (pull, list, read, write, commit, push),
// pela API do GitHub. É o mesmo caminho do app Android (data/SyncEngine.kt).
import { cleanToken, clearAuth, getAuth, graphql, loginWithToken, saveAuth } from './github.js';

const API = 'https://api.github.com';
// Como a sessão do GitHub, fica fora do "meta": o token não vai para os backups nem para o repositório.
export const LINK_KEY = 'github:workspace';
// Sem link padrão: o repositório de dados é de cada pessoa (o do autor é privado). O campo mostra um exemplo como dica.
export const DEFAULT_LINK = '';
const COMMIT_MESSAGE = 'estudoteca: sincroniza estudos';
// O que um repositório de dados pode ter na raiz: serve para recusar o de código, que tem quase o mesmo nome.
const DATA_ROOTS = ['library', 'aulas', 'roadmaps', 'plano', 'books', 'books.json'];
const BLOBS_PER_QUERY = 40;
const QUERY_BYTES = 800_000;
// Acima disto a GraphQL corta o texto: o arquivo vem pela API REST.
const BIG_FILE_BYTES = 400_000;
const PARALLEL = 4;
const TREE_CHARS = 2_000_000;

export class RemoteError extends Error {
  constructor(message, code = 'GITHUB') {
    super(message);
    this.code = code;
  }
}

// ---------- link e token ----------

/** O link do repositório (https, SSH ou "dono/repo", com /tree/<branch> ou não) → { owner, repo, branch } ou null. */
export function parseRepoLink(text) {
  const clean = String(text || '')
    .trim()
    .replace(/^(?:https?:\/\/|ssh:\/\/)?(?:[^@/\s]+@)?(?:www\.)?github\.com[/:]/i, '');
  const [, owner, name, branch = ''] = /^([a-z\d][a-z\d-]*)\/([\w.-]+)(?:\/tree\/([^?#\s]+))?(?:[/?#]\S*)?$/i.exec(clean) ?? [];
  const repo = name?.replace(/\.git$/i, '');
  if (!repo || /^\.+$/.test(repo)) return null;
  try {
    return { owner, repo, branch: decodeURIComponent(branch).replace(/\/+$/, '') };
  } catch {
    return null;
  }
}

export const repoUrl = ({ owner, repo }) => `https://github.com/${owner}/${repo}`;

/** A página do GitHub que cria o token já com o nome, o dono e a permissão certos: falta só escolher o repositório. */
export function tokenUrl(owner = '') {
  const params = new URLSearchParams({ name: 'Sinapse', description: 'Sincroniza os estudos da Sinapse', ...(owner ? { target_name: owner } : {}), expires_in: '366', contents: 'write' });
  return `https://github.com/settings/personal-access-tokens/new?${params}`;
}

export async function getLink() {
  const { [LINK_KEY]: link } = await chrome.storage.local.get(LINK_KEY);
  return link?.owner && link?.repo ? link : null;
}

/** Desliga do repositório. O token sai deste navegador, também do login do GitHub que tiver vindo dele. */
export async function clearLink() {
  const [link, session] = [await getLink(), await getAuth()];
  await chrome.storage.local.remove(LINK_KEY);
  if (link?.token && session?.token === link.token) await clearAuth();
}

/** O workspace ligado pelo link, pronto para os pedidos; null se esta máquina não tem link (usa o host local). */
export async function openRemote() {
  const link = await getLink();
  if (!link) return null;
  const token = link.token || (await getAuth())?.token;
  if (!token) throw new RemoteError('O acesso ao GitHub saiu desta máquina. Conecte de novo com o token.', 'AUTH');
  return createRemote({ ...link, token });
}

/**
 * Liga esta máquina ao repositório de dados: confere o link, o token e a permissão de gravar, e guarda. Sem token,
 * vale o do login do GitHub que já existir. Um repositório vazio ganha o primeiro commit. Devolve { link, empty,
 * changed }: se ainda não há biblioteca lá, e se é outro repositório.
 */
export async function connectRepo({ link: text, token: raw = '' }) {
  const parsed = parseRepoLink(text);
  if (!parsed) throw new RemoteError('Esse link não parece de um repositório do GitHub. Exemplo: https://github.com/voce/sinapse-dados', 'LINK');
  const session = await getAuth();
  const previous = await getLink();
  const typed = cleanToken(raw);
  const token = typed || previous?.token || session?.token;
  if (!token) throw new RemoteError('Cole o token do GitHub.', 'TOKEN');
  const login = typed ? await loginWithToken(typed) : null;

  const repo = await createRemote({ ...parsed, token }).info();
  if (repo.permissions?.push === false) throw new RemoteError(`Sua conta só pode ler ${repo.full_name}. A Sinapse precisa gravar nele.`, 'PERMISSION');
  const [owner, name] = repo.full_name.split('/');
  const link = { owner, repo: name, branch: parsed.branch || repo.default_branch || 'main', public: repo.private === false };
  const empty = await createRemote({ ...link, token }).prepare();

  if (typed) Object.assign(link, { token, expiresAt: login.expiresAt });
  else if (previous?.token) Object.assign(link, { token, expiresAt: previous.expiresAt });
  link.device = previous?.device || `desktop-${[...crypto.getRandomValues(new Uint8Array(3))].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  link.at = Date.now();
  await chrome.storage.local.set({ [LINK_KEY]: link });
  // Um token só: quem ainda não entrou no GitHub entra com este mesmo.
  if (login && (!session || session.token === previous?.token)) await saveAuth({ ...login, at: Date.now() });
  const changed = !previous || ['owner', 'repo', 'branch'].some((key) => previous[key] !== link[key]);
  return { link, empty, changed };
}

// ---------- pedidos à API ----------

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

async function api(link, path, { method = 'GET', body = null, raw = false } = {}) {
  const name = `${link.owner}/${link.repo}`;
  let res;
  try {
    res = await fetch(`${API}/repos/${name}${path}`, {
      method,
      headers: {
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        Authorization: `Bearer ${link.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new RemoteError('Sem conexão com o GitHub.', 'OFFLINE');
  }
  if (res.ok) return raw ? res : res.json();
  const message = (await res.json().catch(() => ({}))).message || '';
  if (res.status === 401) throw new RemoteError('O GitHub recusou o token: ele expirou ou foi revogado. Conecte de novo com um token novo.', 'AUTH');
  if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(message)))) {
    throw new RemoteError('Limite de pedidos do GitHub atingido. Tente de novo daqui a pouco.', 'LIMIT');
  }
  if (res.status === 403) throw new RemoteError(`O token não pode fazer isso em ${name}. Ele precisa da permissão Contents: Read and write.`, 'PERMISSION');
  if (res.status === 404) throw new RemoteError(`Não achei ${name}${link.branch ? ` (branch ${link.branch})` : ''}, ou o token não tem acesso a ele.`, 'NOT_FOUND');
  if (res.status === 409) throw new RemoteError(`O repositório ${name} está vazio.`, 'EMPTY');
  if (res.status === 422 && method === 'PATCH' && /fast.forward/i.test(message)) throw new RemoteError('O repositório recebeu um commit durante o envio. Sincronize de novo.', 'REJECTED');
  throw new RemoteError(`O GitHub respondeu ${res.status}${message ? `: ${message}` : ''}.`);
}

/** O SHA-1 que o Git dá a um arquivo com este texto. */
export async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(head.length + body.length);
  bytes.set(head);
  bytes.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const normalize = (text) => String(text).replace(/^﻿/, '').replace(/\r\n/g, '\n');
const isData = (path) => !path.startsWith('books/') && !path.split('/').some((part) => part.startsWith('.'));
// A mesma guarda do host: a extensão só grava a biblioteca e as respostas das perguntas do dia.
const isWritable = (path) => /^(?:library\/(?:[\w~-]+\/)*[\w~-]+|plano\/(?:respostas|projetos)\/[\w-]+)\.json$/.test(path);

/** Roda as tarefas (funções) com no máximo PARALLEL de cada vez. */
async function inParallel(tasks) {
  const queue = [...tasks];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (queue.length) await queue.shift()();
    }),
  );
}

// ---------- workspace remoto ----------

export function createRemote(link) {
  const ref = `heads/${encodePath(link.branch || 'main')}`;
  // O commit que esta sincronização está vendo: { commit, tree, files: Map(caminho → { sha, size }) }. Tudo é lido e
  // gravado por cima dele, para um commit de outro aparelho no meio não passar despercebido (o push é recusado).
  let snapshot = null;
  let next = null;
  let staged = new Map();

  async function load() {
    const { object } = await api(link, `/git/ref/${ref}`);
    const { tree } = await api(link, `/git/commits/${object.sha}`);
    const listing = await api(link, `/git/trees/${tree.sha}?recursive=1`);
    if (listing.truncated) throw new RemoteError('O repositório tem arquivos demais para a API do GitHub ler de uma vez.');
    const files = new Map(listing.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, { sha: entry.sha, size: entry.size || 0 }]));
    snapshot = { commit: object.sha, tree: tree.sha, files };
    next = null;
    staged = new Map();
    return snapshot;
  }
  const ready = async () => snapshot ?? load();

  /** O texto destes arquivos: { caminho: texto }. Vários por consulta GraphQL; os grandes, um a um pela API REST. */
  async function readAll(entries) {
    const out = {};
    const big = entries.filter((entry) => entry.size > BIG_FILE_BYTES);
    const groups = [];
    let bytes = 0;
    for (const entry of entries) {
      if (entry.size > BIG_FILE_BYTES) continue;
      const group = groups.at(-1);
      if (!group || group.length >= BLOBS_PER_QUERY || bytes + entry.size > QUERY_BYTES) {
        groups.push([entry]);
        bytes = entry.size;
      } else {
        group.push(entry);
        bytes += entry.size;
      }
    }
    const readOne = async ({ path, sha }) => {
      out[path] = normalize(await (await api(link, `/git/blobs/${sha}`, { raw: true })).text());
    };
    const readGroup = async (group) => {
      const variables = { owner: link.owner, name: link.repo };
      const declared = group.map(({ sha }, index) => {
        variables[`o${index}`] = sha;
        return `$o${index}: GitObjectID!`;
      });
      const fields = group.map((_, index) => `f${index}: object(oid: $o${index}) { ... on Blob { text isTruncated } }`);
      const query = `query($owner: String!, $name: String!, ${declared.join(', ')}) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`;
      const data = await graphql(link.token, query, variables).catch(() => null);
      for (const [index, entry] of group.entries()) {
        const blob = data?.repository?.[`f${index}`];
        if (typeof blob?.text === 'string' && !blob.isTruncated) out[entry.path] = normalize(blob.text);
        else await readOne(entry);
      }
    };
    await inParallel([...groups.map((group) => () => readGroup(group)), ...big.map((entry) => () => readOne(entry))]);
    return out;
  }

  const requests = {
    async ping() {
      return { config: { workspace: `${link.owner}/${link.repo}`, branch: link.branch, includeTexts: true } };
    },

    async pull() {
      await load();
      return { pulled: true, resolved: 0 };
    },

    async list() {
      const { files } = await ready();
      return { files: [...files].filter(([path]) => isData(path)).map(([path, { sha, size }]) => ({ path, size, hash: sha })), next: null };
    },

    async read({ paths = [] }) {
      const { files } = await ready();
      const found = paths.filter((path) => files.has(path));
      const texts = await readAll(found.map((path) => ({ path, ...files.get(path) })));
      return { files: found.map((path) => ({ path, text: texts[path] })), missing: paths.filter((path) => !files.has(path)), partial: null };
    },

    /** Separa o que muda para o próximo commit. Arquivo igual ao do repositório fica de fora. */
    async write({ files = [], remove = [] }) {
      const base = await ready();
      for (const path of [...files.map((file) => file.path), ...remove]) {
        if (!isWritable(path)) throw new RemoteError(`A extensão só grava JSON em library: ${path}`, 'INVALID');
      }
      let written = 0;
      let removed = 0;
      for (const file of files) {
        const text = normalize(file.text);
        const sha = await blobSha(text);
        if (base.files.get(file.path)?.sha === sha) continue;
        staged.set(file.path, { text, sha });
        written++;
      }
      for (const path of remove) {
        if (!base.files.has(path)) continue;
        staged.set(path, null);
        removed++;
      }
      return { written, removed };
    },

    async commit({ message } = {}) {
      if (!staged.size) return { committed: false, files: 0 };
      const base = await ready();
      const files = new Map(base.files);
      let tree = base.tree;
      let batch = [];
      let size = 0;
      const flush = async () => {
        tree = (await api(link, '/git/trees', { method: 'POST', body: { base_tree: tree, tree: batch } })).sha;
        batch = [];
        size = 0;
      };
      for (const [path, entry] of staged) {
        const length = entry?.text.length || 0;
        if (batch.length && size + length > TREE_CHARS) await flush();
        batch.push({ path, mode: '100644', type: 'blob', ...(entry ? { content: entry.text } : { sha: null }) });
        size += length;
        if (entry) files.set(path, { sha: entry.sha, size: length });
        else files.delete(path);
      }
      await flush();
      const commit = await api(link, '/git/commits', { method: 'POST', body: { message: message || COMMIT_MESSAGE, tree, parents: [base.commit] } });
      next = { commit: commit.sha, tree, files };
      return { committed: true, files: staged.size, hash: commit.sha.slice(0, 7) };
    },

    /** Avança a branch sem forçar. Se ela andou desde o pull, rejeita com code REJECTED. */
    async push() {
      if (!next) return { pushed: true };
      await api(link, `/git/refs/${ref}`, { method: 'PATCH', body: { sha: next.commit, force: false } });
      snapshot = next;
      next = null;
      staged = new Map();
      return { pushed: true };
    },
  };

  return {
    remote: true,
    device: link.device || 'desktop',

    async call(type, payload = {}) {
      if (!requests[type]) throw new RemoteError('Isso precisa do host local, que não está nesta máquina.', 'NOT_INSTALLED');
      return requests[type](payload);
    },

    /** O repositório no GitHub: full_name, default_branch, private e permissions. */
    info: () => api(link, ''),

    /**
     * Antes de guardar o link: a branch existe (num repositório vazio, o primeiro commit a cria), os arquivos são de um
     * repositório de dados e o token grava (um blob solto, que nenhum commit usa). → true se não há biblioteca ainda.
     */
    async prepare() {
      try {
        await load();
      } catch (error) {
        if (error.code !== 'EMPTY') throw error;
        await api(link, '/contents/README.md', { method: 'PUT', body: { message: 'estudoteca: primeiro commit', content: btoa('# Dados da Sinapse\n') } });
        await load();
      }
      const roots = [...new Set([...snapshot.files.keys()].map((path) => path.split('/')[0]))];
      const others = roots.filter((name) => !name.startsWith('.') && !/^(readme|licen[sc]e)(\.\w+)?$/i.test(name));
      if (others.length && !others.some((name) => DATA_ROOTS.includes(name))) {
        throw new RemoteError(`${link.owner}/${link.repo} não parece o repositório de dados: ele já tem outros arquivos (${others.slice(0, 3).join(', ')}). Use o dos estudos ou um vazio.`, 'NOT_DATA');
      }
      await api(link, '/git/blobs', { method: 'POST', body: { content: 'Sinapse', encoding: 'utf-8' } });
      return !roots.includes('library');
    },

    /** Um PDF de books/, como Blob. onProgress(recebido, total). */
    async book(file, onProgress = () => {}) {
      const { files } = await ready();
      const entry = files.get(`books/${file}`);
      if (!entry) throw new RemoteError(`Não achei ${file} em books/ no repositório.`, 'NOT_FOUND');
      const res = await api(link, `/git/blobs/${entry.sha}`, { raw: true });
      const reader = res.body.getReader();
      const parts = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        received += value.length;
        onProgress(received, entry.size || received);
      }
      return new Blob(parts, { type: 'application/pdf' });
    },
  };
}
