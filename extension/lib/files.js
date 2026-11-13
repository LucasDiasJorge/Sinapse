// PDFs, vídeos e áudios ficam no IndexedDB da extensão; o chrome.storage guarda só os metadados (file, materials).
const DB_NAME = 'estudoteca-files';
const STORE = 'files';
const HASH_LIMIT_BYTES = 150 * 1024 * 1024;
let dbPromise = null;

function openDb() {
  dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

async function run(mode, operation) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result;
    const request = operation(tx.objectStore(STORE));
    if (request) request.onsuccess = () => (result = request.result);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('A gravação do arquivo foi cancelada.'));
  });
}

/** record: { id, blob, name, type, size, sha256, createdAt } */
export const putFile = (record) => run('readwrite', (store) => store.put({ createdAt: Date.now(), ...record }));
export const getFile = (id) => run('readonly', (store) => store.get(id));
export const listFileIds = () => run('readonly', (store) => store.getAllKeys());
export const clearFiles = () => run('readwrite', (store) => store.clear());
export const deleteFiles = (ids) =>
  run('readwrite', (store) => {
    for (const id of ids) store.delete(id);
  });

/** Impressão digital do arquivo para não guardar o mesmo PDF duas vezes (arquivos enormes usam nome + tamanho). */
export async function fingerprint(blob, name = '') {
  if (blob.size > HASH_LIMIT_BYTES) return `size:${blob.size}:${name}`;
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const fileIdsOfItem = (item) => [item.file?.id, ...(item.materials || []).map((m) => m.fileId)].filter(Boolean);

/** Remove arquivos que nenhum item referencia. among: considera só esses ids (os que já existiam antes de uma importação). */
export async function pruneOrphanFiles(items, among = null) {
  const used = new Set(items.flatMap(fileIdsOfItem));
  const orphans = (among || (await listFileIds())).filter((id) => !used.has(id));
  if (orphans.length) await deleteFiles(orphans);
  return orphans.length;
}
