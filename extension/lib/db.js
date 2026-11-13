import { uid, normalizeUrl, hostOf, isHttpUrl, clamp, uniqueStrings } from './util.js';
import { DEFAULT_CATEGORIES, STATUSES, TYPES, FALLBACK_CATEGORY } from './taxonomy.js';
import { DEFAULT_PROMPT_TEMPLATE } from './prompt.js';

export const APP_ID = 'estudoteca';
export const SCHEMA_VERSION = 1;

const META_KEY = 'meta';
export const ITEM_PREFIX = 'item:';
export const CONTENT_PREFIX = 'content:';
export const PROJECT_PREFIX = 'project:';

const STATUS_IDS = new Set(STATUSES.map((s) => s.id));
const TYPE_IDS = new Set(TYPES.map((t) => t.id));
export const PROJECT_STATUSES = [
  { id: 'idea', label: 'Ideia' },
  { id: 'active', label: 'Em andamento' },
  { id: 'done', label: 'Concluído' },
];

export const DEFAULT_SETTINGS = Object.freeze({
  aiProvider: 'claude',
  autoSend: true,
  maxPromptChars: 30000,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  focusMinutes: 25,
  breakMinutes: 5,
  reviewEnabled: true,
  reviewIntervals: [3, 7, 21, 60],
  wipLimit: 3,
  closeTabsAfterBulk: false,
  skipPinnedTabs: true,
  transcriptLangs: 'pt, en',
  focusCategories: [],
  readerFontSize: 18,
  theme: 'dark',
});

const storage = () => chrome.storage.local;

// ---------- normalização ----------

function normalizeCategory(raw) {
  return {
    id: String(raw.id || uid('cat')),
    name: String(raw.name || 'Sem nome').slice(0, 80),
    icon: String(raw.icon || '📁').slice(0, 8),
    color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#64748b',
    keywords: uniqueStrings(raw.keywords),
    patterns: Array.isArray(raw.patterns) ? raw.patterns.filter((p) => typeof p === 'string') : [],
    subcategories: (Array.isArray(raw.subcategories) ? raw.subcategories : [])
      .filter((s) => s && String(s.name || '').trim())
      .map((s) => ({ name: String(s.name).trim().slice(0, 80), keywords: uniqueStrings(s.keywords) })),
  };
}

export function normalizeMeta(raw = {}) {
  const meta = { ...raw };
  meta.schemaVersion = SCHEMA_VERSION;
  meta.createdAt = Number(meta.createdAt) || Date.now();
  meta.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(meta.settings || {}) };
  if (!Array.isArray(meta.settings.reviewIntervals) || !meta.settings.reviewIntervals.length) {
    meta.settings.reviewIntervals = [...DEFAULT_SETTINGS.reviewIntervals];
  }
  const categories = Array.isArray(meta.categories) && meta.categories.length ? meta.categories : structuredClone(DEFAULT_CATEGORIES);
  meta.categories = categories.map(normalizeCategory);
  if (!meta.categories.some((c) => c.id === FALLBACK_CATEGORY)) {
    meta.categories.push(normalizeCategory(DEFAULT_CATEGORIES.find((c) => c.id === FALLBACK_CATEGORY)));
  }
  meta.hints = meta.hints && typeof meta.hints === 'object' ? meta.hints : {};
  meta.studyLog = meta.studyLog && typeof meta.studyLog === 'object' ? meta.studyLog : {};
  return meta;
}

export function normalizeItem(raw = {}) {
  const it = { ...raw };
  it.id = String(it.id || uid('itm'));
  it.url = String(it.url || '');
  it.canonicalUrl = normalizeUrl(it.url);
  it.title = String(it.title || it.url || 'Sem título').trim().slice(0, 500);
  it.provisionalTitle = !!it.provisionalTitle;
  it.description = String(it.description || '').slice(0, 5000);
  it.type = TYPE_IDS.has(it.type) ? it.type : 'article';
  it.category = String(it.category || FALLBACK_CATEGORY);
  it.categorySource = it.categorySource === 'user' ? 'user' : 'auto';
  it.subcategories = uniqueStrings(it.subcategories).slice(0, 12);
  it.status = STATUS_IDS.has(it.status) ? it.status : 'todo';
  it.important = !!it.important;
  it.triaged = !!it.triaged;
  const minutes = Number(it.estimatedMinutes);
  it.estimatedMinutes = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
  const progress = it.progress || {};
  it.progress = {
    percent: clamp(Number(progress.percent) || 0, 0, 100),
    position: Math.max(0, Number(progress.position) || 0),
    scroll: clamp(Number(progress.scroll) || 0, 0, 1),
  };
  it.lessons = (Array.isArray(it.lessons) ? it.lessons : [])
    .filter((l) => l && String(l.title || '').trim())
    .map((l) => ({ id: String(l.id || uid('lsn')), title: String(l.title).trim().slice(0, 300), done: !!l.done }));
  it.notes = String(it.notes || '');
  it.summary = String(it.summary || '');
  it.highlights = (Array.isArray(it.highlights) ? it.highlights : [])
    .filter((h) => h && String(h.text || '').trim())
    .map((h) => ({
      id: String(h.id || uid('hl')),
      text: String(h.text).slice(0, 5000),
      source: h.source === 'transcript' ? 'transcript' : 'article',
      createdAt: Number(h.createdAt) || Date.now(),
    }));
  it.links = uniqueStrings(it.links).filter((id) => id !== it.id);
  const source = it.source && typeof it.source === 'object' ? it.source : {};
  it.source = { domain: hostOf(it.url), siteName: String(source.siteName || ''), author: String(source.author || '') };
  it.video = it.video && typeof it.video === 'object' && it.video.id
    ? { platform: it.video.platform || 'youtube', id: String(it.video.id), playlistId: it.video.playlistId || null, durationSec: Number(it.video.durationSec) || 0 }
    : it.video && it.video.playlistId
      ? { platform: 'youtube', id: null, playlistId: String(it.video.playlistId), durationSec: 0 }
      : null;
  it.thumbnail = isHttpUrl(it.thumbnail) ? it.thumbnail : '';
  it.hasArticle = !!it.hasArticle;
  it.hasTranscript = !!it.hasTranscript;
  it.review = it.review && typeof it.review === 'object' && Number(it.review.nextAt)
    ? { stage: Math.max(0, Number(it.review.stage) || 0), nextAt: Number(it.review.nextAt) }
    : null;
  it.timeSpentSec = Math.max(0, Math.round(Number(it.timeSpentSec) || 0));
  it.openedAt = Number(it.openedAt) || null;
  it.studiedAt = Number(it.studiedAt) || null;
  it.createdAt = Number(it.createdAt) || Date.now();
  it.updatedAt = Number(it.updatedAt) || it.createdAt;
  return it;
}

export function normalizeProject(raw = {}) {
  return {
    id: String(raw.id || uid('prj')),
    name: String(raw.name || 'Novo projeto').trim().slice(0, 200),
    description: String(raw.description || ''),
    goal: String(raw.goal || ''),
    status: PROJECT_STATUSES.some((s) => s.id === raw.status) ? raw.status : 'idea',
    repoUrl: isHttpUrl(raw.repoUrl) ? raw.repoUrl : '',
    itemIds: uniqueStrings(raw.itemIds),
    tasks: (Array.isArray(raw.tasks) ? raw.tasks : [])
      .filter((t) => t && String(t.text || '').trim())
      .map((t) => ({ id: String(t.id || uid('tsk')), text: String(t.text).trim().slice(0, 500), done: !!t.done })),
    notes: String(raw.notes || ''),
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function createItem(data = {}) {
  const now = Date.now();
  return normalizeItem({ ...data, id: uid('itm'), createdAt: now, updatedAt: now });
}

export function createProject(data = {}) {
  const now = Date.now();
  return normalizeProject({ ...data, id: uid('prj'), createdAt: now, updatedAt: now });
}

// ---------- leitura e escrita ----------

async function allKeys() {
  if (typeof storage().getKeys === 'function') return storage().getKeys();
  return Object.keys(await storage().get(null));
}

async function listByPrefix(prefix, normalize) {
  const keys = (await allKeys()).filter((k) => k.startsWith(prefix));
  if (!keys.length) return [];
  const data = await storage().get(keys);
  return keys.map((k) => data[k]).filter(Boolean).map(normalize);
}

export async function getMeta() {
  const { [META_KEY]: raw } = await storage().get(META_KEY);
  if (raw) return normalizeMeta(raw);
  const meta = normalizeMeta({});
  await storage().set({ [META_KEY]: meta });
  return meta;
}

export async function saveMeta(meta) {
  const normalized = normalizeMeta(meta);
  await storage().set({ [META_KEY]: normalized });
  return normalized;
}

/** Lembra a categoria escolhida pelo usuário para uma fonte (canal, autor ou domínio). */
export async function rememberHint(key, categoryId) {
  if (!key || !categoryId) return;
  const meta = await getMeta();
  if (meta.hints[key] === categoryId) return;
  meta.hints[key] = categoryId;
  await saveMeta(meta);
}

export const listItems = () => listByPrefix(ITEM_PREFIX, normalizeItem);
export const listProjects = () => listByPrefix(PROJECT_PREFIX, normalizeProject);

export async function loadAll() {
  const [meta, items, projects] = await Promise.all([getMeta(), listItems(), listProjects()]);
  return { meta, items, projects };
}

export async function getItem(id) {
  const key = ITEM_PREFIX + id;
  const { [key]: raw } = await storage().get(key);
  return raw ? normalizeItem(raw) : null;
}

/** Grava o item como está (o chamador define updatedAt). */
export async function putItem(item) {
  const normalized = normalizeItem(item);
  await storage().set({ [ITEM_PREFIX + normalized.id]: normalized });
  return normalized;
}

export async function saveItem(item) {
  return putItem({ ...item, updatedAt: Date.now() });
}

export async function findItemByUrl(url) {
  const canonical = normalizeUrl(url);
  return (await listItems()).find((it) => it.canonicalUrl === canonical) || null;
}

export async function deleteItems(ids) {
  const idSet = new Set(ids);
  if (!idSet.size) return;
  await storage().remove([...idSet].flatMap((id) => [ITEM_PREFIX + id, CONTENT_PREFIX + id]));
  const [items, projects] = await Promise.all([listItems(), listProjects()]);
  const writes = {};
  const now = Date.now();
  for (const it of items) {
    if (it.links.some((l) => idSet.has(l))) writes[ITEM_PREFIX + it.id] = { ...it, links: it.links.filter((l) => !idSet.has(l)), updatedAt: now };
  }
  for (const p of projects) {
    if (p.itemIds.some((l) => idSet.has(l))) writes[PROJECT_PREFIX + p.id] = { ...p, itemIds: p.itemIds.filter((l) => !idSet.has(l)), updatedAt: now };
  }
  if (Object.keys(writes).length) await storage().set(writes);
}

export async function getContent(id) {
  const key = CONTENT_PREFIX + id;
  const { [key]: raw } = await storage().get(key);
  return raw || null;
}

/** Mescla o patch no conteúdo pesado (artigo e/ou transcrição) do item. */
export async function saveContent(id, patch) {
  const current = (await getContent(id)) || {};
  const next = { ...current, ...patch, updatedAt: Date.now() };
  for (const key of Object.keys(patch)) if (patch[key] == null) delete next[key];
  await storage().set({ [CONTENT_PREFIX + id]: next });
  return next;
}

export async function putProject(project) {
  const normalized = normalizeProject(project);
  await storage().set({ [PROJECT_PREFIX + normalized.id]: normalized });
  return normalized;
}

export async function deleteProject(id) {
  await storage().remove(PROJECT_PREFIX + id);
}

export async function clearAll() {
  await storage().clear();
}

export async function bytesInUse() {
  return storage().getBytesInUse(null);
}

// ---------- exportação e importação ----------

export async function exportData({ includeContent = true } = {}) {
  const { meta, items, projects } = await loadAll();
  const data = {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: { settings: meta.settings, categories: meta.categories, hints: meta.hints, studyLog: meta.studyLog },
    items,
    projects,
  };
  if (includeContent && items.length) {
    const raw = await storage().get(items.map((it) => CONTENT_PREFIX + it.id));
    data.contents = {};
    for (const it of items) if (raw[CONTENT_PREFIX + it.id]) data.contents[it.id] = raw[CONTENT_PREFIX + it.id];
  }
  return data;
}

export function inspectImport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('O arquivo não contém um objeto JSON.');
  if (data.app !== APP_ID) throw new Error('Este JSON não foi exportado pela Estudoteca.');
  if (!Array.isArray(data.items)) throw new Error('O arquivo não tem a lista de itens.');
  if ((Number(data.schemaVersion) || 1) > SCHEMA_VERSION) throw new Error('O arquivo veio de uma versão mais nova da Estudoteca. Atualize a extensão antes de importar.');
  return {
    items: data.items.length,
    projects: Array.isArray(data.projects) ? data.projects.length : 0,
    contents: data.contents && typeof data.contents === 'object' ? Object.keys(data.contents).length : 0,
    exportedAt: data.exportedAt || '',
  };
}

/** Junta dois textos sem perder nada: se um contém o outro, fica o maior; senão, concatena. */
function mergeText(newer, older) {
  const a = String(newer || '');
  const b = String(older || '');
  if (!b.trim() || a.includes(b.trim())) return a;
  if (!a.trim() || b.includes(a.trim())) return b;
  return `${a}\n\n---\n_Mesclado de outra máquina:_\n\n${b}`;
}

function mergeById(newer, older) {
  const map = new Map(older.map((x) => [x.id, x]));
  for (const x of newer) map.set(x.id, x);
  return [...map.values()];
}

function mergeItems(local, incoming) {
  const newer = incoming.updatedAt > local.updatedAt ? incoming : local;
  const older = newer === incoming ? local : incoming;
  const merged = normalizeItem({
    ...newer,
    id: local.id,
    subcategories: uniqueStrings([...newer.subcategories, ...older.subcategories]).slice(0, 12),
    links: uniqueStrings([...newer.links, ...older.links]),
    highlights: mergeById(newer.highlights, older.highlights),
    lessons: newer.lessons.length ? newer.lessons : older.lessons,
    notes: mergeText(newer.notes, older.notes),
    summary: mergeText(newer.summary, older.summary),
    timeSpentSec: Math.max(local.timeSpentSec, incoming.timeSpentSec),
    createdAt: Math.min(local.createdAt, incoming.createdAt),
    openedAt: Math.max(local.openedAt || 0, incoming.openedAt || 0) || null,
    hasArticle: local.hasArticle || incoming.hasArticle,
    hasTranscript: local.hasTranscript || incoming.hasTranscript,
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
  });
  return JSON.stringify(merged) === JSON.stringify(local) ? null : merged;
}

function mergeProjects(local, incoming) {
  const newer = incoming.updatedAt > local.updatedAt ? incoming : local;
  const older = newer === incoming ? local : incoming;
  const merged = normalizeProject({
    ...newer,
    id: local.id,
    itemIds: uniqueStrings([...newer.itemIds, ...older.itemIds]),
    tasks: mergeById(newer.tasks, older.tasks),
    notes: mergeText(newer.notes, older.notes),
    createdAt: Math.min(local.createdAt, incoming.createdAt),
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
  });
  return JSON.stringify(merged) === JSON.stringify(local) ? null : merged;
}

function mergeMeta(local, incoming = {}) {
  const meta = normalizeMeta(local);
  for (const raw of Array.isArray(incoming.categories) ? incoming.categories : []) {
    const cat = normalizeCategory(raw);
    const existing = meta.categories.find((c) => c.id === cat.id);
    if (!existing) {
      meta.categories.splice(Math.max(0, meta.categories.length - 1), 0, cat);
      continue;
    }
    existing.keywords = uniqueStrings([...existing.keywords, ...cat.keywords]);
    for (const s of cat.subcategories) {
      const mine = existing.subcategories.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
      if (mine) mine.keywords = uniqueStrings([...mine.keywords, ...s.keywords]);
      else existing.subcategories.push(s);
    }
  }
  meta.hints = { ...(incoming.hints || {}), ...meta.hints };
  for (const [day, seconds] of Object.entries(incoming.studyLog || {})) {
    meta.studyLog[day] = Math.max(Number(meta.studyLog[day]) || 0, Number(seconds) || 0);
  }
  return meta;
}

/**
 * Importa um backup. mode 'merge' mescla sem apagar nada (itens casados por id ou URL);
 * mode 'replace' apaga a base local e grava o arquivo.
 */
export async function importData(data, { mode = 'merge' } = {}) {
  inspectImport(data);
  const incomingItems = data.items.map(normalizeItem);
  const incomingProjects = (Array.isArray(data.projects) ? data.projects : []).map(normalizeProject);
  const contents = data.contents && typeof data.contents === 'object' ? data.contents : {};
  const summary = { mode, added: 0, updated: 0, unchanged: 0, projectsAdded: 0, projectsUpdated: 0, contents: 0 };

  if (mode === 'replace') {
    const writes = { [META_KEY]: normalizeMeta({ ...(data.meta || {}), createdAt: Date.now() }) };
    for (const it of incomingItems) writes[ITEM_PREFIX + it.id] = it;
    for (const p of incomingProjects) writes[PROJECT_PREFIX + p.id] = p;
    for (const [id, c] of Object.entries(contents)) {
      if (writes[ITEM_PREFIX + id] && c && typeof c === 'object') {
        writes[CONTENT_PREFIX + id] = c;
        summary.contents++;
      }
    }
    await clearAll();
    await storage().set(writes);
    summary.added = incomingItems.length;
    summary.projectsAdded = incomingProjects.length;
    return summary;
  }

  const { meta, items, projects } = await loadAll();
  const original = new Map(items.map((it) => [it.id, it]));
  const byId = new Map(original);
  const byUrl = new Map(items.map((it) => [it.canonicalUrl, it]));

  // 1ª passada: casa cada item do arquivo com um local (mesmo id ou mesma URL) para saber o id final.
  const idMap = new Map();
  for (const incoming of incomingItems) {
    const match = byId.get(incoming.id) || byUrl.get(incoming.canonicalUrl);
    idMap.set(incoming.id, match ? match.id : incoming.id);
    if (!match) {
      byId.set(incoming.id, incoming);
      byUrl.set(incoming.canonicalUrl, incoming);
    }
  }
  // Notas citam outros itens como [[id|título]]: troca os ids do arquivo pelos ids locais antes de mesclar.
  const remaps = [...idMap].filter(([from, to]) => from !== to);
  const remapRefs = (text) => remaps.reduce((acc, [from, to]) => acc.split(`[[${from}`).join(`[[${to}`), String(text || ''));

  // 2ª passada: adiciona ou mescla.
  const writtenItems = new Map();
  for (const raw of incomingItems) {
    const targetId = idMap.get(raw.id);
    const incoming = normalizeItem({
      ...raw,
      id: targetId,
      notes: remapRefs(raw.notes),
      summary: remapRefs(raw.summary),
      links: raw.links.map((l) => idMap.get(l) || l),
    });
    const base = original.get(targetId) || writtenItems.get(targetId);
    if (!base) {
      writtenItems.set(targetId, incoming);
      summary.added++;
      continue;
    }
    const merged = mergeItems(base, incoming);
    if (merged) {
      writtenItems.set(targetId, merged);
      if (original.has(targetId)) summary.updated++;
    } else if (original.has(targetId)) {
      summary.unchanged++;
    }
  }

  const writes = {};
  for (const it of writtenItems.values()) {
    it.links = uniqueStrings(it.links).filter((l) => l !== it.id && byId.has(l));
    writes[ITEM_PREFIX + it.id] = it;
  }

  const contentEntries = Object.entries(contents).filter(([id, c]) => idMap.has(id) && c && typeof c === 'object');
  if (contentEntries.length) {
    const localContents = await storage().get(contentEntries.map(([id]) => CONTENT_PREFIX + idMap.get(id)));
    for (const [id, c] of contentEntries) {
      const key = CONTENT_PREFIX + idMap.get(id);
      const current = localContents[key];
      if (!current) {
        writes[key] = c;
        summary.contents++;
      } else {
        const next = { ...c, ...current };
        if (JSON.stringify(next) !== JSON.stringify(current)) {
          writes[key] = next;
          summary.contents++;
        }
      }
    }
  }

  const projectsById = new Map(projects.map((p) => [p.id, p]));
  for (const incoming of incomingProjects) {
    incoming.itemIds = uniqueStrings(incoming.itemIds.map((l) => idMap.get(l) || l)).filter((l) => byId.has(l));
    incoming.notes = remapRefs(incoming.notes);
    const local = projectsById.get(incoming.id);
    if (!local) {
      writes[PROJECT_PREFIX + incoming.id] = incoming;
      summary.projectsAdded++;
      continue;
    }
    const merged = mergeProjects(local, incoming);
    if (merged) {
      writes[PROJECT_PREFIX + local.id] = merged;
      summary.projectsUpdated++;
    }
  }

  writes[META_KEY] = mergeMeta(meta, data.meta);
  await storage().set(writes);
  return summary;
}
