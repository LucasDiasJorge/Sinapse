// Importação e análise de repositórios do GitHub como projetos da Estudoteca.
import * as store from './store.js';
import { toast, promptDialog } from './ui.js';
import { getAuth, clearAuth, collectRepo, parseRepoUrl, GitHubAuthError } from '../lib/github.js';
import { analyzeRepo, repoKeywords, treeOutline, CHECK_FIXES } from '../lib/repo-analysis.js';
import { buildRepoAnalysisPrompt, pickSummaryAnswer } from '../lib/prompt.js';
import { classify } from '../lib/classifier.js';
import { createProject } from '../lib/db.js';
import { uid, uniqueStrings } from '../lib/util.js';
import { openAi, closeAiTab } from './actions.js';
import { waitForAiAnswer } from '../lib/ai.js';

const MAX_LINKED_STUDIES = 12;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const repoOfProject = (project) => project.repo?.fullName || parseRepoUrl(project.repoUrl);
export const projectOfRepo = (fullName) => store.allProjects().find((p) => same(repoOfProject(p), fullName)) || null;

/** Token da sessão; se o GitHub recusar (401), a sessão é apagada para a tela pedir login de novo. */
async function withToken(run) {
  const auth = await getAuth();
  if (!auth) throw new GitHubAuthError('Entre com o GitHub em Projetos → 🐙 Importar do GitHub.');
  try {
    return await run(auth.token);
  } catch (e) {
    if (e instanceof GitHubAuthError) await clearAuth();
    throw e;
  }
}

/** Cria tarefas para as checagens que falharam e marca como feitas as que agora passam. */
function syncTasks(tasks, analysis) {
  const next = tasks.map((t) => ({ ...t }));
  const find = (text) => next.find((t) => t.text.toLowerCase() === text.toLowerCase());
  for (const check of analysis.checks) {
    const text = CHECK_FIXES[check.id];
    if (!text) continue;
    const task = find(text);
    if (check.ok && task) task.done = true;
    else if (!check.ok && !task) next.push({ id: uid('tsk'), text, done: false });
  }
  return next;
}

/** Estudos da biblioteca que compartilham subcategorias com a stack do repositório (os que mais combinam primeiro). */
function relatedStudies(data, analysis) {
  const { subcategories } = classify(
    { title: data.repo.name, description: data.repo.description, tags: repoKeywords(data, analysis), content: data.readme.slice(0, 8000) },
    store.state.meta.categories,
    store.state.meta.hints,
  );
  const wanted = new Set(subcategories.map((s) => s.toLowerCase()));
  if (!wanted.size) return [];
  return store
    .allItems()
    .filter((it) => it.status !== 'discarded')
    .map((it) => ({ id: it.id, shared: it.subcategories.filter((s) => wanted.has(s.toLowerCase())).length, at: it.updatedAt }))
    .filter((x) => x.shared)
    .sort((a, b) => b.shared - a.shared || b.at - a.at)
    .slice(0, MAX_LINKED_STUDIES)
    .map((x) => x.id);
}

async function saveAnalysis(data, analysis, projectId) {
  const existing = (projectId && store.getProject(projectId)) || projectOfRepo(data.repo.fullName);
  const related = relatedStudies(data, analysis);
  const repo = (current) => ({ fullName: data.repo.fullName, private: data.repo.private, analyzedAt: Date.now(), analysis, ai: current?.repo?.ai || null });
  if (!existing) {
    return store.saveProject(
      createProject({
        name: data.repo.name,
        description: data.repo.description,
        status: data.repo.archived ? 'done' : 'active',
        repoUrl: data.repo.htmlUrl,
        repo: repo(null),
        itemIds: related,
        tasks: syncTasks([], analysis),
      }),
      'repo-analysis',
    );
  }
  return store.updateProject(
    existing.id,
    (current) => ({
      repo: repo(current),
      repoUrl: current.repoUrl || data.repo.htmlUrl,
      description: current.description || data.repo.description,
      itemIds: uniqueStrings([...current.itemIds, ...related]),
      tasks: syncTasks(current.tasks, analysis),
    }),
    'repo-analysis',
  );
}

/** Coleta, analisa e grava no projeto do repositório (cria o projeto se ainda não existir). */
export const importRepo = (fullName, { projectId = null } = {}) =>
  withToken(async (token) => {
    const data = await collectRepo(token, fullName);
    return saveAnalysis(data, analyzeRepo(data), projectId);
  });

/** ↻ Reanalisar a partir do projeto (campo repo ou URL do repositório). */
export async function analyzeProjectRepo(projectId) {
  const fullName = repoOfProject(store.getProject(projectId));
  if (!fullName) throw new Error('Preencha a URL do repositório no GitHub (https://github.com/dono/repo).');
  return importRepo(fullName, { projectId });
}

async function saveAiAnalysis(projectId, text, provider) {
  await store.updateProject(projectId, (current) => ({ repo: { ...current.repo, ai: { text: text.trim(), provider, at: Date.now() } } }), 'repo-ai');
}

async function pasteAiAnalysis(projectId) {
  const text = await promptDialog({ title: '📋 Colar a análise da IA', label: 'Cole a análise inteira (o bloco markdown da resposta)', multiline: true, okLabel: 'Salvar no projeto' });
  if (text?.trim()) {
    await saveAiAnalysis(projectId, text, 'colada');
    toast('Análise da IA salva no projeto.', { type: 'ok' });
  }
}

/** ✨ Aprofundar com IA: dados frescos do repositório → prompt → resposta lida na aba da IA → salva no projeto. */
export async function runRepoAiAnalysis(projectId, providerId) {
  const fullName = repoOfProject(store.getProject(projectId));
  if (!fullName) throw new Error('Este projeto não tem repositório do GitHub.');
  const working = toast(`Lendo ${fullName} no GitHub…`, { timeout: 0 });
  let prompt;
  try {
    prompt = await withToken(async (token) => {
      const data = await collectRepo(token, fullName);
      const analysis = analyzeRepo(data);
      await saveAnalysis(data, analysis, projectId);
      return buildRepoAnalysisPrompt({ data, analysis, outline: treeOutline(data.files), maxChars: store.settings().maxPromptChars });
    });
  } finally {
    working.remove();
  }
  const job = { cancelled: false };
  const paste = () => {
    job.cancelled = true;
    pasteAiAnalysis(projectId);
  };
  let waiting = null;
  try {
    const provider = await openAi(prompt, providerId);
    waiting = toast(`🔎 ${fullName} enviado ao ${provider.name}. A análise volta sozinha para o projeto (a aba fecha ao terminar).`, {
      timeout: 0,
      action: { label: '📋 Colar a resposta', onClick: paste },
    });
    const text = await waitForAiAnswer(provider.tabId, (read) => {
      const answer = pickSummaryAnswer(read);
      return answer ? { value: answer, key: answer } : null;
    }, job);
    if (text == null || job.cancelled) return;
    await saveAiAnalysis(projectId, text, provider.name);
    await closeAiTab(provider.tabId);
    toast(`✨ Análise do ${provider.name} salva no projeto.`, { type: 'ok' });
  } catch (e) {
    if (!job.cancelled) toast(`${e.message} Copie a análise da IA e cole aqui.`, { type: 'error', timeout: 0, action: { label: '📋 Colar a resposta', onClick: paste } });
  } finally {
    waiting?.remove();
  }
}
