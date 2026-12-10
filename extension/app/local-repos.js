// Os repositórios dos projetos neste computador, pelo host local: onde está o clone de cada projeto, clonar o que falta,
// atualizar (git fetch e fast-forward da main/master, regras da skill workspace-update-projects) e abrir no VS Code.
import { html } from '../lib/dom.js';
import { call } from './sync.js';
import { openDialog, toast } from './ui.js';
import { repoOfProject } from './repos.js';
import { perfProfile } from '../lib/performance.js';

const FOLDER_KEY = 'estudoteca:clone-folder';
const NEW_FOLDER = '__nova__';
const EVENT = 'estudoteca:repos';
// Do que pede atenção ao que está em dia, como no resumo da skill.
export const UPDATE_STATUSES = ['Falha', 'Divergente', 'Ignorado', 'À frente', 'Atualizado', 'Em dia'];
export const OK_STATUSES = ['Atualizado', 'Em dia'];
const TONES = { Falha: 'bad', Divergente: 'bad', Ignorado: 'warn', 'À frente': 'warn', Atualizado: 'ok', 'Em dia': 'ok' };

const state = {
  scan: null, // { workspace, reposDir, folders, repos, byId }
  error: null,
  scanning: null,
  results: new Map(), // caminho do clone → resultado da última atualização
  busy: new Set(), // caminhos sendo atualizados e "clone:dono/nome" sendo clonados
};

export const reposState = () => state;
export const needsHost = (error) => ['NOT_INSTALLED', 'FORBIDDEN', 'CONFIG'].includes(error?.code);
export const updateTone = (status) => TONES[status] || 'warn';
export const describeUpdate = (result) => `${result.status}${result.detail ? `: ${result.detail}` : result.branch ? ` (${result.branch})` : ''}`;
const cloneKey = (fullName) => `clone:${fullName.toLowerCase()}`;
export const isCloning = (fullName) => state.busy.has(cloneKey(fullName));
export const isUpdating = (where) => state.busy.has(where);

const changed = () => window.dispatchEvent(new Event(EVENT));
export function onReposChange(listener) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** Procura os clones no workspace. Sem fresh, reaproveita a última varredura. Resolve com a varredura ou null (ver state.error). */
export function scanRepos({ fresh = false } = {}) {
  if (state.scanning) return state.scanning;
  if (state.scan && !fresh) return Promise.resolve(state.scan);
  state.scanning = call('repoScan')
    .then((scan) => {
      state.scan = { ...scan, byId: new Map(scan.repos.map((repo) => [repo.id, repo])) };
      state.error = null;
      return state.scan;
    })
    .catch((error) => {
      state.error = error;
      return null;
    })
    .finally(() => {
      state.scanning = null;
      changed();
    });
  return state.scanning;
}

/** { fullName, local } do projeto (local null: não clonado), ou null se ele não tem GitHub ou a varredura não veio. */
export function localRepo(project) {
  const fullName = repoOfProject(project);
  if (!fullName || !state.scan) return null;
  return { fullName, local: state.scan.byId.get(fullName.toLowerCase()) || null };
}

/** Os clones deste computador dos projetos dados, sem o do repositório de dados (é o Sincronizar que o atualiza). */
export const clonedPaths = (projects) => [...new Set(projects.map((project) => localRepo(project)?.local?.path).filter((where) => where && where !== '.' && where !== state.scan.data))];

/** O caminho para mostrar: relativo à pasta dos repositórios quando o clone está nela. */
export function shortPath(where) {
  if (where === '.') return 'pasta do workspace';
  const base = `${state.scan?.reposDir}/`;
  return where.startsWith(base) ? where.slice(base.length) : where;
}
export const fullPath = (where) => (state.scan ? [state.scan.workspace, ...(where === '.' ? [] : where.split('/'))].join('\\') : where);

async function exclusive(key, run) {
  if (state.busy.has(key)) return null;
  state.busy.add(key);
  changed();
  try {
    return await run();
  } finally {
    state.busy.delete(key);
    changed();
  }
}

/** A pasta da última vez (ou a raiz dos repositórios), para clonar sem perguntar. */
export function rememberedFolder() {
  const remembered = localStorage.getItem(FOLDER_KEY);
  return remembered === '' || (remembered && state.scan?.folders.includes(remembered)) ? remembered : '';
}

function askFolder(scan, fullName) {
  const name = fullName.split('/')[1];
  const remembered = localStorage.getItem(FOLDER_KEY);
  const initial = remembered === '' || scan.folders.includes(remembered) ? remembered : (scan.folders[0] ?? NEW_FOLDER);
  const chosen = (dialog) => {
    const value = dialog.querySelector('#dlg-folder').value;
    return value === NEW_FOLDER ? dialog.querySelector('#dlg-new').value.trim() : value;
  };
  return openDialog({
    title: `Clonar ${fullName}`,
    body: html`
      <label class="field-label" for="dlg-folder">Pasta em ${scan.reposDir}</label>
      <select id="dlg-folder">
        ${scan.folders.map((folder) => html`<option value="${folder}" ${folder === initial ? 'selected' : ''}>${folder}</option>`)}
        <option value="${NEW_FOLDER}" ${initial === NEW_FOLDER ? 'selected' : ''}>Nova pasta…</option>
        <option value="" ${initial === '' ? 'selected' : ''}>Direto em ${scan.reposDir}</option>
      </select>
      <input id="dlg-new" type="text" placeholder="Nome da nova pasta" aria-label="Nome da nova pasta" />
      <p class="small muted">O clone vai para <span class="mono" id="dlg-target"></span>. Se a pasta já existir, nada é sobrescrito.</p>`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: 'Clonar', primary: true, collect: chosen },
    ],
    onOpen: (dialog) => {
      const select = dialog.querySelector('#dlg-folder');
      const input = dialog.querySelector('#dlg-new');
      const ok = dialog.querySelector('.dialog-foot .btn-primary');
      const update = () => {
        input.hidden = select.value !== NEW_FOLDER;
        const folder = chosen(dialog);
        ok.disabled = select.value === NEW_FOLDER && !folder;
        dialog.querySelector('#dlg-target').textContent = [scan.reposDir, folder || (select.value === NEW_FOLDER ? '…' : ''), name].filter(Boolean).join('/');
      };
      select.addEventListener('change', () => {
        update();
        if (!input.hidden) input.focus();
      });
      input.addEventListener('input', update);
      update();
      (input.hidden ? select : input).focus();
    },
  });
}

/** Pergunta a pasta e clona. Resolve com { path } ou null (cancelado ou falhou, com aviso). */
/** folder: a pasta já escolhida (sem perguntar; para os pedidos do celular, que rodam sem ninguém olhando). */
export async function cloneRepo(fullName, { folder: given } = {}) {
  const scan = await scanRepos();
  if (!scan) {
    toast(state.error.message, { type: 'error', timeout: 9000 });
    return null;
  }
  const folder = given !== undefined ? given : await askFolder(scan, fullName);
  if (folder == null) return null;
  localStorage.setItem(FOLDER_KEY, folder);
  return exclusive(cloneKey(fullName), async () => {
    const working = toast(`Clonando ${fullName}…`, { timeout: 0 });
    try {
      const result = await call('repoClone', { repo: fullName, folder });
      state.scan.byId.set(fullName.toLowerCase(), { id: fullName.toLowerCase(), path: result.path, count: 1 });
      if (folder && !state.scan.folders.includes(folder)) state.scan.folders = [...state.scan.folders, folder].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      toast(result.already ? `${fullName} já estava em ${shortPath(result.path)}.` : `${fullName} clonado em ${shortPath(result.path)}.`, {
        type: 'ok',
        timeout: 9000,
        action: { label: 'Abrir no VS Code', onClick: () => openInCode(result.path) },
      });
      return result;
    } catch (error) {
      toast(`Clonar ${fullName}: ${error.message}`, { type: 'error', timeout: 15000 });
      return null;
    } finally {
      working.remove();
    }
  });
}

/** git fetch + fast-forward da main/master de um clone. Resolve com o resultado (o erro do host vira "Falha"). */
export function updateRepo(where, { quiet = false } = {}) {
  return exclusive(where, async () => {
    let result;
    try {
      result = await call('repoUpdate', { path: where });
    } catch (error) {
      result = { status: 'Falha', branch: '', detail: error.message };
    }
    state.results.set(where, result);
    if (!quiet) {
      const tone = updateTone(result.status);
      toast(`${shortPath(where)}: ${describeUpdate(result)}`, { type: tone === 'ok' ? 'ok' : tone === 'bad' ? 'error' : 'info', timeout: tone === 'ok' ? 4500 : 12000 });
    }
    return result;
  });
}

/** Atualiza vários clones, alguns por vez. onProgress(feitos, total); job.cancelled para no próximo. Resolve com a contagem por status e os resultados. */
export async function updateMany(paths, onProgress = () => {}, job = { cancelled: false }) {
  const queue = [...new Set(paths)].filter((where) => where !== '.');
  const total = queue.length;
  const counts = {};
  const results = [];
  let done = 0;
  const worker = async () => {
    while (queue.length && !job.cancelled) {
      const where = queue.shift();
      const result = await updateRepo(where, { quiet: true });
      if (result) {
        counts[result.status] = (counts[result.status] || 0) + 1;
        results.push({ path: where, ...result });
      }
      onProgress(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(perfProfile().parallelUpdates, total) }, worker));
  return { counts, results, done, total };
}

export async function openInCode(where) {
  try {
    await call('repoOpen', { path: where });
    toast(`Abrindo ${shortPath(where)} no VS Code…`, { type: 'ok', timeout: 3000 });
  } catch (error) {
    toast(error.message, { type: 'error', timeout: 9000 });
  }
}

/** Os botões data-local-act das telas: clone, update, open e rescan. */
export function runLocalAction(button) {
  const { localAct: action, path: where, repo } = button.dataset;
  if (action === 'clone') return cloneRepo(repo);
  if (action === 'update') return updateRepo(where);
  if (action === 'open') return openInCode(where);
  if (action === 'rescan') return scanRepos({ fresh: true });
  return null;
}
