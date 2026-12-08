// Repositórios do GitHub como projetos da Sinapse: a análise automática do código (lib/repo-analysis.js), a revisão do
// código pela IA no navegador ao lado (lib/code-review.js) e os achados que viram tarefas quando a pessoa quer. A
// avaliação técnica (rating-ai.js) usa daqui o preparo dos projetos escolhidos: analisar os que faltam e buscar os
// trechos de código que a IA lê.
import * as store from './store.js';
import { toast, promptDialog } from './ui.js';
import { getAuth, clearAuth, collectRepo, fetchBlobs, parseRepoUrl, GitHubAuthError } from '../lib/github.js';
import { ANALYSIS_VERSION, analyzeRepo, repoKeywords } from '../lib/repo-analysis.js';
import { codeExcerpt } from '../lib/code-analysis.js';
import { buildCodeReviewPrompt, parseReviewAnswer, pickReviewAnswer } from '../lib/code-review.js';
import { classify } from '../lib/classifier.js';
import { createProject } from '../lib/db.js';
import { providerOf } from '../lib/ai.js';
import { uid, uniqueStrings } from '../lib/util.js';
import { perfProfile } from '../lib/performance.js';
import { aiJob, askInBrowser, canTakeAnswer, cancelAiJob, jobStatusText, takeAnswerNow } from './ai-browser.js';

const MAX_LINKED_STUDIES = 12;
const MAX_HISTORY = 30;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const repoOfProject = (project) => project?.repo?.fullName || parseRepoUrl(project?.repoUrl);
export const projectOfRepo = (fullName) => store.allProjects().find((p) => same(repoOfProject(p), fullName)) || null;
/** O projeto tem a análise do código (a versão atual), não só a verificação antiga do repositório. */
export const hasCodeAnalysis = (project) => project?.repo?.analysis?.version === ANALYSIS_VERSION;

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

/** A nota do código na evolução do repositório: uma por dia (a última análise do dia vale). */
function withHistory(history = [], score, at) {
  if (score == null) return history;
  const last = history.at(-1);
  const sameDay = last && new Date(last.at).toDateString() === new Date(at).toDateString();
  return [...(sameDay ? history.slice(0, -1) : history), { at, score }].slice(-MAX_HISTORY);
}

async function saveAnalysis(data, analysis, projectId) {
  const existing = (projectId && store.getProject(projectId)) || projectOfRepo(data.repo.fullName);
  const related = relatedStudies(data, analysis);
  const at = Date.now();
  const repo = (current) => ({
    fullName: data.repo.fullName,
    private: data.repo.private,
    analyzedAt: at,
    analysis,
    ai: current?.repo?.ai || null,
    history: withHistory(current?.repo?.history, analysis.score, at),
  });
  if (!existing) {
    return store.saveProject(
      createProject({
        name: data.repo.name,
        description: data.repo.description,
        status: data.repo.archived ? 'done' : 'active',
        repoUrl: data.repo.htmlUrl,
        repo: repo(null),
        itemIds: related,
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
    }),
    'repo-analysis',
  );
}

/** Coleta, analisa o código e grava no projeto do repositório (cria o projeto se ainda não existir). */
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

/** "＋ Tarefa": o achado (da análise ou da revisão da IA) vira uma tarefa do projeto. false se ela já existia. */
export async function addFindingTask(projectId, finding) {
  const fix = String(finding.fix || finding.text || '').trim();
  if (!fix) return false;
  const where = finding.file ? finding.file + (finding.line ? ':' + finding.line : '') : '';
  const text = (where && !fix.includes(finding.file) ? fix + ' (' + where + ')' : fix).slice(0, 500);
  let added = false;
  await store.updateProject(
    projectId,
    (current) => {
      if (current.tasks.some((t) => same(t.text, text))) return {};
      added = true;
      return { tasks: [...current.tasks, { id: uid('tsk'), text, done: false }] };
    },
    'repo-task',
  );
  return added;
}

// ---------- 🧪 revisão do código com IA ----------

const reviewKey = (projectId) => 'repo:' + projectId;

/** A revisão em andamento no navegador ao lado, ou null: { provider, name, text (a etapa), canTake }. */
export function repoReviewJob(projectId) {
  const job = aiJob(reviewKey(projectId));
  return job ? { provider: job.providerId, name: job.name, text: jobStatusText(job), canTake: canTakeAnswer(job) } : null;
}

/** Para de esperar a revisão (a conversa continua no navegador ao lado). */
export const cancelRepoReview = (projectId) => cancelAiJob(reviewKey(projectId));

/** "✓ Usar a resposta": o que a IA já escreveu na tela vira a revisão agora. */
export const takeRepoReviewNow = (projectId) => takeAnswerNow(reviewKey(projectId));

/** Grava a revisão (texto com o bloco JSON) no projeto. extra: campos a mais, como o report do Claude Code. */
export async function saveReview(projectId, text, provider, extra = {}) {
  const parsed = parseReviewAnswer(text) || {};
  const review = { text: text.trim(), provider, at: Date.now(), score: parsed.score ?? null, summary: parsed.summary || '', dimensions: parsed.dimensions || [], findings: parsed.findings || [], ...extra };
  await store.updateProject(projectId, (current) => ({ repo: { ...current.repo, ai: review } }), 'repo-ai');
  return review;
}

const reviewToast = (review, name) =>
  toast(review.score != null ? '🧪 Revisão do ' + name + ': código ' + review.score + '/100, salva no projeto.' : '🧪 Revisão do ' + name + ' salva no projeto.', { type: 'ok' });

/** A revisão copiada à mão (de preferência com o bloco JSON). Com uma revisão em andamento, ela para de esperar. */
export async function pasteRepoReview(projectId) {
  const pending = aiJob(reviewKey(projectId));
  const text = await promptDialog({ title: '📋 Colar a revisão da IA', label: 'Cole a resposta inteira, com o bloco JSON da nota', multiline: true, okLabel: 'Salvar no projeto' });
  if (!text?.trim()) return null;
  if (pending?.answered) {
    toast('A revisão do ' + pending.name + ' já tinha chegado sozinha: ela está no projeto.');
    return null;
  }
  if (pending) cancelRepoReview(projectId);
  const review = await saveReview(projectId, text, pending?.providerId || 'colada');
  reviewToast(review, pending?.name || 'texto colado');
  return review;
}

/**
 * ✨ Revisar o código com IA: lê o repositório de novo, analisa, monta o pedido com os trechos de código e pergunta ao
 * Claude ou ao ChatGPT no navegador ao lado; a resposta (nota, dimensões, achados e a revisão) fica no projeto.
 */
export async function runRepoAiAnalysis(projectId, providerId) {
  const fullName = repoOfProject(store.getProject(projectId));
  if (!fullName) throw new Error('Este projeto não tem repositório do GitHub.');
  const provider = providerOf(providerId || store.settings().aiProvider);
  const working = toast('Lendo o código de ' + fullName + ' no GitHub…', { timeout: 0 });
  let prompt;
  try {
    prompt = await withToken(async (token) => {
      const data = await collectRepo(token, fullName);
      const analysis = analyzeRepo(data);
      await saveAnalysis(data, analysis, projectId);
      return buildCodeReviewPrompt({ data, analysis, maxChars: store.settings().maxPromptChars });
    });
  } finally {
    working.remove();
  }
  try {
    const text = await askInBrowser({ key: reviewKey(projectId), providerId: provider.id, prompt, pick: pickReviewAnswer, label: '🧪 Revisão de ' + fullName, question: fullName });
    if (text == null) return null;
    const review = await saveReview(projectId, text, provider.id);
    reviewToast(review, provider.name);
    return review;
  } catch (e) {
    toast(e.message + ' Se a revisão estiver no navegador ao lado, copie-a e cole aqui.', {
      type: 'error',
      timeout: 0,
      action: { label: '📋 Colar a resposta', onClick: () => pasteRepoReview(projectId) },
    });
    return null;
  }
}

// ---------- ler o código de vários projetos ----------

/**
 * Lê (analisa) o código dos projetos, dois por vez (um no perfil "PC fraco"): baixa a amostra do GitHub e grava a análise em cada um. job.cancelled
 * para no próximo; onProgress(feitos, total, nome). Devolve { total, done, failed: [{ name, error }], scores: [{ name,
 * before, after }] }. Sem login no GitHub, lança GitHubAuthError; um 401 no meio também para tudo.
 */
export async function analyzeMany(projectIds, { job = {}, onProgress = () => {} } = {}) {
  const queue = projectIds.map((id) => store.getProject(id)).filter((p) => p && repoOfProject(p));
  const total = queue.length;
  if (total && !(await getAuth())) throw new GitHubAuthError('Entre com o GitHub em Projetos → 🐙 Importar do GitHub.');
  const result = { total, done: 0, failed: [], scores: [] };
  let stop = false;
  const worker = async () => {
    while (queue.length && !job.cancelled && !stop) {
      const project = queue.shift();
      onProgress(result.done, total, project.name);
      const before = project.repo?.analysis?.score ?? null;
      try {
        const saved = await analyzeProjectRepo(project.id);
        result.scores.push({ name: project.name, before, after: saved?.repo?.analysis?.score ?? null });
      } catch (e) {
        result.failed.push({ name: project.name, error: e.message });
        if (e instanceof GitHubAuthError) stop = true;
      }
      result.done++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(perfProfile().parallelReads, total) }, worker));
  return result;
}

// ---------- preparo da avaliação técnica ----------

/**
 * Analisa o código dos projetos escolhidos que ainda não têm a análise atual, um por vez. job.cancelled para no meio;
 * onProgress(feitos, total, nome). Devolve os que falharam: [{ name, error }]. Sem login no GitHub, não faz nada.
 */
export async function analyzeMissing(projectIds, { job = {}, onProgress = () => {} } = {}) {
  const pending = projectIds.map((id) => store.getProject(id)).filter((p) => p && repoOfProject(p) && !hasCodeAnalysis(p));
  const failed = [];
  if (!pending.length || !(await getAuth())) return failed;
  for (const [index, project] of pending.entries()) {
    if (job.cancelled) break;
    onProgress(index, pending.length, project.name);
    try {
      await analyzeProjectRepo(project.id);
    } catch (e) {
      failed.push({ name: project.name, error: e.message });
      if (e instanceof GitHubAuthError) break;
    }
  }
  return failed;
}

/**
 * Os trechos de código que a análise apontou (hotspots), para a IA ler na avaliação: projectId → [{ file, line, name,
 * why, code }]. Melhor esforço: sem login ou com erro no GitHub, o projeto fica sem trechos.
 */
export async function fetchProjectExcerpts(projectIds, { job = {}, perProject = 2, maxChars = 1600 } = {}) {
  const out = new Map();
  if (!(await getAuth().catch(() => null))) return out;
  for (const id of projectIds) {
    if (job.cancelled) break;
    const project = store.getProject(id);
    const analysis = project?.repo?.analysis;
    const spots = hasCodeAnalysis(project) ? analysis.hotspots.slice(0, perProject) : [];
    if (!spots.length) continue;
    try {
      const blobs = await withToken((token) => fetchBlobs(token, project.repo.fullName, analysis.ref || 'HEAD', [...new Set(spots.map((s) => s.file))]));
      const byPath = new Map(blobs.map((b) => [b.path, b.text]));
      const excerpts = spots
        .filter((s) => byPath.has(s.file))
        .map((s) => ({ file: s.file, line: s.line, name: s.name, why: s.why, code: codeExcerpt(byPath.get(s.file), s.line, s.end, { maxChars }) }))
        .filter((e) => e.code.trim());
      if (excerpts.length) out.set(id, excerpts);
    } catch (e) {
      if (e instanceof GitHubAuthError) break;
    }
  }
  return out;
}
