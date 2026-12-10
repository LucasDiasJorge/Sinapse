// A atividade dos projetos nesta máquina (lib/project-activity.js): o último push de cada repositório, lido do GitHub,
// e o resultado do último "atualizar todos". A sincronização (sync.js) leva e traz os arquivos.
import { allDays, contributionsLogin, loadContributions, readContributions } from '../lib/contribution-cache.js';
import { getAuth, listPushed } from '../lib/github.js';
import { activeDays, lastCommitAt, mergePushed, pendingPull, PHONE_ACTIVITY_FILE } from '../lib/project-activity.js';
import { repoOfProject } from './repos.js';

const KEY = 'project-activity';
export const ACTIVITY_CACHE = 'project-activity-files';
const EVENT = 'sinapse:project-activity';

let mine = {};
let files = {};
let pushed = {};

async function load() {
  const stored = await chrome.storage.local.get([KEY, ACTIVITY_CACHE]);
  mine = stored[KEY] || {};
  files = {};
  for (const [path, text] of Object.entries(stored[ACTIVITY_CACHE]?.files || {})) {
    try {
      files[path] = JSON.parse(text);
    } catch {
      // arquivo ilegível: fica de fora
    }
  }
  const before = JSON.stringify(pushed);
  pushed = mergePushed(mine.pushed, ...Object.values(files).map((file) => file?.pushed));
  if (JSON.stringify(pushed) !== before) window.dispatchEvent(new Event(EVENT));
}

async function save(patch) {
  const { [KEY]: current } = await chrome.storage.local.get(KEY);
  await chrome.storage.local.set({ [KEY]: { ...current, ...patch } });
  await load();
}

export function onActivityChange(listener) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** O commit mais recente do projeto; 0 quando não se sabe. */
export const lastCommitOf = (project) => lastCommitAt(project, repoOfProject(project), pushed);

/** Lê no GitHub o último push de cada repositório, se a leitura anterior tem mais de maxAge. → true se leu. */
export async function refreshPushed({ maxAge = 0 } = {}) {
  await load();
  if (maxAge && Date.now() - (mine.pushedReadAt || 0) < maxAge) return false;
  const auth = await getAuth();
  if (!auth) return false;
  await save({ pushed: mergePushed(await listPushed(auth.token)), pushedReadAt: Date.now() });
  return true;
}

/** Lê as contribuições do GitHub (o cache de 30 min do quadro do Painel), para a sequência chegar ao celular. */
export async function refreshStreakDays(settings) {
  const login = await contributionsLogin(settings);
  if (login) await loadContributions(login);
}

/** Os dias com contribuição do dono do token; o quadro pode estar mostrando outra pessoa, e essa não vai. */
async function ownDays() {
  const [cache, auth] = await Promise.all([readContributions(), getAuth()]);
  if (!cache?.login || (auth?.login && auth.login.toLowerCase() !== cache.login.toLowerCase())) return null;
  const days = activeDays(allDays(cache));
  return Object.keys(days).length ? days : null;
}

/** Quando o celular pediu o "atualizar todos" que este PC ainda não fez (0: não pediu). */
export async function pendingPhonePull() {
  await load();
  return pendingPull(files[PHONE_ACTIVITY_FILE], mine);
}

/** Guarda o resultado de um "atualizar todos": { at, state: 'done' | 'error', message, warnings }. */
export const savePull = (pull) => save({ pull: { warnings: [], ...pull, doneAt: Date.now() } });

/** O que a sincronização envia deste PC, ou null se ainda não há nada. */
export async function activityToSend() {
  const [{ [KEY]: current }, days] = await Promise.all([chrome.storage.local.get(KEY), ownDays()]);
  if (!current?.pushed && !current?.pull && !days) return null;
  return { ...(current?.pull ? { pull: current.pull } : {}), pushed: current?.pushed || {}, ...(days ? { contributions: days } : {}) };
}
