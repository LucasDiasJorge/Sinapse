// 📈 Avaliação técnica com IA: o pedido vai só com os projetos escolhidos (settings.ratingProjects), com a análise
// automática do código de cada um e trechos dele (lib/rating.js); antes de perguntar, a Sinapse analisa o código dos
// escolhidos que ainda não têm a análise e busca os trechos no GitHub (repos.js). A pergunta vai ao Claude ou ao
// ChatGPT no navegador ao lado (ai-browser.js), a nota volta do bloco JSON da resposta e fica no histórico
// (meta.ratings), com os projetos avaliados e a nota de cada um, que vai junto no backup e na sincronização do
// workspace. Sem a leitura automática, "📋 Colar a resposta" aceita a resposta copiada à mão; "Copiar o prompt" serve
// para perguntar em outra IA.
import * as store from './store.js';
import { copyText } from '../lib/dom.js';
import { providerOf } from '../lib/ai.js';
import { getAuth } from '../lib/github.js';
import { withDirectAnswer } from '../lib/prompt.js';
import { DEFAULT_RATING_QUESTION, DEFAULT_RATING_TEMPLATE, buildRatingPrompt, latestRating, matchProjectScores, normalizeRating, parseRatingAnswer, pickRatingAnswer } from '../lib/rating.js';
import { formatDate, uid } from '../lib/util.js';
import { aiJob, askInBrowser, canTakeAnswer, cancelAiJob, jobStatusText, onAiJobs, takeAnswerNow } from './ai-browser.js';
import { analyzeMissing, fetchProjectExcerpts, hasCodeAnalysis, repoOfProject } from './repos.js';
import { pickProjects } from './project-picker.js';
import { promptDialog, toast } from './ui.js';

const KEY = 'rating';
const listeners = new Set();
// O preparo antes de perguntar (analisar o código e buscar os trechos): { text, cancelled }.
let preparing = null;
// Os projetos do pedido em andamento, para guardar com a nota (também a colada à mão).
let pendingEvaluated = null;

const changed = () => listeners.forEach((fn) => fn());

/** O histórico, do mais antigo ao mais recente. */
export const ratings = () => store.state.meta.ratings || [];

/** A pergunta do painel (a padrão, se ficou vazia). */
export const ratingQuestion = () => store.settings().ratingQuestion?.trim() || DEFAULT_RATING_QUESTION;

/** Os projetos escolhidos para a avaliação que ainda existem, na ordem da escolha. */
export const ratingProjects = () => (store.settings().ratingProjects || []).map((id) => store.getProject(id)).filter(Boolean);

/** 🗂 Escolher os projetos da avaliação; a escolha fica nas configurações (e vai junto na sincronização). */
export async function chooseRatingProjects() {
  const ids = await pickProjects({ selected: ratingProjects().map((p) => p.id) });
  if (ids == null) return null;
  await store.updateSettings({ ratingProjects: ids }, 'rating');
  return ids;
}

/** O pedido em andamento, ou null: { provider, name, question, text (a etapa), canTake, preparing }. */
export function ratingJob() {
  if (preparing) return { provider: '', name: '', question: '', text: preparing.text, canTake: false, preparing: true };
  const job = aiJob(KEY);
  return job ? { provider: job.providerId, name: job.name, question: job.question, text: jobStatusText(job), canTake: canTakeAnswer(job), preparing: false } : null;
}

/** Avisa quando o pedido começa, muda de etapa ou termina. Devolve a função que para de avisar. */
export function onRatingJob(fn) {
  listeners.add(fn);
  const off = onAiJobs(fn);
  return () => {
    listeners.delete(fn);
    off();
  };
}

/** Para o preparo ou de esperar a nota (a conversa continua no navegador ao lado). */
export function cancelRating() {
  if (preparing) {
    preparing.cancelled = true;
    preparing = null;
    changed();
    return;
  }
  cancelAiJob(KEY);
}

/** "✓ Usar a resposta": o que a IA já escreveu na tela vira a nota agora. */
export const takeRatingNow = () => takeAnswerNow(KEY);

/** Os projetos como vão no histórico: id, nome e a nota da análise do código na hora. */
const evaluatedOf = (projects) => projects.map((p) => ({ id: p.id, name: p.name, code: hasCodeAnalysis(p) ? p.repo.analysis.score : null }));

/** O pedido para a pergunta, com os projetos (os escolhidos), os trechos de código e a avaliação anterior dela. */
export function ratingPrompt(question = ratingQuestion(), { projects = ratingProjects(), excerpts = new Map() } = {}) {
  const settings = store.settings();
  const focusSeconds = Object.values(store.state.meta.studyLog || {}).reduce((total, seconds) => total + (Number(seconds) || 0), 0);
  const prompt = buildRatingPrompt({
    template: settings.ratingTemplate || DEFAULT_RATING_TEMPLATE,
    question,
    projects,
    excerpts,
    items: store.allItems(),
    categoryName: (id) => store.category(id).name,
    previous: latestRating(ratings(), question),
    goal: settings.mainGoal,
    focusSeconds,
    maxChars: settings.maxPromptChars,
  });
  return withDirectAnswer(prompt);
}

async function saveRating(fields, { question, provider, evaluated }) {
  const rating = normalizeRating({
    ...fields,
    projectScores: matchProjectScores(fields.projectScores, evaluated),
    evaluated,
    id: uid('rat'),
    at: Date.now(),
    question,
    provider,
    projects: evaluated.length,
  });
  await store.updateMeta((meta) => {
    meta.ratings = [...(meta.ratings || []), rating];
  }, 'rating');
  return rating;
}

function announce(rating, previous) {
  const delta = previous ? rating.overall - previous.overall : null;
  const change = delta == null ? '' : delta > 0 ? ', ▲ ' + delta + ' desde ' + formatDate(previous.at) : delta < 0 ? ', ▼ ' + -delta + ' desde ' + formatDate(previous.at) : ', igual a ' + formatDate(previous.at);
  const here = location.hash.startsWith('#/projetos');
  toast('📈 Nota ' + rating.overall + (rating.position ? ' como ' + rating.position : '') + change + '.', {
    type: 'ok',
    timeout: 10000,
    action: here ? null : { label: 'Ver', onClick: () => (location.hash = '#/projetos') },
  });
}

/** A resposta da IA copiada à mão (com o bloco JSON). Com um pedido em andamento, ele para de esperar ao colar. */
export async function pasteRating({ provider = store.settings().aiProvider, question = ratingQuestion() } = {}) {
  const pending = aiJob(KEY);
  const from = providerOf(pending?.providerId || provider);
  const text = await promptDialog({ title: '📋 Colar a resposta da IA', label: 'Cole a resposta do ' + from.name + ', com o bloco JSON da nota', multiline: true, okLabel: 'Guardar a nota' });
  if (!text?.trim()) return null;
  const fields = parseRatingAnswer(text);
  if (!fields) {
    toast('Não achei a nota na resposta colada: ela precisa ter o bloco JSON com "overall".', { type: 'error', timeout: 9000 });
    return null;
  }
  if (pending?.answered) {
    toast('A nota do ' + from.name + ' já tinha chegado sozinha: ela está no histórico.');
    return null;
  }
  const evaluated = (pending && pendingEvaluated) || evaluatedOf(ratingProjects());
  if (pending) cancelRating();
  const ask = pending?.question || question;
  const previous = latestRating(ratings(), ask);
  const rating = await saveRating(fields, { question: ask, provider: from.id, evaluated });
  announce(rating, previous);
  return rating;
}

/**
 * O preparo antes de perguntar: analisa o código dos escolhidos que ainda não têm a análise e busca os trechos no
 * GitHub. null se a pessoa cancelou; senão, os trechos (projectId → [{ file, name, why, code }]).
 */
async function prepare(projects) {
  const job = { text: 'Preparando os projetos…', cancelled: false };
  preparing = job;
  changed();
  const step = (text) => {
    if (preparing !== job) return;
    job.text = text;
    changed();
  };
  try {
    const missing = projects.filter((p) => repoOfProject(p) && !hasCodeAnalysis(p));
    if (missing.length && !(await getAuth())) {
      toast('Sem login no GitHub: ' + missing.length + ' projeto(s) vão sem a análise do código. Entre em Projetos → 🐙 Importar do GitHub.', { type: 'error', timeout: 9000 });
    }
    const failed = await analyzeMissing(
      missing.map((p) => p.id),
      { job, onProgress: (done, total, name) => step('Analisando o código de ' + name + ' (' + (done + 1) + ' de ' + total + ')…') },
    );
    if (job.cancelled) return null;
    if (failed.length) toast('Não deu para analisar ' + failed.map((f) => f.name).join(', ') + ': ' + failed[0].error, { type: 'error', timeout: 9000 });
    step('Lendo trechos do código no GitHub…');
    const excerpts = await fetchProjectExcerpts(projects.map((p) => p.id), { job });
    return job.cancelled ? null : excerpts;
  } finally {
    if (preparing === job) {
      preparing = null;
      changed();
    }
  }
}

/**
 * Pede a nota à IA (providerId: 'claude' ou 'chatgpt') no navegador ao lado e a guarda no histórico. Sem projetos
 * escolhidos, abre a escolha primeiro.
 */
export async function askRating({ providerId, question } = {}) {
  if (preparing || aiJob(KEY)) {
    toast('Já há uma avaliação em andamento: acompanhe em Projetos.');
    return null;
  }
  if (!ratingProjects().length && !(await chooseRatingProjects())?.length) {
    toast('Escolha pelo menos um projeto para a IA avaliar.');
    return null;
  }
  const provider = providerOf(providerId || store.settings().aiProvider);
  const ask = String(question || '').trim() || ratingQuestion();
  const previous = latestRating(ratings(), ask);
  try {
    const excerpts = await prepare(ratingProjects());
    if (!excerpts) return null;
    // A análise pode ter acabado de mudar: os projetos são lidos de novo.
    const projects = ratingProjects();
    const evaluated = evaluatedOf(projects);
    pendingEvaluated = evaluated;
    const value = await askInBrowser({ key: KEY, providerId: provider.id, prompt: ratingPrompt(ask, { projects, excerpts }), pick: pickRatingAnswer, label: '📈 Avaliação técnica', question: ask });
    if (value == null) return null;
    const fields = parseRatingAnswer(value);
    if (!fields) throw new Error('Não achei a nota (o bloco JSON com "overall") na resposta do ' + provider.name + '.');
    const rating = await saveRating(fields, { question: ask, provider: provider.id, evaluated });
    announce(rating, previous);
    return rating;
  } catch (error) {
    toast(error.message + ' Se a resposta estiver no navegador ao lado, copie-a e cole aqui.', {
      type: 'error',
      timeout: 0,
      action: { label: '📋 Colar a resposta', onClick: () => pasteRating({ provider: provider.id, question: ask }) },
    });
    return null;
  }
}

/** O pedido (com os trechos de código) na área de transferência, para perguntar em outra IA e trazer a resposta com "Colar a resposta". */
export async function copyRatingPrompt(question = ratingQuestion()) {
  const projects = ratingProjects();
  if (!projects.length) {
    toast('Escolha os projetos da avaliação primeiro (🗂 Projetos).');
    return;
  }
  const working = toast('Montando o prompt com os trechos do código…', { timeout: 0 });
  try {
    const excerpts = await fetchProjectExcerpts(projects.map((p) => p.id));
    await copyText(ratingPrompt(question, { projects, excerpts }));
  } finally {
    working.remove();
  }
  toast('Prompt da avaliação copiado: cole em qualquer IA e traga a resposta com 📋 Colar a resposta.', { timeout: 6000 });
}

/** Tira a avaliação do histórico (e das outras máquinas, na próxima sincronização). */
export const deleteRating = (id) =>
  store.updateMeta((meta) => {
    meta.ratings = (meta.ratings || []).filter((rating) => rating.id !== id);
    meta.ratingsDeleted = [...(meta.ratingsDeleted || []), id];
  }, 'rating');
