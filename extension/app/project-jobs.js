// Os pedidos dos projetos que este PC executa (lib/project-requests.js): reanalisar o código, puxar o repositório e a
// análise pelo Claude Code. Do desktop, o botão roda na hora; do celular, o pedido chega pela sincronização: com a
// Sinapse aberta, a cada alguns minutos ela puxa o workspace em silêncio, roda o que estiver esperando e envia o
// resultado de volta (o celular vê na próxima sincronização dele).
import * as store from './store.js';
import { call, isSyncing, onHostEvent, sync } from './sync.js';
import { toast } from './ui.js';
import { analyzeProjectRepo, repoOfProject, saveReview } from './repos.js';
import { cloneRepo, clonedPaths, localRepo, OK_STATUSES, rememberedFolder, reposState, scanRepos, UPDATE_STATUSES, updateMany, updateRepo, describeUpdate } from './local-repos.js';
import { pendingPhonePull, refreshPushed, refreshStreakDays, savePull } from './project-activity.js';
import { pullSummary } from '../lib/project-activity.js';
import { buildClaudeCodePrompt } from '../lib/code-review.js';
import { ANALYSIS_VERSION } from '../lib/repo-analysis.js';
import { newRequest, pendingKinds, REQUEST_KINDS, staleKinds } from '../lib/project-requests.js';

const POLL_MS = 4 * 60 * 1000;
// De quanto em quanto tempo conferir no GitHub o último push dos projetos.
const PUSHED_MAX_AGE = 60 * 60 * 1000;
const running = new Map(); // `${projectId}:${kind}` → Promise
const stages = new Map(); // projectId → etapa do Claude Code
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());

/** Avisa quando um pedido começa, muda de etapa ou termina. Devolve a função que para de avisar. */
export function onProjectJobs(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const isRunning = (projectId, kind) => running.has(`${projectId}:${kind}`);
export const claudeStage = (projectId) => stages.get(projectId) || '';

onHostEvent((message) => {
  if (message.event !== 'review') return;
  stages.set(message.projectId, message.stage);
  emit();
});

function setRequest(projectId, kind, patch) {
  return store.updateProject(projectId, (current) => ({ requests: { ...(current.requests || {}), [kind]: { ...(current.requests?.[kind] || newRequest()), ...patch } } }), 'project-request');
}

/** O clone deste PC (clona se ainda não houver). → caminho relativo do repoScan. */
async function ensureClone(project, from = 'desktop') {
  await scanRepos({ fresh: true });
  let local = localRepo(project)?.local;
  if (!local) {
    const fullName = repoOfProject(project);
    // Do desktop, pergunta a pasta; do celular ninguém está olhando: usa a pasta da última vez.
    const cloned = await cloneRepo(fullName, from === 'desktop' ? {} : { folder: rememberedFolder() });
    if (!cloned) throw new Error(`não deu para clonar ${fullName}`);
    await scanRepos({ fresh: true });
    local = localRepo(store.getProject(project.id))?.local || { path: cloned.path };
  }
  return local.path;
}

const RUNNERS = {
  async analyze(project) {
    const saved = await analyzeProjectRepo(project.id);
    const score = saved?.repo?.analysis?.score;
    return score != null ? `código ${score}/100` : 'análise atualizada';
  },
  async pull(project, from) {
    const where = await ensureClone(project, from);
    const result = await updateRepo(where, { quiet: true });
    if (result.status === 'Falha') throw new Error(describeUpdate(result));
    return describeUpdate(result);
  },
  async claude(project, from) {
    const fullName = repoOfProject(project);
    const where = await ensureClone(project, from);
    // Analisa o código mais novo: puxa antes (sem falhar se o clone tiver mudanças locais).
    await updateRepo(where, { quiet: true });
    const analysis = project.repo?.analysis?.version === ANALYSIS_VERSION ? project.repo.analysis : null;
    stages.set(project.id, 'Começando');
    emit();
    const result = await call('reviewRun', { projectId: project.id, path: where, fullName, name: project.name, prompt: buildClaudeCodePrompt({ project, analysis, fullName }) });
    if (!store.getProject(project.id)?.repo) await store.updateProject(project.id, { repo: { fullName } }, 'project-request');
    const review = await saveReview(project.id, result.text, 'claude-code', { report: result.report });
    const minutes = Math.max(1, Math.round(result.seconds / 60));
    return `${review.score != null ? `nota da IA ${review.score}/100` : 'análise salva'} · ${minutes} min · ${result.report}`;
  },
};

/** Roda um pedido agora, neste PC. from: quem pediu. Mostra o resultado num aviso (quiet: só os erros). */
export function runProjectRequest(projectId, kind, { from = 'desktop', quiet = false } = {}) {
  const key = `${projectId}:${kind}`;
  if (running.has(key)) return running.get(key);
  const task = (async () => {
    const project = store.getProject(projectId);
    if (!project || !REQUEST_KINDS[kind]) return false;
    if (!repoOfProject(project)) {
      await setRequest(projectId, kind, { ...(from === 'desktop' ? newRequest('desktop') : {}), state: 'error', message: 'o projeto não tem repositório do GitHub', doneAt: Date.now() });
      if (!quiet) toast('Preencha o repositório do GitHub do projeto primeiro.', { type: 'error' });
      return false;
    }
    await setRequest(projectId, kind, { ...(from === 'desktop' ? newRequest('desktop') : {}), state: 'running', message: '' });
    emit();
    try {
      const message = await RUNNERS[kind](store.getProject(projectId), from);
      await setRequest(projectId, kind, { state: 'done', message, doneAt: Date.now() });
      if (!quiet || from === 'android') toast(`${REQUEST_KINDS[kind].icon} ${project.name}: ${message}${from === 'android' ? ' (pedido do celular)' : ''}`, { type: 'ok', timeout: 9000, action: { label: 'Abrir', onClick: () => (location.hash = `#/projeto/${projectId}`) } });
      return true;
    } catch (error) {
      await setRequest(projectId, kind, { state: 'error', message: String(error.message || error).slice(0, 500), doneAt: Date.now() });
      toast(`${REQUEST_KINDS[kind].label} (${project.name}): ${error.message}`, { type: 'error', timeout: 15000 });
      return false;
    } finally {
      stages.delete(projectId);
    }
  })().finally(() => {
    running.delete(key);
    emit();
  });
  running.set(key, task);
  emit();
  return task;
}

/** O "atualizar todos" pedido no celular: git pull em todos os clones deste PC. → true se havia um pedido. */
async function runPhonePull() {
  const at = await pendingPhonePull();
  if (!at) return false;
  if (!(await scanRepos({ fresh: true }))) {
    await savePull({ at, state: 'error', message: reposState().error?.message || 'o PC não achou os clones' });
    return true;
  }
  await refreshPushed().catch(() => null);
  const paths = clonedPaths(store.allProjects());
  const working = toast(`⤓ Atualizando 0 de ${paths.length} (pedido do celular)…`, { timeout: 0 });
  try {
    const { results } = await updateMany(paths, (count, of) => (working.querySelector('.grow').textContent = `⤓ Atualizando ${count} de ${of} (pedido do celular)…`));
    const summary = pullSummary(results, UPDATE_STATUSES, OK_STATUSES);
    await savePull({ at, state: 'done', ...summary });
    toast(`⤓ Projetos atualizados (pedido do celular). ${summary.message}`, { type: 'ok', timeout: 9000 });
  } catch (error) {
    await savePull({ at, state: 'error', message: String(error.message || error).slice(0, 500) });
  } finally {
    working.remove();
  }
  return true;
}

let polling = false;

/** Puxa o workspace em silêncio, roda os pedidos que chegaram (do celular) e envia os resultados. */
export async function processRequests() {
  if (polling || isSyncing()) return;
  polling = true;
  try {
    try {
      await sync({ pull: true, push: false });
    } catch {
      return; // sem host ou sem rede: tenta de novo na próxima volta
    }
    let ran = (await runPhonePull()) ? 1 : 0;
    for (const project of store.allProjects()) {
      for (const kind of staleKinds(project)) await setRequest(project.id, kind, { state: 'error', message: 'interrompido (a Sinapse fechou no meio)', doneAt: Date.now() });
      for (const kind of pendingKinds(project)) {
        if (isRunning(project.id, kind)) continue;
        await runProjectRequest(project.id, kind, { from: project.requests[kind].from, quiet: true });
        ran += 1;
      }
    }
    await refreshPushed({ maxAge: PUSHED_MAX_AGE }).catch(() => null);
    await refreshStreakDays(store.settings()).catch(() => null);
    if (ran && !isSyncing()) await sync({ pull: true, push: true }).catch(() => null);
  } finally {
    polling = false;
  }
}

/** Liga a verificação periódica dos pedidos (e uma logo depois de abrir). */
export function initProjectRequests() {
  setTimeout(processRequests, 20000);
  setInterval(processRequests, POLL_MS);
}
