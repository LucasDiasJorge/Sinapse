// Dados no workspace: fala com o GitHub (com o link do repositório: lib/github-workspace.js) ou com o host local (host/)
// para ler e gravar a pasta de dados, sincronizar o Git e abrir os livros. A base da extensão (chrome.storage) continua sendo a cópia de trabalho; sincronizar é:
// git pull → mesclar a pasta na base → gravar a base na pasta → commit → push.
import * as db from '../lib/db.js';
import * as store from './store.js';
import { assembleRoadmap } from '../lib/roadmap.js';
import { answersFile } from '../lib/daily.js';
import { openRemote } from '../lib/github-workspace.js';
import { ACTIVITY_FILE, activityFile } from '../lib/project-activity.js';
import { ACTIVITY_CACHE, activityToSend } from './project-activity.js';
import { getAnswers } from '../lib/plan-store.js';
import { LIBRARY_DIR, filesToLibrary, filesToRead, filesToRemove, knownFiles, libraryToFiles, mergeTombstones, reconcile } from '../lib/workspace.js';

const HOST = 'com.lucasjorge.estudoteca';
// Só desta máquina: hash de cada arquivo da biblioteca na última sincronização e o resultado dela.
const STATE_KEY = 'workspace';
// Cópia dos arquivos do roadmap e do catálogo de livros, para a tela abrir sem o host.
const ROADMAP_KEY = 'roadmap-files';
// Cópia das aulas do workspace (aulas/<área>/<id>.json), escritas pelo Claude Code, para a aba Estudar abrir sem o host.
const LESSONS_KEY = 'lesson-files';
const WRITE_BATCH_CHARS = 4_000_000;
// Um arquivo maior que isso não cabe com folga numa mensagem ao host (64 MB, já com o JSON escapado): fica só nesta máquina.
const MAX_FILE_CHARS = 15_000_000;
const inLibrary = (path) => path.startsWith(`${LIBRARY_DIR}/`);

// ---------- host ----------

let port = null;
let nextId = 1;
const waiting = new Map();
const hostListeners = new Set();

/** Mensagens que o host manda sem pedido, com { event }: as etapas das aulas e das análises do Claude Code. */
export function onHostEvent(listener) {
  hostListeners.add(listener);
  return () => hostListeners.delete(listener);
}

function hostError(reason) {
  const text = String(reason || '');
  if (/not found/i.test(text)) return Object.assign(new Error('O host local da Sinapse não está instalado nesta máquina.'), { code: 'NOT_INSTALLED' });
  if (/forbidden/i.test(text)) return Object.assign(new Error('O host local está instalado, mas não aceita esta extensão.'), { code: 'FORBIDDEN' });
  return Object.assign(new Error(text || 'O host local parou de responder.'), { code: 'HOST' });
}

function connect() {
  if (port) return port;
  port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener((message) => {
    if (message.event) {
      for (const listener of hostListeners) listener(message);
      return;
    }
    const waiter = waiting.get(message.id);
    if (!waiter) return;
    waiting.delete(message.id);
    if (message.ok) waiter.resolve(message);
    else waiter.reject(Object.assign(new Error(message.error), { code: message.code }));
  });
  port.onDisconnect.addListener(() => {
    const error = hostError(chrome.runtime.lastError?.message);
    port = null;
    for (const waiter of waiting.values()) waiter.reject(error);
    waiting.clear();
  });
  return port;
}

/** Um pedido ao host. Rejeita com error.code: NOT_INSTALLED, FORBIDDEN, CONFLICT, REJECTED, BRANCH, GIT… */
export function call(type, payload = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    try {
      connect().postMessage({ id, type, ...payload });
    } catch (error) {
      waiting.delete(id);
      reject(hostError(error.message));
    }
  });
}

/** Comando que instala o host aceitando esta extensão (o ID muda com a pasta de onde ela foi carregada). */
export const installCommand = () => `powershell -ExecutionPolicy Bypass -File host\\install.ps1 -ExtensionId ${chrome.runtime.id}`;

/** Quem atende a leitura e a gravação dos dados: o GitHub, se esta máquina tem o link do repositório; senão, o host. */
const openWorkspace = async () => (await openRemote()) ?? { call };

async function listAll(io) {
  const files = [];
  let offset = 0;
  while (offset != null) {
    const page = await io.call('list', { offset });
    files.push(...page.files);
    offset = page.next;
  }
  return files;
}

/** Lê os arquivos pedidos: { caminho: texto }. Arquivos grandes chegam em pedaços. */
async function readFiles(io, paths) {
  const out = {};
  let queue = [...paths];
  while (queue.length) {
    const response = await io.call('read', { paths: queue.slice(0, 500) });
    const settled = new Set(response.missing);
    for (const file of response.files) {
      out[file.path] = file.text;
      settled.add(file.path);
    }
    if (response.partial) {
      let { path, text, next } = response.partial;
      while (next != null) {
        const more = (await io.call('read', { paths: [path], offset: next })).partial;
        text += more.text;
        next = more.next;
      }
      out[path] = text;
      settled.add(path);
    }
    if (!settled.size) throw new Error('O host não devolveu nenhum dos arquivos pedidos.');
    queue = queue.filter((path) => !settled.has(path));
  }
  return out;
}

async function writeFiles(io, files, remove) {
  const totals = { written: 0, removed: 0 };
  const flush = async (batch, removing = []) => {
    const result = await io.call('write', { files: batch, remove: removing });
    totals.written += result.written;
    totals.removed += result.removed;
  };
  let batch = [];
  let size = 0;
  for (const [path, text] of Object.entries(files)) {
    if (batch.length && size + text.length > WRITE_BATCH_CHARS) {
      await flush(batch);
      batch = [];
      size = 0;
    }
    batch.push({ path, text });
    size += text.length;
  }
  if (batch.length || remove.length) await flush(batch, remove);
  return totals;
}

// ---------- estado da sincronização ----------

/** FNV-1a de 32 bits: barato, só para saber se o texto que iria para a pasta mudou desde a última vez. */
function quickHash(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return hash >>> 0;
}

export async function syncState() {
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  return { hashes: {}, sent: {}, last: null, ...(state || {}) };
}

// ---------- sincronização ----------

/** Mescla na base o que mudou na pasta desde a última sincronização, respeitando as exclusões dos dois lados. */
async function importFolder(io, listing, state, result) {
  const library = new Map(listing.filter((file) => inLibrary(file.path)).map((file) => [file.path, file.hash]));
  const graves = await db.getTombstones();
  const [localItems, localProjects, localNotes] = await Promise.all([db.listItems(), db.listProjects(), db.listNotes()]);
  const wanted = filesToRead(library, state.hashes, knownFiles({ items: localItems, projects: localProjects, notes: localNotes }, graves));
  if (!wanted.size) return;
  const incoming = filesToLibrary(await readFiles(io, [...wanted]));
  // Máquina nova, ainda sem nada: fica com as configurações do repositório, em vez de mandar as de fábrica para ele.
  if (!state.last && !localItems.length && !localProjects.length && !localNotes.length && incoming.meta?.settings) {
    await db.saveMeta({ ...(await db.getMeta()), settings: incoming.meta.settings });
  }
  const updatedAt = (list) => new Map(list.map((entry) => [entry.id, entry.updatedAt]));
  const items = reconcile(incoming.items.map(db.normalizeItem), incoming.tombstones.items, updatedAt(localItems), graves.items);
  const projects = reconcile(incoming.projects.map(db.normalizeProject), incoming.tombstones.projects, updatedAt(localProjects), graves.projects);
  const notes = reconcile(incoming.notes.map(db.normalizeNote), incoming.tombstones.notes, updatedAt(localNotes), graves.notes);
  if (items.remove.length) await db.deleteItems(items.remove);
  for (const id of projects.remove) await db.deleteProject(id);
  for (const id of notes.remove) await db.deleteNote(id);

  const accepted = new Set(items.accept.map((item) => item.id));
  const summary = await db.importData(
    {
      app: db.APP_ID,
      schemaVersion: db.SCHEMA_VERSION,
      meta: incoming.meta ?? {},
      items: items.accept,
      projects: projects.accept,
      notes: notes.accept,
      contents: Object.fromEntries(Object.entries(incoming.contents).filter(([id]) => accepted.has(id))),
    },
    { mode: 'merge' },
  );

  const [nowItems, nowProjects, nowNotes] = await Promise.all([db.listItems(), db.listProjects(), db.listNotes()]);
  const live = {
    items: new Set(nowItems.map((item) => item.id)),
    projects: new Set(nowProjects.map((project) => project.id)),
    notes: new Set(nowNotes.map((note) => note.id)),
  };
  const merged = mergeTombstones(graves, incoming.tombstones);
  // Item que entrou em outro id (mesma URL ou mesmo PDF de um que já existia): o id de fora vira lápide,
  // para todas as máquinas ficarem com um id só.
  for (const item of items.accept) if (!live.items.has(item.id)) merged.items[item.id] = Date.now();
  for (const kind of Object.keys(merged)) for (const id of Object.keys(merged[kind])) if (live[kind].has(id)) delete merged[kind][id];
  await db.saveTombstones(merged);

  result.received = summary.added + summary.updated + summary.projectsAdded + summary.projectsUpdated + summary.notesAdded + summary.notesUpdated;
  result.deleted = items.remove.length + projects.remove.length + notes.remove.length;
  result.unreadable = incoming.unreadable;
}

/** Grava na pasta o que difere da base: só vão os arquivos que mudaram aqui ou que alguém alterou lá. */
async function exportFolder(io, listing, state, includeTexts, result) {
  const data = await db.exportData({ includeContent: includeTexts });
  const tombstones = await db.getTombstones();
  const files = libraryToFiles({ ...data, contents: data.contents ?? {} }, tombstones);
  const onDisk = new Map(listing.filter((file) => inLibrary(file.path)).map((file) => [file.path, file.hash]));
  const sent = {};
  const pending = {};
  for (const [path, text] of Object.entries(files)) {
    sent[path] = quickHash(text);
    const untouched = onDisk.has(path) && onDisk.get(path) === state.hashes[path] && state.sent[path] === sent[path];
    if (untouched) continue;
    if (text.length > MAX_FILE_CHARS) result.tooBig.push(path);
    else pending[path] = text;
  }
  const remove = filesToRemove([...onDisk.keys()], files, { tombstones, sent: state.sent, includeTexts });
  // Pelo GitHub, as respostas das perguntas do dia vão junto (com o host, elas são gravadas na hora).
  const answers = io.remote ? await getAnswers() : null;
  if (answers) pending[answersFile(io.device)] = `${JSON.stringify(answers, null, 2)}\n`;
  const activity = await activityToSend();
  if (activity) pending[activityFile(io.device || 'desktop')] = `${JSON.stringify(activity, null, 2)}\n`;
  Object.assign(result, await writeFiles(io, pending, remove));
  return sent;
}

async function runOnce(io, { pull, push }, report) {
  const result = { pull, push, received: 0, deleted: 0, written: 0, removed: 0, committed: false, pushed: false, files: 0, hash: '', unreadable: [], tooBig: [] };
  const { config } = await io.call('ping');
  // Pelo GitHub não há cópia local do repositório: até o "só enviar" parte da versão de lá.
  if (pull || io.remote) {
    report('Puxando do Git…');
    const pulled = await io.call('pull');
    result.pulled = pulled.pulled;
    result.resolved = pulled.resolved;
  }
  report('Lendo a pasta de dados…');
  const state = await syncState();
  let listing = await listAll(io);
  await importFolder(io, listing, state, result);
  await cacheRoadmap(io, listing);
  await cacheLessons(io, listing);
  await refreshCache(io, ACTIVITY_CACHE, listing.filter((file) => ACTIVITY_FILE.test(file.path)));
  let sent = state.sent;
  if (push) {
    report('Gravando a biblioteca na pasta…');
    sent = await exportFolder(io, listing, state, config.includeTexts, result);
    const commit = await io.call('commit', {});
    Object.assign(result, { committed: commit.committed, files: commit.files, hash: commit.hash || '' });
    report('Enviando para o Git…');
    result.pushed = (await io.call('push')).pushed;
    listing = await listAll(io);
  }
  // Os ilegíveis ficam sem hash: são lidos (e avisados) de novo na próxima vez.
  const hashes = Object.fromEntries(listing.filter((file) => inLibrary(file.path) && !result.unreadable.includes(file.path)).map((file) => [file.path, file.hash]));
  await chrome.storage.local.set({ [STATE_KEY]: { hashes, sent, last: { at: Date.now(), result } } });
  await store.reload();
  return result;
}

/** Uma sincronização. Pelo GitHub, se outro aparelho enviou um commit no meio, puxa e mescla de novo (até 3 vezes). */
async function run(options, report) {
  for (let attempt = 1; ; attempt++) {
    const io = await openWorkspace();
    try {
      return await runOnce(io, options, report);
    } catch (error) {
      if (!io.remote || error.code !== 'REJECTED' || attempt === 3) throw error;
    }
  }
}

let running = null;

/**
 * Sincroniza com o workspace. pull: traz do Git antes; push: grava a base na pasta, faz o commit e envia.
 * Uma sincronização por vez: chamar de novo durante uma devolve a que está rodando.
 */
export function sync({ pull = true, push = true } = {}, report = () => {}) {
  running ||= run({ pull, push }, report).finally(() => (running = null));
  return running;
}

export const isSyncing = () => !!running;

/** Frase com o que a sincronização fez, para o aviso e para as configurações. */
export function describeSync(result) {
  const parts = [];
  if (result.received) parts.push(`${result.received} recebido(s)`);
  if (result.deleted) parts.push(`${result.deleted} excluído(s) por outra máquina`);
  if (result.committed) parts.push(`${result.files} arquivo(s) no commit ${result.hash}`);
  if (result.pushed && result.committed) parts.push('enviado');
  if (result.push && !result.pushed) parts.push('sem remoto: ficou só no commit local');
  if (result.unreadable.length) parts.push(`${result.unreadable.length} arquivo(s) ilegível(is) na pasta`);
  if (result.tooBig?.length) parts.push(`${result.tooBig.length} arquivo(s) grande(s) demais, só nesta máquina`);
  return parts.length ? parts.join(' · ') : 'nada para trazer nem para enviar';
}

// ---------- roadmap e livros ----------

/**
 * Guarda em key os arquivos da lista, lendo só os que mudaram desde a última vez (o hash de cada um fica ao lado do
 * texto). → true se algum mudou.
 */
async function refreshCache(io, key, listing) {
  const { [key]: previous } = await chrome.storage.local.get(key);
  const known = (file) => previous?.hashes?.[file.path] === file.hash && typeof previous.files?.[file.path] === 'string';
  const stale = listing.filter((file) => !known(file)).map((file) => file.path);
  const texts = { ...previous?.files, ...(stale.length ? await readFiles(io, stale) : {}) };
  const files = {};
  const hashes = {};
  for (const { path, hash } of listing) {
    if (typeof texts[path] !== 'string') continue;
    files[path] = texts[path];
    hashes[path] = hash;
  }
  const changed = !previous || JSON.stringify(previous.files) !== JSON.stringify(files);
  if (changed || stale.length) await chrome.storage.local.set({ [key]: { files, hashes, loadedAt: changed ? Date.now() : previous.loadedAt } });
  return changed;
}

async function cacheRoadmap(io, listing) {
  if (!(await refreshCache(io, ROADMAP_KEY, listing.filter((file) => file.path === 'books.json' || file.path.startsWith('roadmaps/'))))) return;
  // A tela do roadmap, se estiver aberta, se redesenha com o conteúdo novo.
  window.dispatchEvent(new Event('estudoteca:roadmap'));
}

/** Relê o roadmap e o catálogo de livros da pasta do workspace (sem Git). */
export async function refreshRoadmap() {
  const io = await openWorkspace();
  await cacheRoadmap(io, await listAll(io));
}

/** Roadmap e catálogo da última leitura do workspace, ou null se ainda não houve nenhuma. */
export async function loadRoadmap() {
  const { [ROADMAP_KEY]: cache } = await chrome.storage.local.get(ROADMAP_KEY);
  if (!cache) return null;
  const [dir] = [...new Set(Object.keys(cache.files).filter((path) => path.startsWith('roadmaps/')).map((path) => path.split('/')[1]))].sort();
  if (!dir) return null;
  const prefix = `roadmaps/${dir}/`;
  const files = Object.fromEntries(Object.entries(cache.files).filter(([path]) => path.startsWith(prefix)).map(([path, text]) => [path.slice(prefix.length), text]));
  let catalog = { books: [] };
  try {
    catalog = JSON.parse(cache.files['books.json'] ?? '{"books":[]}');
  } catch {
    // catálogo ilegível: o roadmap abre sem os livros do workspace
  }
  return { roadmap: assembleRoadmap(files), catalog, loadedAt: cache.loadedAt };
}

// ---------- aulas ----------

async function cacheLessons(io, listing) {
  if (!(await refreshCache(io, LESSONS_KEY, listing.filter((file) => /^aulas\/[^/]+\/[^/]+\.json$/.test(file.path))))) return false;
  // A aba Estudar, se estiver aberta, se redesenha com as aulas novas.
  window.dispatchEvent(new Event('estudoteca:aulas'));
  return true;
}

/** Relê as aulas da pasta do workspace (sem Git). → true se alguma mudou. */
export async function refreshLessons() {
  const io = await openWorkspace();
  return cacheLessons(io, await listAll(io));
}

/** Os arquivos das aulas da última leitura do workspace: { files: { caminho: texto }, loadedAt } ou null. */
export async function loadLessonFiles() {
  const { [LESSONS_KEY]: cache } = await chrome.storage.local.get(LESSONS_KEY);
  return cache || null;
}

// Pelo GitHub: os livros já baixados nesta sessão.
const bookUrls = new Map();

/** Abre o PDF do workspace numa aba, na página pedida (visualizador do Chrome). */
export async function openBook(book, page = 1) {
  const remote = await openRemote();
  if (remote) {
    if (!bookUrls.has(book.file)) bookUrls.set(book.file, URL.createObjectURL(await remote.book(book.file)));
    await chrome.tabs.create({ url: `${bookUrls.get(book.file)}#page=${page}` });
    return;
  }
  const { config } = await call('ping');
  const path = `${config.booksPath}/${book.file}`.replace(/\\/g, '/');
  await chrome.tabs.create({ url: `file:///${encodeURI(path).replace(/#/g, '%23')}#page=${page}` });
}

/** Abre a citação de um livro: "#/livro/<id do catálogo>/<página>". */
export async function openBookLink(href) {
  const [, id, page] = /^#\/livro\/([\w-]+)\/(\d+)/.exec(href) ?? [];
  const book = (await loadRoadmap())?.catalog.books.find((entry) => entry.id === id);
  if (!book) throw new Error(`O livro "${id}" não está no catálogo do workspace.`);
  await openBook(book, Number(page));
}

/** Traz o PDF do workspace, em blocos, como um File. onProgress(recebido, total). */
export async function fetchBook(book, onProgress = () => {}) {
  const remote = await openRemote();
  if (remote) return new File([await remote.book(book.file, onProgress)], book.file, { type: 'application/pdf' });
  const parts = [];
  let offset = 0;
  while (offset != null) {
    const chunk = await call('bookChunk', { file: book.file, offset });
    parts.push(Uint8Array.from(atob(chunk.data), (char) => char.charCodeAt(0)));
    offset = chunk.next;
    onProgress(offset ?? chunk.size, chunk.size);
  }
  return new File(parts, book.file, { type: 'application/pdf' });
}
