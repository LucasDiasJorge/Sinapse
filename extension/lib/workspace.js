// Biblioteca ↔ arquivos da pasta de dados do workspace: um JSON por estudo, projeto, anotação e texto capturado, para
// o Git mostrar diffs pequenos e mesclar por arquivo. Funções puras: quem lê e grava é o host local (app/sync.js).
// Um item excluído não some da pasta: o arquivo dele vira uma lápide ({ id, deleted, updatedAt }), que leva a
// exclusão para as outras máquinas.

export const LIBRARY_DIR = 'library';
export const META_FILE = `${LIBRARY_DIR}/meta.json`;
const DIRS = { items: `${LIBRARY_DIR}/items`, projects: `${LIBRARY_DIR}/projects`, notes: `${LIBRARY_DIR}/notes`, contents: `${LIBRARY_DIR}/contents` };

/** Nome de arquivo para um id: minúsculas, números, "-" e "_" ficam; o resto vira ~hex (o Windows não diferencia maiúsculas). */
export const fileNameOf = (id) => String(id).replace(/[^a-z0-9_-]/g, (char) => `~${char.codePointAt(0).toString(16)}`) || '~';

const sortKeys = (value) => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
};

/** JSON estável (chaves em ordem alfabética, 2 espaços): o mesmo dado gera sempre o mesmo arquivo. */
export const stableJson = (value) => `${JSON.stringify(sortKeys(value), null, 2)}\n`;

// Acima disso, o texto vai para a pasta sem as imagens embutidas: um livro em Markdown com figuras passa de 64 MB, o
// limite de uma mensagem do Chrome ao host (e o GitHub recusa arquivos acima de 100 MB).
const MAX_HTML_WITH_IMAGES = 10_000_000;
const EMBEDDED_IMAGE = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]*/gi;

/** O texto capturado como vai para a pasta. As imagens tiradas continuam na base desta máquina. */
function contentToSend(content) {
  const html = content?.article?.html;
  if (typeof html !== 'string' || html.length <= MAX_HTML_WITH_IMAGES) return content;
  return { ...content, article: { ...content.article, html: html.replace(EMBEDDED_IMAGE, '') } };
}

const emptyTombstones = () => ({ items: {}, projects: {}, notes: {} });

/** Une duas listas de lápides; para o mesmo id, vale a exclusão mais recente. */
export function mergeTombstones(a = emptyTombstones(), b = emptyTombstones()) {
  const merged = emptyTombstones();
  for (const kind of Object.keys(merged)) {
    for (const [id, at] of [...Object.entries(a[kind] ?? {}), ...Object.entries(b[kind] ?? {})]) merged[kind][id] = Math.max(merged[kind][id] ?? 0, Number(at) || 0);
  }
  return merged;
}

/**
 * Arquivos da biblioteca: { caminho: texto }. data é o resultado de db.exportData. Lápide de id que existe é
 * ignorada: o item foi recriado.
 */
export function libraryToFiles({ meta, items, projects = [], notes = [], contents = {} }, tombstones = emptyTombstones()) {
  const files = { [META_FILE]: stableJson(meta) };
  const write = (dir, list, graves) => {
    const live = new Set(list.map((entry) => entry.id));
    for (const entry of list) files[`${dir}/${fileNameOf(entry.id)}.json`] = stableJson(entry);
    for (const [id, updatedAt] of Object.entries(graves ?? {})) if (!live.has(id)) files[`${dir}/${fileNameOf(id)}.json`] = stableJson({ id, deleted: true, updatedAt });
    return live;
  };
  const live = write(DIRS.items, items, tombstones.items);
  write(DIRS.projects, projects, tombstones.projects);
  write(DIRS.notes, notes, tombstones.notes);
  for (const [id, content] of Object.entries(contents)) if (live.has(id)) files[`${DIRS.contents}/${fileNameOf(id)}.json`] = stableJson({ id, content: contentToSend(content) });
  return files;
}

/** O inverso: arquivos lidos da pasta → dados para db.importData, lápides e os arquivos que não deu para ler. */
export function filesToLibrary(files) {
  const out = { meta: null, items: [], projects: [], notes: [], contents: {}, tombstones: emptyTombstones(), unreadable: [] };
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith(`${LIBRARY_DIR}/`) || !path.endsWith('.json')) continue;
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      out.unreadable.push(path);
      continue;
    }
    const kind = Object.keys(DIRS).find((key) => path.startsWith(`${DIRS[key]}/`));
    if (path === META_FILE) out.meta = value;
    else if (!kind || !value || typeof value.id !== 'string') out.unreadable.push(path);
    else if (kind === 'contents') out.contents[value.id] = value.content;
    else if (value.deleted) out.tombstones[kind][value.id] = Number(value.updatedAt) || 0;
    else out[kind].push(value);
  }
  return out;
}

/**
 * Cruza o que veio da pasta com o que há aqui, para itens ou projetos:
 * - accept: o que entra (fica de fora o que foi excluído aqui depois da última edição de lá);
 * - remove: ids a excluir aqui (excluídos lá depois da última edição daqui).
 * local: Map id → updatedAt. Edição mais nova que a exclusão ganha: o item volta.
 */
export function reconcile(incoming, incomingGraves, local, localGraves) {
  return {
    accept: incoming.filter((entry) => !((localGraves[entry.id] ?? -1) >= entry.updatedAt)),
    remove: Object.entries(incomingGraves)
      .filter(([id, at]) => local.has(id) && local.get(id) <= at)
      .map(([id]) => id),
  };
}

/** Os arquivos dos estudos, projetos e anotações que a base daqui conhece, vivos ou excluídos. */
export function knownFiles({ items = [], projects = [], notes = [] }, tombstones = emptyTombstones()) {
  const known = new Set([META_FILE]);
  for (const [kind, list] of Object.entries({ items, projects, notes })) {
    for (const id of [...list.map((entry) => entry.id), ...Object.keys(tombstones[kind] ?? {})]) known.add(`${DIRS[kind]}/${fileNameOf(id)}.json`);
  }
  return known;
}

/** O arquivo do estudo a que um texto capturado pertence; para os outros arquivos, o próprio caminho. */
const ownerOf = (path) => (path.startsWith(`${DIRS.contents}/`) ? path.replace(DIRS.contents, DIRS.items) : path);

/**
 * Os arquivos da pasta a ler: os que mudaram desde a última sincronização e os que a base daqui não conhece, como um
 * ilegível (que pode ter sido consertado aqui ou lá) ou um estudo que se perdeu na base. O texto de um estudo só entra
 * junto com o estudo: se só o texto mudou, o arquivo do estudo é lido também.
 * library: Map caminho → hash; hashes: { caminho: hash } da última sincronização.
 */
export function filesToRead(library, hashes, known) {
  const wanted = new Set([...library].filter(([path, hash]) => hashes[path] !== hash || !known.has(ownerOf(path))).map(([path]) => path));
  for (const path of [...wanted]) if (library.has(ownerOf(path))) wanted.add(ownerOf(path));
  return wanted;
}

/**
 * Os arquivos da pasta a apagar. Excluir um estudo, projeto ou anotação deixa uma lápide no lugar, então só sai texto
 * capturado: o de um estudo excluído, o que foi tirado aqui (sent: o que já saiu daqui) ou todos, se eles não são
 * versionados. O que a base não reconhece fica: pode ser um arquivo ilegível, de outra versão ou de outra máquina.
 */
export function filesToRemove(paths, files, { tombstones = emptyTombstones(), sent = {}, includeTexts = true } = {}) {
  const gone = new Set(Object.keys(tombstones.items ?? {}).map(contentFile));
  return paths.filter((path) => path.startsWith(`${DIRS.contents}/`) && !(path in files) && (!includeTexts || (ownerOf(path) in files && (gone.has(path) || path in sent))));
}

/** Caminho do arquivo de um item da biblioteca, e do texto capturado dele. */
export const itemFile = (id) => `${DIRS.items}/${fileNameOf(id)}.json`;
export const contentFile = (id) => `${DIRS.contents}/${fileNameOf(id)}.json`;
