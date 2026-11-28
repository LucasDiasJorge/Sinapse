import * as db from '../lib/db.js';
import { withStatus, withProgressReset, nextReview } from '../lib/insights.js';
import { hintKeyForItem } from '../lib/classifier.js';
import { categorizeNote } from '../lib/notes.js';
import { todayKey } from '../lib/util.js';

export const state = { meta: null, items: new Map(), projects: new Map(), notes: new Map() };

const listeners = new Set();
const contentCache = new Map();
const ownContentWrites = new Set();

/** change: { items: id[], projects: id[], notes: id[], contents: id[], meta: bool, local: bool, origin: string } */
function emit(change) {
  const full = { items: [], projects: [], notes: [], contents: [], meta: false, local: false, origin: '', ...change };
  for (const fn of listeners) {
    try {
      fn(full);
    } catch (e) {
      console.error('Sinapse: erro ao atualizar a tela', e);
    }
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function loadState() {
  const { meta, items, projects, notes } = await db.loadAll();
  state.meta = meta;
  state.items = new Map(items.map((it) => [it.id, it]));
  state.projects = new Map(projects.map((p) => [p.id, p]));
  state.notes = new Map(notes.map((n) => [n.id, n]));
  contentCache.clear();
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function onStorageChanged(changes, area) {
  if (area !== 'local') return;
  const change = { items: [], projects: [], notes: [], contents: [], meta: false };
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (key === 'meta') {
      if (!newValue) continue;
      const next = db.normalizeMeta(newValue);
      if (!same(next, state.meta)) {
        state.meta = next;
        change.meta = true;
      }
    } else if (key.startsWith(db.ITEM_PREFIX)) {
      const id = key.slice(db.ITEM_PREFIX.length);
      if (!newValue) {
        if (state.items.delete(id)) change.items.push(id);
        continue;
      }
      const next = db.normalizeItem(newValue);
      if (!same(next, state.items.get(id))) {
        state.items.set(id, next);
        change.items.push(id);
      }
    } else if (key.startsWith(db.PROJECT_PREFIX)) {
      const id = key.slice(db.PROJECT_PREFIX.length);
      if (!newValue) {
        if (state.projects.delete(id)) change.projects.push(id);
        continue;
      }
      const next = db.normalizeProject(newValue);
      if (!same(next, state.projects.get(id))) {
        state.projects.set(id, next);
        change.projects.push(id);
      }
    } else if (key.startsWith(db.NOTE_PREFIX)) {
      // A janela de anotação grava direto no storage: a aba Anotações acompanha sem recarregar.
      const id = key.slice(db.NOTE_PREFIX.length);
      if (!newValue) {
        if (state.notes.delete(id)) change.notes.push(id);
        continue;
      }
      const next = db.normalizeNote(newValue);
      if (!same(next, state.notes.get(id))) {
        state.notes.set(id, next);
        change.notes.push(id);
      }
    } else if (key.startsWith(db.CONTENT_PREFIX)) {
      const id = key.slice(db.CONTENT_PREFIX.length);
      contentCache.delete(id);
      if (ownContentWrites.delete(id)) continue;
      change.contents.push(id);
    }
  }
  if (change.items.length || change.projects.length || change.notes.length || change.contents.length || change.meta) emit(change);
}

export async function init() {
  await loadState();
  chrome.storage.onChanged.addListener(onStorageChanged);
}

export async function reload() {
  await loadState();
  emit({ items: [...state.items.keys()], projects: [...state.projects.keys()], notes: [...state.notes.keys()], meta: true });
}

// ---------- leitura ----------

export const allItems = () => [...state.items.values()];
export const allProjects = () => [...state.projects.values()];
export const allNotes = () => [...state.notes.values()];
export const getItem = (id) => state.items.get(id) || null;
export const getProject = (id) => state.projects.get(id) || null;
export const getNote = (id) => state.notes.get(id) || null;
export const settings = () => state.meta.settings;

export function category(id) {
  return state.meta.categories.find((c) => c.id === id) || state.meta.categories.find((c) => c.id === 'outros') || state.meta.categories[0];
}

export async function getContent(id) {
  if (!contentCache.has(id)) contentCache.set(id, await db.getContent(id));
  return contentCache.get(id);
}

/** Resolve [[id]] ou [[Título]] para um item. */
export function resolveItemRef(target) {
  if (state.items.has(target)) return state.items.get(target);
  const wanted = target.trim().toLowerCase();
  return allItems().find((it) => it.title.trim().toLowerCase() === wanted) || null;
}

export const projectsOfItem = (id) => allProjects().filter((p) => p.itemIds.includes(id));

// ---------- escrita ----------

/** touch: false para marcas passivas (abrir, ver, revisar cartões): não contam como edição na mesclagem entre máquinas. */
export async function updateItem(id, patch, origin = '', { touch = true } = {}) {
  const current = state.items.get(id);
  if (!current) return null;
  const changes = typeof patch === 'function' ? patch(current) : patch;
  const next = db.normalizeItem({ ...current, ...changes, updatedAt: touch ? Date.now() : current.updatedAt });
  state.items.set(id, next);
  emit({ items: [id], origin, local: true });
  // Os ouvintes podem ter atualizado o item de novo (ex.: salvar notas pendentes): grava o estado mais recente,
  // senão este retrato antigo chegaria ao storage depois e desfaria a outra alteração.
  const latest = state.items.get(id);
  if (latest) await db.putItem(latest);
  return latest || next;
}

/** Aplica patches[id] em vários itens com uma gravação e um aviso só (ex.: notas da IA para a biblioteca inteira). touch: como em updateItem. */
export async function updateItems(patches, origin = '', { touch = true } = {}) {
  const now = Date.now();
  const changed = [];
  for (const [id, patch] of Object.entries(patches)) {
    const current = state.items.get(id);
    if (!current) continue;
    const next = db.normalizeItem({ ...current, ...patch, updatedAt: touch ? now : current.updatedAt });
    state.items.set(id, next);
    changed.push(next);
  }
  if (!changed.length) return [];
  emit({ items: changed.map((it) => it.id), origin, local: true });
  // Grava o estado mais recente: os ouvintes podem ter mexido nos itens (ou excluído algum) durante o aviso.
  return db.putItems(changed.map((it) => state.items.get(it.id)).filter(Boolean));
}

export async function addItem(item, content = null) {
  const normalized = db.normalizeItem(item);
  state.items.set(normalized.id, normalized);
  emit({ items: [normalized.id], local: true });
  const latest = state.items.get(normalized.id);
  if (latest) await db.putItem(latest);
  if (content) await saveContent(normalized.id, content);
  return latest || normalized;
}

export async function deleteItems(ids) {
  for (const id of ids) {
    state.items.delete(id);
    contentCache.delete(id);
  }
  emit({ items: ids, local: true });
  await db.deleteItems(ids);
}

export async function saveContent(id, patch) {
  ownContentWrites.add(id);
  const next = await db.saveContent(id, patch);
  contentCache.set(id, next);
  return next;
}

export async function updateMeta(mutator, origin = '') {
  const draft = structuredClone(state.meta);
  mutator(draft);
  state.meta = db.normalizeMeta(draft);
  emit({ meta: true, origin, local: true });
  await db.saveMeta(state.meta);
}

export const updateSettings = (patch, origin = 'settings') => updateMeta((m) => Object.assign(m.settings, patch), origin);

export function logStudyTime(seconds) {
  if (seconds <= 0) return Promise.resolve();
  return updateMeta((m) => {
    const key = todayKey();
    m.studyLog[key] = (Number(m.studyLog[key]) || 0) + Math.round(seconds);
  }, 'focus');
}

export async function saveProject(project, origin = '') {
  const normalized = db.normalizeProject({ ...project, updatedAt: Date.now() });
  state.projects.set(normalized.id, normalized);
  emit({ projects: [normalized.id], origin, local: true });
  const latest = state.projects.get(normalized.id);
  if (latest) await db.putProject(latest);
  return latest || normalized;
}

export async function updateProject(id, patch, origin = '') {
  const current = state.projects.get(id);
  if (!current) return null;
  const changes = typeof patch === 'function' ? patch(current) : patch;
  return saveProject({ ...current, ...changes }, origin);
}

export async function deleteProject(id) {
  state.projects.delete(id);
  emit({ projects: [id], local: true });
  await db.deleteProject(id);
}

// ---------- anotações ----------

/** Grava a anotação; com a área ainda automática, ela é sugerida de novo pelo texto. */
export async function saveNote(note, origin = '') {
  const normalized = db.normalizeNote(categorizeNote(db.normalizeNote({ ...note, updatedAt: Date.now() }), state.meta));
  state.notes.set(normalized.id, normalized);
  emit({ notes: [normalized.id], origin, local: true });
  const latest = state.notes.get(normalized.id);
  if (latest) await db.putNote(latest);
  return latest || normalized;
}

export async function updateNote(id, patch, origin = '') {
  const current = state.notes.get(id);
  if (!current) return null;
  return saveNote({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }, origin);
}

export async function deleteNote(id) {
  state.notes.delete(id);
  emit({ notes: [id], local: true });
  await db.deleteNote(id);
}

// ---------- ações de estudo ----------

export const setStatus = (id, status, origin = '') => updateItem(id, (cur) => withStatus(cur, status, state.meta.settings), origin);

/** Liga/desliga um status: clicar de novo em "Estudado" ou "Descartável" volta para "A estudar". */
export const toggleStatus = (id, status, origin = '') =>
  updateItem(id, (cur) => withStatus(cur, cur.status === status ? 'todo' : status, state.meta.settings), origin);

export const resetProgress = (id, origin = '') => updateItem(id, (cur) => withProgressReset(cur, state.meta.settings), origin);

export const toggleImportant = (id, origin = '') => updateItem(id, (cur) => ({ important: !cur.important }), origin);

export const markReviewed = (id) => updateItem(id, (cur) => ({ review: nextReview(cur, state.meta.settings) }));

export async function setCategory(id, categoryId, origin = '') {
  const item = await updateItem(id, { category: categoryId, categorySource: 'user' }, origin);
  const key = item ? hintKeyForItem(item) : '';
  if (key && state.meta.hints[key] !== categoryId) await updateMeta((m) => (m.hints[key] = categoryId), 'hints');
  return item;
}
