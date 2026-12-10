// O plano do dia no computador: lê plano/trilha.json e plano/hoje.json do workspace (pelo GitHub, com o link do
// repositório, ou pelo host local, com cópia em chrome.storage para quando eles não respondem), as aulas (a cópia que a aba Estudar guarda) e o progresso (meta.course);
// guarda as configurações dos lembretes e as respostas deste aparelho (plano/respostas/desktop.json).
// Usado pelo background (notificações), pelo popup da pergunta (quiz/) e pela aba Estudar (a trilha).
import * as db from './db.js';
import { parseLessonFile } from './course.js';
import { getLink, openRemote } from './github-workspace.js';
import { answersFile, doneToday, normalizeReminders, PHONE_ANSWERS_FILE, PLAN_FILES, recordAnswer, recordSkip, TODAY_FILE, TRAIL_FILE } from './daily.js';

const HOST = 'com.lucasjorge.estudoteca';
const PLAN_KEY = 'plan-files';
const LESSONS_KEY = 'lesson-files';
const REMINDERS_KEY = 'reminders';
const STATE_KEY = 'reminders-state';
const ANSWERS_KEY = 'quiz-answers';
const DEVICE = 'desktop';

const parse = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

/** Pede ao GitHub (com o link) ou ao host os arquivos do plano; sem eles (ou com erro), fica a última cópia. */
export async function refreshPlanFiles() {
  try {
    const remote = await openRemote();
    const reply = remote ? { ok: true, ...(await remote.call('read', { paths: PLAN_FILES })) } : await chrome.runtime.sendNativeMessage(HOST, { id: 1, type: 'read', paths: PLAN_FILES });
    if (!reply?.ok) return false;
    const files = Object.fromEntries((reply.files || []).map((file) => [file.path, file.text]));
    await chrome.storage.local.set({ [PLAN_KEY]: { files, loadedAt: Date.now() } });
    return true;
  } catch {
    return false;
  }
}

/** Só a trilha (plano/trilha.json), da última cópia. */
export async function loadTrail() {
  const { [PLAN_KEY]: plan } = await chrome.storage.local.get(PLAN_KEY);
  return parse(plan?.files?.[TRAIL_FILE]);
}

/** A trilha, o plano de hoje, as aulas e o progresso: { trail, today, lessons, progress }. */
export async function loadPlan() {
  const { [PLAN_KEY]: plan, [LESSONS_KEY]: lessonFiles } = await chrome.storage.local.get([PLAN_KEY, LESSONS_KEY]);
  const lessons = Object.entries(lessonFiles?.files || {})
    .map(([path, text]) => parseLessonFile(text, path).lesson)
    .filter(Boolean);
  const meta = await db.getMeta();
  return {
    trail: parse(plan?.files?.[TRAIL_FILE]),
    today: parse(plan?.files?.[TODAY_FILE]),
    lessons,
    progress: meta.course || {},
  };
}

export async function getReminders() {
  const { [REMINDERS_KEY]: raw } = await chrome.storage.local.get(REMINDERS_KEY);
  return normalizeReminders(raw || {});
}

export async function setReminders(patch) {
  const next = normalizeReminders({ ...(await getReminders()), ...patch });
  await chrome.storage.local.set({ [REMINDERS_KEY]: next });
  return next;
}

export async function getReminderState() {
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  return state || null;
}

export const setReminderState = (state) => chrome.storage.local.set({ [STATE_KEY]: state });

/** As respostas das perguntas dadas neste computador, para a sincronização pelo GitHub. */
export async function getAnswers() {
  const { [ANSWERS_KEY]: answers } = await chrome.storage.local.get(ANSWERS_KEY);
  return answers || null;
}

/** As perguntas respondidas ou puladas hoje, aqui ou no celular (dele, até onde a última leitura do workspace sabe). */
export async function getDoneToday() {
  const { [PLAN_KEY]: plan } = await chrome.storage.local.get(PLAN_KEY);
  return doneToday([await getAnswers(), parse(plan?.files?.[PHONE_ANSWERS_FILE])]);
}

/** Guarda a resposta (o próximo plano do dia já leva em conta o que você errou). */
export const saveAnswer = (key, right) => updateAnswers((current) => recordAnswer(current, key, right));

/** Guarda que a pergunta foi pulada hoje. */
export const saveSkip = (key) => updateAnswers((current) => recordSkip(current, key));

/** Muda as respostas deste aparelho aqui e no workspace. */
async function updateAnswers(change) {
  const next = change(await getAnswers());
  await chrome.storage.local.set({ [ANSWERS_KEY]: next });
  // Com o link, a resposta vai na próxima sincronização (app/sync.js).
  if (await getLink()) return next;
  chrome.runtime
    .sendNativeMessage(HOST, { id: 1, type: 'write', files: [{ path: answersFile(DEVICE), text: `${JSON.stringify(next, null, 2)}\n` }] })
    .catch(() => {});
  return next;
}
