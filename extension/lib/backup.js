import * as db from './db.js';
import { getFile, putFile, deleteFiles, listFileIds, fileIdsOfItem, pruneOrphanFiles } from './files.js';
import { createZip, readZip, isZip } from './zip.js';
import { parseFlashcards } from './flashcards.js';
import { normalizeUrl, uid } from './util.js';

const DATA_ENTRY = 'estudoteca.json';
const FILE_PREFIX = 'files/';
export const MATERIALS_PACK = 'materials';

/** Backup completo (.zip com PDFs, vídeos e áudios) ou só os dados (.json). */
export async function exportBackup({ includeContent = true, includeFiles = true } = {}) {
  const data = await db.exportData({ includeContent });
  if (!includeFiles) {
    return { blob: new Blob([JSON.stringify(data, null, includeContent ? 0 : 2)], { type: 'application/json' }), extension: 'json', files: 0, missing: 0, data };
  }
  const entries = [{ name: DATA_ENTRY, data: JSON.stringify(data) }];
  let missing = 0;
  for (const id of new Set(data.items.flatMap(fileIdsOfItem))) {
    const record = await getFile(id);
    if (record?.blob) entries.push({ name: FILE_PREFIX + id, data: record.blob });
    else missing++;
  }
  return { blob: await createZip(entries), extension: 'zip', files: entries.length - 1, missing, data };
}

/** Lê um backup (.zip ou .json) e devolve os dados e, se houver, o acesso aos arquivos. */
export async function readBackup(file) {
  if (await isZip(file)) {
    const zip = await readZip(file);
    const entry = await zip.read(DATA_ENTRY);
    if (!entry) throw new Error(`O ZIP não tem o ${DATA_ENTRY} da Estudoteca.`);
    let data;
    try {
      data = JSON.parse(await entry.text());
    } catch {
      throw new Error(`O ${DATA_ENTRY} dentro do ZIP está corrompido.`);
    }
    const fileCount = zip.names.filter((n) => n.startsWith(FILE_PREFIX)).length;
    return { data, zip, fileCount };
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('O arquivo não é um JSON nem um ZIP válido.');
  }
  return { data, zip: null, fileCount: 0 };
}

function fileMetadata(items) {
  const meta = new Map();
  for (const it of items) {
    if (it.file) meta.set(it.file.id, { name: it.file.name, type: it.file.mime, sha256: it.file.sha256 });
    for (const m of it.materials) if (m.fileId) meta.set(m.fileId, { name: m.name, type: m.mime, sha256: '' });
  }
  return meta;
}

/** Importa os dados (mesclar ou substituir) e grava os arquivos do ZIP que ainda não existem nesta máquina. */
export async function importBackup({ data, zip }, { mode = 'merge' } = {}) {
  // Só arquivos que já existiam podem virar órfãos: um PDF adicionado enquanto a importação roda não é apagado.
  const before = await listFileIds();
  const summary = await db.importData(data, { mode });
  if (zip) {
    const wanted = fileMetadata(await db.listItems());
    const existing = new Set(await listFileIds());
    for (const name of zip.names) {
      if (!name.startsWith(FILE_PREFIX)) continue;
      const id = name.slice(FILE_PREFIX.length);
      const meta = wanted.get(id);
      if (!meta || existing.has(id)) continue;
      const blob = await zip.read(name);
      await putFile({ id, blob: new Blob([blob], { type: meta.type }), name: meta.name, type: meta.type, size: blob.size, sha256: meta.sha256 });
      summary.files++;
    }
  }
  const items = await db.listItems();
  summary.pruned = await pruneOrphanFiles(items, before);
  const present = new Set(await listFileIds());
  summary.missingFiles = items.flatMap(fileIdsOfItem).filter((id) => !present.has(id)).length;
  return summary;
}

/**
 * Pacote de materiais (contrato para automações, ex.: um script que gera tudo no Gemini Notebook):
 * { app: 'estudoteca', kind: 'materials', items: [{ match: { id | url | sha256 }, notebookUrl?, materials: [...] }] }.
 * Material: { id?, kind: flashcards|summary|video|audio, title?, origin?, tired?, cards?: [{q,a}] | "texto P:/R: ou CSV",
 * text?, file?: "caminho dentro do ZIP", name?, mime?, durationSec? }. Repetir o id substitui o material
 * (nos flashcards, cartões com a mesma pergunta mantêm o progresso da revisão).
 */
export async function importMaterialsPack(data, zip = null) {
  const items = await db.listItems();
  const byId = new Map(items.map((it) => [it.id, it]));
  const byUrl = new Map(items.filter((it) => it.canonicalUrl).map((it) => [it.canonicalUrl, it]));
  // Mesmo PDF em dois itens (o link e o arquivo do disco): fica o sem URL, como na importação de backup.
  const bySha = new Map();
  for (const it of [...items].sort((a, b) => Number(!a.canonicalUrl) - Number(!b.canonicalUrl))) if (it.file?.sha256) bySha.set(it.file.sha256, it);
  const summary = { items: 0, materials: 0, files: 0, notFound: [] };
  for (const entry of Array.isArray(data.items) ? data.items : []) {
    const match = entry.match || {};
    const found = byId.get(match.id) || (match.url && byUrl.get(normalizeUrl(match.url))) || (match.sha256 && bySha.get(match.sha256));
    if (!found) {
      summary.notFound.push(match.url || match.id || match.sha256 || '?');
      continue;
    }
    const now = Date.now();
    const incoming = [];
    for (const raw of Array.isArray(entry.materials) ? entry.materials : []) {
      const material = { origin: 'notebook', ...raw, id: raw.id || uid('mat'), createdAt: now, updatedAt: now };
      if (raw.kind === 'flashcards' && typeof raw.cards === 'string') material.cards = parseFlashcards(raw.cards);
      if ((raw.kind === 'video' || raw.kind === 'audio') && raw.file) {
        const blob = zip ? await zip.read(raw.file) : null;
        if (!blob) continue;
        const fileId = uid('file');
        const mime = raw.mime || (raw.kind === 'audio' ? 'audio/mpeg' : 'video/mp4');
        const name = raw.name || raw.file.split('/').pop();
        await putFile({ id: fileId, blob: new Blob([blob], { type: mime }), name, type: mime, size: blob.size, sha256: '' });
        Object.assign(material, { fileId, name, mime, size: blob.size });
        delete material.file;
        summary.files++;
      }
      incoming.push(material);
    }
    // Relê o item agora: enquanto os arquivos eram gravados, ele pode ter mudado (ou sido excluído).
    const current = await db.getItem(found.id);
    if (!current) {
      await deleteFiles(incoming.map((m) => m.fileId).filter(Boolean));
      summary.notFound.push(match.url || match.id || match.sha256 || '?');
      continue;
    }
    const materials = [...current.materials];
    const replacedFiles = [];
    for (const material of incoming) {
      const index = materials.findIndex((m) => m.id === material.id);
      if (index < 0) {
        materials.push(material);
        continue;
      }
      const previous = materials[index];
      material.createdAt = previous.createdAt;
      if (previous.kind === 'flashcards' && Array.isArray(material.cards)) {
        const progress = new Map(previous.cards.map((c) => [c.q.trim().toLowerCase(), c]));
        material.cards = material.cards.map((c) => {
          const old = progress.get(String(c.q || '').trim().toLowerCase());
          return old ? { ...c, id: old.id, box: old.box, due: old.due, reviewedAt: old.reviewedAt } : c;
        });
      }
      if (previous.fileId && previous.fileId !== material.fileId) replacedFiles.push(previous.fileId);
      materials[index] = material;
    }
    const notebook = entry.notebookUrl ? { url: entry.notebookUrl, requestedAt: current.notebook?.requestedAt || null } : current.notebook;
    await db.putItem({ ...current, materials, notebook, updatedAt: Date.now() });
    if (replacedFiles.length) await deleteFiles(replacedFiles);
    summary.items++;
    summary.materials += incoming.length;
  }
  return summary;
}
