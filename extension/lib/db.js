import { uid, normalizeUrl, hostOf, isHttpUrl, clamp, uniqueStrings } from './util.js';
import { DEFAULT_CATEGORIES, STATUSES, TYPES, FALLBACK_CATEGORY } from './taxonomy.js';
import { DEFAULT_PROMPT_TEMPLATE } from './prompt.js';
import { DEFAULT_RATING_QUESTION, DEFAULT_RATING_TEMPLATE, mergeRatings, normalizeRating, upgradeRatingTemplate } from './rating.js';
import { LEGACY_TASKS } from './repo-analysis.js';
import { DEFAULT_COMMIT_PHRASE } from './wake.js';
import { DEFAULT_TTS_VOICE, normalizeVoice } from './tts.js';
import { deleteFiles, clearFiles, fileIdsOfItem } from './files.js';
import { newerPriority } from './insights.js';
import { normalizeNote } from './notes.js';
import { mergeWeeklyReviews } from './weekly.js';
import { mergeCourseProgress, normalizeCourseProgress } from './course.js';
import { mergeRequests, normalizeRequests } from './project-requests.js';

export { normalizeNote };

export const APP_ID = 'estudoteca';
export const SCHEMA_VERSION = 1;

const META_KEY = 'meta';
export const ITEM_PREFIX = 'item:';
export const CONTENT_PREFIX = 'content:';
export const PROJECT_PREFIX = 'project:';
export const NOTE_PREFIX = 'note:';
const TOMBSTONES_KEY = 'tombstones';

const STATUS_IDS = new Set(STATUSES.map((s) => s.id));
const TYPE_IDS = new Set(TYPES.map((t) => t.id));
export const PROJECT_STATUSES = [
  { id: 'idea', label: 'Ideia' },
  { id: 'active', label: 'Em andamento' },
  { id: 'done', label: 'Concluído' },
];

/** Materiais de estudo anexados a um item (gerados no Gemini Notebook, por IA ou à mão). */
export const MATERIAL_KINDS = {
  flashcards: { label: 'Flashcards', icon: '🃏' },
  summary: { label: 'Resumo', icon: '📝' },
  video: { label: 'Vídeo', icon: '🎬' },
  audio: { label: 'Áudio', icon: '🎧' },
};
export const MATERIAL_ORIGINS = {
  notebook: 'Gemini Notebook',
  ai: 'IA',
  upload: 'anexado',
  manual: 'manual',
};
export const MAX_BOX = 6;

function normalizeMaterial(raw) {
  const kind = MATERIAL_KINDS[raw.kind] ? raw.kind : 'summary';
  const material = {
    id: String(raw.id || uid('mat')),
    kind,
    title: String(raw.title || '').trim().slice(0, 200),
    origin: MATERIAL_ORIGINS[raw.origin] ? raw.origin : 'manual',
    tired: raw.tired !== false,
    createdAt: Number(raw.createdAt) || Date.now(),
    seenAt: Number(raw.seenAt) || null,
  };
  material.updatedAt = Number(raw.updatedAt) || material.createdAt;
  if (kind === 'flashcards') {
    material.cards = (Array.isArray(raw.cards) ? raw.cards : [])
      .filter((c) => c && String(c.q || '').trim() && String(c.a || '').trim())
      .map((c) => ({
        id: String(c.id || uid('fc')),
        q: String(c.q).trim().slice(0, 2000),
        a: String(c.a).trim().slice(0, 4000),
        box: clamp(Math.round(Number(c.box) || 0), 0, MAX_BOX),
        due: Number(c.due) || 0,
        reviewedAt: Number(c.reviewedAt) || 0,
      }));
  } else if (kind === 'summary') {
    material.text = String(raw.text || '');
  } else {
    material.fileId = raw.fileId ? String(raw.fileId) : '';
    material.url = isHttpUrl(raw.url) ? String(raw.url) : '';
    material.name = String(raw.name || '').slice(0, 200);
    material.mime = String(raw.mime || '');
    material.size = Math.max(0, Number(raw.size) || 0);
    material.durationSec = Math.max(0, Number(raw.durationSec) || 0);
  }
  return material;
}

function normalizeFile(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  return {
    id: String(raw.id),
    name: String(raw.name || 'arquivo').slice(0, 300),
    mime: String(raw.mime || 'application/octet-stream'),
    size: Math.max(0, Number(raw.size) || 0),
    sha256: String(raw.sha256 || ''),
    pages: Math.max(0, Math.round(Number(raw.pages) || 0)),
    durationSec: Math.max(0, Number(raw.durationSec) || 0),
  };
}

export const DEFAULT_SETTINGS = Object.freeze({
  aiProvider: 'claude',
  autoSend: true,
  // Conteúdo novo recebe a nota da IA sozinho (background.js), se houver objetivo principal.
  autoScore: true,
  maxPromptChars: 30000,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  focusMinutes: 25,
  breakMinutes: 5,
  reviewEnabled: true,
  reviewIntervals: [3, 7, 21, 60],
  wipLimit: 3,
  closeTabsAfterBulk: false,
  skipPinnedTabs: true,
  transcriptLangs: 'pt, en',
  focusCategories: [],
  mainGoal: '',
  readerFontSize: 18,
  theme: 'dark',
  // Fonte da interface: 'opendyslexic' ou 'system' (a normal do Windows).
  font: 'opendyslexic',
  // Fundo das janelas do app e da anotação: 'mica' (a aurora), 'wallpaper' (translúcido, com o papel de parede) ou
  // 'solid'.
  backdrop: 'mica',
  style: 'mono',
  // App maximizado: a barra de título do Chrome fica escondida (atrás da barra de tarefas no topo ou acima da borda da tela).
  compactTitleBar: true,
  // "Oi, Jorge" (listen/): a frase que abre a anotação por voz (outras separadas por ";"), a tolerância ao reconhecê-la
  // ('exact', 'normal' ou 'loose'), o idioma dela, o som ao ouvir e quando ouvir ('chrome': sempre que o Chrome estiver
  // aberto; 'app': só com a Sinapse aberta). Ligar ou desligar fica em cada computador (chrome.storage.local,
  // listen/control.js).
  wakePhrase: 'oi jorge',
  wakeSensitivity: 'normal',
  wakeLang: 'pt-BR',
  wakeSound: true,
  wakeScope: 'chrome',
  // O comando de voz "fiz commit hoje?" (na mesma escuta da frase): ligado, as frases (separadas por ";") e se a
  // resposta também é falada (sempre vem numa notificação).
  voiceCommitEnabled: true,
  voiceCommitPhrase: DEFAULT_COMMIT_PHRASE,
  voiceCommitSpeak: true,
  // A voz das respostas faladas (lib/tts.js): a neural Faber, no computador; sem ela instalada, a do Windows.
  ttsVoice: DEFAULT_TTS_VOICE,
  // A voz (anotação e "oi jorge") é reconhecida no computador, com o idioma baixado no Chrome; ligado, sem o idioma,
  // ela vai para o serviço de voz do Google, pela internet.
  voiceCloud: false,
  // Client ID do OAuth App do usuário (público; o token fica fora do meta, em lib/github.js).
  githubClientId: '',
  // A cor de destaque do app (#rrggbb): vazia, segue a cor de destaque do Windows (lib/accent.js).
  accentColor: '',
  // 🟩 O quadro de contribuições do GitHub no Painel: o usuário (vazio = o da sessão do GitHub), o período (lib/
  // contributions.js, BOARD_PERIODS) e a cor dos quadrados (vazio = a cor de destaque do app).
  githubLogin: '',
  githubBoardPeriod: '1a',
  githubBoardColor: '',
  // 📈 Avaliação técnica (lib/rating.js): a pergunta do painel em Projetos, o modelo do pedido à IA e os projetos
  // (ids) que ela lê, escolhidos pela pessoa.
  ratingQuestion: DEFAULT_RATING_QUESTION,
  ratingTemplate: DEFAULT_RATING_TEMPLATE,
  ratingProjects: [],
});

const storage = () => chrome.storage.local;

// ---------- normalização ----------

function normalizeCategory(raw) {
  return {
    id: String(raw.id || uid('cat')),
    name: String(raw.name || 'Sem nome').slice(0, 80),
    icon: String(raw.icon || '📁').slice(0, 8),
    color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#64748b',
    keywords: uniqueStrings(raw.keywords),
    patterns: Array.isArray(raw.patterns) ? raw.patterns.filter((p) => typeof p === 'string') : [],
    subcategories: (Array.isArray(raw.subcategories) ? raw.subcategories : [])
      .filter((s) => s && String(s.name || '').trim())
      .map((s) => ({ name: String(s.name).trim().slice(0, 80), keywords: uniqueStrings(s.keywords) })),
  };
}

export function normalizeMeta(raw = {}) {
  const meta = { ...raw };
  meta.schemaVersion = SCHEMA_VERSION;
  meta.createdAt = Number(meta.createdAt) || Date.now();
  meta.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(meta.settings || {}) };
  if (!Array.isArray(meta.settings.reviewIntervals) || !meta.settings.reviewIntervals.length) {
    meta.settings.reviewIntervals = [...DEFAULT_SETTINGS.reviewIntervals];
  }
  // O modelo padrão antigo do overall (a carta do FIFA) vira o novo; um modelo editado pela pessoa fica como está.
  meta.settings.ratingTemplate = upgradeRatingTemplate(meta.settings.ratingTemplate);
  meta.settings.ratingProjects = uniqueStrings(meta.settings.ratingProjects).slice(0, 200);
  meta.settings.githubLogin = String(meta.settings.githubLogin || '').trim().replace(/^@/, '').slice(0, 39);
  if (!/^#[0-9a-f]{6}$/i.test(meta.settings.githubBoardColor)) meta.settings.githubBoardColor = '';
  meta.settings.ttsVoice = normalizeVoice(meta.settings.ttsVoice);
  meta.settings.accentColor = /^#[0-9a-f]{6}$/i.test(meta.settings.accentColor) ? meta.settings.accentColor.toLowerCase() : '';
  const categories = Array.isArray(meta.categories) && meta.categories.length ? meta.categories : structuredClone(DEFAULT_CATEGORIES);
  meta.categories = categories.map(normalizeCategory);
  if (!meta.categories.some((c) => c.id === FALLBACK_CATEGORY)) {
    meta.categories.push(normalizeCategory(DEFAULT_CATEGORIES.find((c) => c.id === FALLBACK_CATEGORY)));
  }
  meta.hints = meta.hints && typeof meta.hints === 'object' ? meta.hints : {};
  meta.studyLog = meta.studyLog && typeof meta.studyLog === 'object' ? meta.studyLog : {};
  // 📈 As avaliações técnicas e os ids das excluídas (para elas não voltarem pela sincronização de outra máquina).
  meta.ratingsDeleted = uniqueStrings(meta.ratingsDeleted).slice(-2000);
  meta.weeklyReviews = mergeWeeklyReviews(meta.weeklyReviews);
  // 🧭 O progresso das aulas do curso da aba Estudar.
  meta.course = normalizeCourseProgress(meta.course);
  meta.ratings = mergeRatings((Array.isArray(meta.ratings) ? meta.ratings : []).map(normalizeRating).filter(Boolean), [], meta.ratingsDeleted);
  return meta;
}

export function normalizeItem(raw = {}) {
  const it = { ...raw };
  it.id = String(it.id || uid('itm'));
  // Só http(s); tópicos e arquivos locais não têm URL.
  it.url = isHttpUrl(it.url) ? String(it.url) : '';
  it.canonicalUrl = it.url ? normalizeUrl(it.url) : '';
  it.title = String(it.title || it.url || 'Sem título').trim().slice(0, 500);
  it.provisionalTitle = !!it.provisionalTitle;
  it.description = String(it.description || '').slice(0, 5000);
  it.type = TYPE_IDS.has(it.type) ? it.type : 'article';
  it.category = String(it.category || FALLBACK_CATEGORY);
  it.categorySource = it.categorySource === 'user' ? 'user' : 'auto';
  it.subcategories = uniqueStrings(it.subcategories).slice(0, 12);
  it.status = STATUS_IDS.has(it.status) ? it.status : 'todo';
  it.important = !!it.important;
  const minutes = Number(it.estimatedMinutes);
  it.estimatedMinutes = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
  const progress = it.progress || {};
  it.progress = {
    percent: clamp(Number(progress.percent) || 0, 0, 100),
    position: Math.max(0, Number(progress.position) || 0),
    scroll: clamp(Number(progress.scroll) || 0, 0, 1),
    page: Math.max(0, Math.round(Number(progress.page) || 0)),
  };
  it.lessons = (Array.isArray(it.lessons) ? it.lessons : [])
    .filter((l) => l && String(l.title || '').trim())
    .map((l) => ({ id: String(l.id || uid('lsn')), title: String(l.title).trim().slice(0, 300), done: !!l.done }));
  it.notes = String(it.notes || '');
  it.summary = String(it.summary || '');
  it.highlights = (Array.isArray(it.highlights) ? it.highlights : [])
    .filter((h) => h && String(h.text || '').trim())
    .map((h) => ({
      id: String(h.id || uid('hl')),
      text: String(h.text).slice(0, 5000),
      source: h.source === 'transcript' ? 'transcript' : 'article',
      ...(Number(h.page) > 0 ? { page: Math.round(Number(h.page)) } : {}),
      createdAt: Number(h.createdAt) || Date.now(),
    }));
  it.links = uniqueStrings(it.links).filter((id) => id !== it.id);
  const source = it.source && typeof it.source === 'object' ? it.source : {};
  it.source = { domain: hostOf(it.url), siteName: String(source.siteName || ''), author: String(source.author || '') };
  it.video = it.video && typeof it.video === 'object' && it.video.id
    ? { platform: it.video.platform || 'youtube', id: String(it.video.id), playlistId: it.video.playlistId || null, durationSec: Number(it.video.durationSec) || 0 }
    : it.video && it.video.playlistId
      ? { platform: 'youtube', id: null, playlistId: String(it.video.playlistId), durationSec: 0 }
      : null;
  it.thumbnail = isHttpUrl(it.thumbnail) ? it.thumbnail : '';
  it.hasArticle = !!it.hasArticle;
  it.hasTranscript = !!it.hasTranscript;
  it.hasPdfText = !!it.hasPdfText;
  it.file = normalizeFile(it.file);
  it.materials = (Array.isArray(it.materials) ? it.materials : []).filter((m) => m && typeof m === 'object').map(normalizeMaterial);
  it.tired = !!it.tired;
  it.summaryTired = !!it.summaryTired;
  it.notebook = it.notebook && typeof it.notebook === 'object'
    ? { url: isHttpUrl(it.notebook.url) ? String(it.notebook.url) : '', requestedAt: Number(it.notebook.requestedAt) || null }
    : null;
  it.review = it.review && typeof it.review === 'object' && Number(it.review.nextAt)
    ? { stage: Math.max(0, Number(it.review.stage) || 0), nextAt: Number(it.review.nextAt) }
    : null;
  const ai = it.aiPriority;
  it.aiPriority = ai && typeof ai === 'object' && Number.isFinite(Number(ai.score))
    ? {
        score: clamp(Math.round(Number(ai.score)), 0, 10),
        reason: String(ai.reason || '').slice(0, 300),
        goal: String(ai.goal || '').slice(0, 2000),
        at: Number(ai.at) || Date.now(),
        // 'roadmap': a nota que o conhecimento traz do roadmap, até a IA dar a dela.
        ...(ai.source === 'roadmap' ? { source: 'roadmap' } : {}),
      }
    : null;
  it.timeSpentSec = Math.max(0, Math.round(Number(it.timeSpentSec) || 0));
  it.openedAt = Number(it.openedAt) || null;
  it.studiedAt = Number(it.studiedAt) || null;
  it.createdAt = Number(it.createdAt) || Date.now();
  it.updatedAt = Number(it.updatedAt) || it.createdAt;
  return it;
}

const list = (value) => (Array.isArray(value) ? value : []);
const score100 = (value) => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : clamp(Math.round(Number(value)), 0, 100));
const lineNumber = (value) => Math.max(0, Math.round(Number(value) || 0));
const SEVERITIES = new Set(['alta', 'media', 'baixa']);
const severity = (value) => {
  const text = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return SEVERITIES.has(text) ? text : 'media';
};
// As tarefas que a análise antiga criava sozinha, ainda não feitas, saem dos projetos (lib/repo-analysis.js).
const LEGACY = new Set(LEGACY_TASKS.map((text) => text.toLowerCase()));

/** Um achado da análise do código ou da revisão da IA: arquivo e linha, o problema e como resolver. */
function normalizeFinding(raw) {
  if (!raw || typeof raw !== 'object' || !String(raw.text || '').trim()) return null;
  return {
    id: String(raw.id || '').slice(0, 40),
    dim: String(raw.dim || '').slice(0, 40),
    severity: severity(raw.severity),
    file: String(raw.file || '').slice(0, 400),
    line: lineNumber(raw.line),
    text: String(raw.text).trim().slice(0, 400),
    fix: String(raw.fix || '').trim().slice(0, 400),
  };
}

/**
 * A análise automática do repositório. A versão 2 (lib/repo-analysis.js) mede o código; a antiga (sem version) só
 * verificava a vitrine do repositório (README, licença, CI…): dela ficam só as linguagens, a stack e o resumo, e a
 * tela pede para analisar de novo.
 */
function normalizeAnalysis(a) {
  if (!a || typeof a !== 'object') return null;
  const common = {
    summary: String(a.summary || '').slice(0, 2000),
    languages: list(a.languages).slice(0, 10).map((l) => ({ name: String(l.name || ''), pct: Number(l.pct) || 0 })),
    stack: uniqueStrings(a.stack).slice(0, 40),
    stats: Object.fromEntries(Object.entries(a.stats && typeof a.stats === 'object' ? a.stats : {}).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean')),
  };
  if (Number(a.version) !== 2) return { version: 1, score: null, ...common };
  return {
    version: 2,
    score: score100(a.score),
    ...common,
    ref: String(a.ref || '').slice(0, 200),
    lowConfidence: !!a.lowConfidence,
    dimensions: list(a.dimensions)
      .slice(0, 12)
      .map((d) => ({ id: String(d?.id || '').slice(0, 40), label: String(d?.label || '').slice(0, 80), score: score100(d?.score), detail: String(d?.detail || '').slice(0, 400) }))
      .filter((d) => d.id),
    metrics: Object.fromEntries(
      Object.entries(a.metrics && typeof a.metrics === 'object' ? a.metrics : {})
        .filter(([, v]) => typeof v === 'number' || (Array.isArray(v) && v.every((x) => typeof x === 'string')))
        .map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 10) : v]),
    ),
    findings: list(a.findings).slice(0, 20).map(normalizeFinding).filter(Boolean),
    hotspots: list(a.hotspots)
      .slice(0, 4)
      .map((h) => ({ file: String(h?.file || '').slice(0, 400), line: lineNumber(h?.line), end: lineNumber(h?.end), name: String(h?.name || '').slice(0, 120), why: String(h?.why || '').slice(0, 60) }))
      .filter((h) => h.file),
  };
}

/** A revisão da IA: o texto em Markdown e, se a resposta trouxe o bloco JSON, a nota, as dimensões e os achados. */
function normalizeReview(ai) {
  if (!ai || typeof ai !== 'object' || !String(ai.text || '').trim()) return null;
  return {
    text: String(ai.text).slice(0, 100000),
    provider: String(ai.provider || ''),
    at: Number(ai.at) || Date.now(),
    score: score100(ai.score),
    summary: String(ai.summary || '').slice(0, 1200),
    dimensions: list(ai.dimensions)
      .slice(0, 12)
      .map((d) => ({ id: String(d?.id || '').slice(0, 40), label: String(d?.label || '').slice(0, 80), score: score100(d?.score), comment: String(d?.comment || '').slice(0, 400) }))
      .filter((d) => d.id && d.score != null),
    findings: list(ai.findings).slice(0, 20).map(normalizeFinding).filter(Boolean),
    // O relatório em Markdown gravado na pasta de dados (análise do Claude Code), quando há.
    ...(/^analises\/[\w.-]+\.md$/.test(String(ai.report || '')) ? { report: String(ai.report) } : {}),
  };
}

/** Repositório do GitHub ligado ao projeto: a análise automática do código, a revisão da IA e a evolução da nota. */
function normalizeRepo(raw) {
  if (!raw || typeof raw !== 'object' || !/^[\w.-]+\/[\w.-]+$/.test(String(raw.fullName || ''))) return null;
  return {
    fullName: String(raw.fullName),
    private: !!raw.private,
    analyzedAt: Number(raw.analyzedAt) || 0,
    analysis: normalizeAnalysis(raw.analysis),
    ai: normalizeReview(raw.ai),
    history: list(raw.history)
      .map((h) => ({ at: Number(h?.at) || 0, score: score100(h?.score) }))
      .filter((h) => h.at && h.score != null)
      .slice(-30),
  };
}

export function normalizeProject(raw = {}) {
  return {
    id: String(raw.id || uid('prj')),
    name: String(raw.name || 'Novo projeto').trim().slice(0, 200),
    description: String(raw.description || ''),
    goal: String(raw.goal || ''),
    status: PROJECT_STATUSES.some((s) => s.id === raw.status) ? raw.status : 'idea',
    repoUrl: isHttpUrl(raw.repoUrl) ? raw.repoUrl : '',
    repo: normalizeRepo(raw.repo),
    itemIds: uniqueStrings(raw.itemIds),
    tasks: (Array.isArray(raw.tasks) ? raw.tasks : [])
      .filter((t) => t && String(t.text || '').trim())
      .map((t) => ({ id: String(t.id || uid('tsk')), text: String(t.text).trim().slice(0, 500), done: !!t.done }))
      .filter((t) => t.done || !LEGACY.has(t.text.toLowerCase())),
    notes: String(raw.notes || ''),
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
    // Só aparecem no arquivo quando valem: projeto importante (a estrela) e pedidos ao PC (project-requests.js).
    ...(raw.important === true ? { important: true } : {}),
    ...(normalizeRequests(raw.requests) ? { requests: normalizeRequests(raw.requests) } : {}),
  };
}

export function createItem(data = {}) {
  const now = Date.now();
  return normalizeItem({ ...data, id: uid('itm'), createdAt: now, updatedAt: now });
}

export function createProject(data = {}) {
  const now = Date.now();
  return normalizeProject({ ...data, id: uid('prj'), createdAt: now, updatedAt: now });
}

// ---------- leitura e escrita ----------

async function allKeys() {
  if (typeof storage().getKeys === 'function') return storage().getKeys();
  return Object.keys(await storage().get(null));
}

async function listByPrefix(prefix, normalize) {
  const keys = (await allKeys()).filter((k) => k.startsWith(prefix));
  if (!keys.length) return [];
  const data = await storage().get(keys);
  return keys.map((k) => data[k]).filter(Boolean).map(normalize);
}

export async function getMeta() {
  const { [META_KEY]: raw } = await storage().get(META_KEY);
  if (raw) return normalizeMeta(raw);
  const meta = normalizeMeta({});
  await storage().set({ [META_KEY]: meta });
  return meta;
}

export async function saveMeta(meta) {
  const normalized = normalizeMeta(meta);
  await storage().set({ [META_KEY]: normalized });
  return normalized;
}

/** Lembra a categoria escolhida pelo usuário para uma fonte (canal, autor ou domínio). */
export async function rememberHint(key, categoryId) {
  if (!key || !categoryId) return;
  const meta = await getMeta();
  if (meta.hints[key] === categoryId) return;
  meta.hints[key] = categoryId;
  await saveMeta(meta);
}

export const listItems = () => listByPrefix(ITEM_PREFIX, normalizeItem);
export const listProjects = () => listByPrefix(PROJECT_PREFIX, normalizeProject);
export const listNotes = () => listByPrefix(NOTE_PREFIX, normalizeNote);

export async function loadAll() {
  const [meta, items, projects, notes] = await Promise.all([getMeta(), listItems(), listProjects(), listNotes()]);
  return { meta, items, projects, notes };
}

export async function getItem(id) {
  const key = ITEM_PREFIX + id;
  const { [key]: raw } = await storage().get(key);
  return raw ? normalizeItem(raw) : null;
}

/** Grava o item como está (o chamador define updatedAt). */
export async function putItem(item) {
  const normalized = normalizeItem(item);
  await storage().set({ [ITEM_PREFIX + normalized.id]: normalized });
  return normalized;
}

/** Grava vários itens numa escrita só (o chamador define updatedAt). */
export async function putItems(items) {
  const normalized = items.map(normalizeItem);
  await storage().set(Object.fromEntries(normalized.map((it) => [ITEM_PREFIX + it.id, it])));
  return normalized;
}

export async function saveItem(item) {
  return putItem({ ...item, updatedAt: Date.now() });
}

export async function findItemByUrl(url) {
  const canonical = normalizeUrl(url);
  if (!canonical) return null;
  return (await listItems()).find((it) => it.canonicalUrl === canonical) || null;
}

export async function deleteItems(ids) {
  const idSet = new Set(ids);
  if (!idSet.size) return;
  const before = await listItems();
  const fileIds = before.filter((it) => idSet.has(it.id)).flatMap(fileIdsOfItem);
  await storage().remove([...idSet].flatMap((id) => [ITEM_PREFIX + id, CONTENT_PREFIX + id]));
  if (fileIds.length) await deleteFiles(fileIds).catch((e) => console.warn('Sinapse: arquivos não removidos', e));
  await rememberDeleted('items', [...idSet]);
  const [items, projects] = await Promise.all([listItems(), listProjects()]);
  const writes = {};
  const now = Date.now();
  for (const it of items) {
    if (it.links.some((l) => idSet.has(l))) writes[ITEM_PREFIX + it.id] = { ...it, links: it.links.filter((l) => !idSet.has(l)), updatedAt: now };
  }
  for (const p of projects) {
    if (p.itemIds.some((l) => idSet.has(l))) writes[PROJECT_PREFIX + p.id] = { ...p, itemIds: p.itemIds.filter((l) => !idSet.has(l)), updatedAt: now };
  }
  if (Object.keys(writes).length) await storage().set(writes);
}

export async function getContent(id) {
  const key = CONTENT_PREFIX + id;
  const { [key]: raw } = await storage().get(key);
  return raw || null;
}

/** Mescla o patch no conteúdo pesado (artigo e/ou transcrição) do item. */
export async function saveContent(id, patch) {
  const current = (await getContent(id)) || {};
  const next = { ...current, ...patch, updatedAt: Date.now() };
  for (const key of Object.keys(patch)) if (patch[key] == null) delete next[key];
  await storage().set({ [CONTENT_PREFIX + id]: next });
  return next;
}

export async function putProject(project) {
  const normalized = normalizeProject(project);
  await storage().set({ [PROJECT_PREFIX + normalized.id]: normalized });
  return normalized;
}

export async function deleteProject(id) {
  await storage().remove(PROJECT_PREFIX + id);
  await rememberDeleted('projects', [id]);
}

/** Grava a anotação como está (o chamador define updatedAt). */
export async function putNote(note) {
  const normalized = normalizeNote(note);
  await storage().set({ [NOTE_PREFIX + normalized.id]: normalized });
  return normalized;
}

export async function getNote(id) {
  const key = NOTE_PREFIX + id;
  const { [key]: raw } = await storage().get(key);
  return raw ? normalizeNote(raw) : null;
}

export async function deleteNote(id) {
  await storage().remove(NOTE_PREFIX + id);
  await rememberDeleted('notes', [id]);
}

/**
 * Exclusões lembradas: { items: { id: quando }, projects: {…}, notes: {…} }. A sincronização com o workspace
 * grava cada uma como lápide na pasta, para a exclusão chegar às outras máquinas em vez de o item voltar.
 */
export async function getTombstones() {
  const { [TOMBSTONES_KEY]: raw } = await storage().get(TOMBSTONES_KEY);
  return { items: { ...(raw?.items || {}) }, projects: { ...(raw?.projects || {}) }, notes: { ...(raw?.notes || {}) } };
}

export const saveTombstones = (tombstones) => storage().set({ [TOMBSTONES_KEY]: tombstones });

async function rememberDeleted(kind, ids) {
  const tombstones = await getTombstones();
  for (const id of ids) tombstones[kind][id] = Date.now();
  await saveTombstones(tombstones);
}

/** Apaga tudo: chrome.storage e os arquivos (PDFs, vídeos, áudios) do IndexedDB. */
export async function clearAll() {
  await storage().clear();
  await clearFiles().catch((e) => console.warn('Sinapse: arquivos não removidos', e));
}

export async function bytesInUse() {
  return storage().getBytesInUse(null);
}

// ---------- exportação e importação ----------

export async function exportData({ includeContent = true } = {}) {
  const { meta, items, projects, notes } = await loadAll();
  const data = {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: { settings: meta.settings, categories: meta.categories, hints: meta.hints, studyLog: meta.studyLog, ratings: meta.ratings, ratingsDeleted: meta.ratingsDeleted, weeklyReviews: meta.weeklyReviews, course: meta.course },
    items,
    projects,
    notes,
  };
  if (includeContent && items.length) {
    const raw = await storage().get(items.map((it) => CONTENT_PREFIX + it.id));
    data.contents = {};
    for (const it of items) if (raw[CONTENT_PREFIX + it.id]) data.contents[it.id] = raw[CONTENT_PREFIX + it.id];
  }
  return data;
}

export function inspectImport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('O arquivo não contém um objeto JSON.');
  if (data.app !== APP_ID) throw new Error('Este JSON não foi exportado pela Sinapse.');
  if (!Array.isArray(data.items)) throw new Error('O arquivo não tem a lista de itens.');
  if ((Number(data.schemaVersion) || 1) > SCHEMA_VERSION) throw new Error('O arquivo veio de uma versão mais nova da Sinapse. Atualize a extensão antes de importar.');
  return {
    items: data.items.length,
    projects: Array.isArray(data.projects) ? data.projects.length : 0,
    notes: Array.isArray(data.notes) ? data.notes.length : 0,
    contents: data.contents && typeof data.contents === 'object' ? Object.keys(data.contents).length : 0,
    exportedAt: data.exportedAt || '',
  };
}

/** Junta dois textos sem perder nada: se um contém o outro, fica o maior; senão, concatena. */
function mergeText(newer, older) {
  const a = String(newer || '');
  const b = String(older || '');
  if (!b.trim() || a.includes(b.trim())) return a;
  if (!a.trim() || b.includes(a.trim())) return b;
  return `${a}\n\n---\n_Mesclado de outra máquina:_\n\n${b}`;
}

function mergeById(newer, older) {
  const map = new Map(older.map((x) => [x.id, x]));
  for (const x of newer) map.set(x.id, x);
  return [...map.values()];
}

/**
 * Materiais são unidos por id e, em cada um, vale a versão editada por último. Nada se perde: resumos diferentes
 * são juntados e, nos flashcards, cada cartão fica com a revisão mais recente.
 */
function mergeMaterials(mine, theirs) {
  const map = new Map(theirs.map((m) => [m.id, m]));
  for (const m of mine) {
    const other = map.get(m.id);
    if (!other) {
      map.set(m.id, m);
      continue;
    }
    const [newer, older] = m.updatedAt >= other.updatedAt ? [m, other] : [other, m];
    const merged = { ...newer, seenAt: Math.max(m.seenAt || 0, other.seenAt || 0) || null };
    if (newer.kind === 'flashcards' && older.kind === 'flashcards') {
      const cards = new Map(older.cards.map((c) => [c.id, c]));
      for (const c of newer.cards) {
        const prev = cards.get(c.id);
        cards.set(c.id, !prev || c.reviewedAt >= prev.reviewedAt ? c : prev);
      }
      merged.cards = [...cards.values()];
    } else if (newer.kind === 'summary' && older.kind === 'summary') {
      // Mesmo id = mesma origem: uma versão nunca editada é a original da qual a outra saiu, então fica só a editada.
      merged.text = older.updatedAt <= older.createdAt ? newer.text : mergeText(newer.text, older.text);
    }
    map.set(m.id, merged);
  }
  return [...map.values()];
}

function mergeItems(local, incoming) {
  const newer = incoming.updatedAt > local.updatedAt ? incoming : local;
  const older = newer === incoming ? local : incoming;
  const merged = normalizeItem({
    ...newer,
    id: local.id,
    subcategories: uniqueStrings([...newer.subcategories, ...older.subcategories]).slice(0, 12),
    links: uniqueStrings([...newer.links, ...older.links]),
    highlights: mergeById(newer.highlights, older.highlights),
    lessons: newer.lessons.length ? newer.lessons : older.lessons,
    materials: mergeMaterials(newer.materials, older.materials),
    // O arquivo local já está no IndexedDB desta máquina; o de fora só entra se aqui não houver nenhum.
    file: local.file || incoming.file,
    notebook: newer.notebook?.url ? newer.notebook : older.notebook || newer.notebook,
    // A nota vale pela data em que foi dada, não pela última edição do item; a da IA vence a inicial do roadmap.
    aiPriority: newerPriority(local.aiPriority, incoming.aiPriority),
    notes: mergeText(newer.notes, older.notes),
    summary: mergeText(newer.summary, older.summary),
    timeSpentSec: Math.max(local.timeSpentSec, incoming.timeSpentSec),
    createdAt: Math.min(local.createdAt, incoming.createdAt),
    openedAt: Math.max(local.openedAt || 0, incoming.openedAt || 0) || null,
    hasArticle: local.hasArticle || incoming.hasArticle,
    hasTranscript: local.hasTranscript || incoming.hasTranscript,
    hasPdfText: local.hasPdfText || incoming.hasPdfText,
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
  });
  return JSON.stringify(merged) === JSON.stringify(local) ? null : merged;
}

function mergeProjects(local, incoming) {
  const newer = incoming.updatedAt > local.updatedAt ? incoming : local;
  const older = newer === incoming ? local : incoming;
  const merged = normalizeProject({
    ...newer,
    id: local.id,
    itemIds: uniqueStrings([...newer.itemIds, ...older.itemIds]),
    tasks: mergeById(newer.tasks, older.tasks),
    notes: mergeText(newer.notes, older.notes),
    requests: mergeRequests(newer.requests, older.requests),
    createdAt: Math.min(local.createdAt, incoming.createdAt),
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
  });
  return JSON.stringify(merged) === JSON.stringify(local) ? null : merged;
}

function mergeMeta(local, incoming = {}) {
  const meta = normalizeMeta(local);
  for (const raw of Array.isArray(incoming.categories) ? incoming.categories : []) {
    const cat = normalizeCategory(raw);
    const existing = meta.categories.find((c) => c.id === cat.id);
    if (!existing) {
      meta.categories.splice(Math.max(0, meta.categories.length - 1), 0, cat);
      continue;
    }
    existing.keywords = uniqueStrings([...existing.keywords, ...cat.keywords]);
    for (const s of cat.subcategories) {
      const mine = existing.subcategories.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
      if (mine) mine.keywords = uniqueStrings([...mine.keywords, ...s.keywords]);
      else existing.subcategories.push(s);
    }
  }
  meta.hints = { ...(incoming.hints || {}), ...meta.hints };
  for (const [day, seconds] of Object.entries(incoming.studyLog || {})) {
    meta.studyLog[day] = Math.max(Number(meta.studyLog[day]) || 0, Number(seconds) || 0);
  }
  meta.ratingsDeleted = uniqueStrings([...meta.ratingsDeleted, ...(Array.isArray(incoming.ratingsDeleted) ? incoming.ratingsDeleted : [])]);
  const incomingRatings = (Array.isArray(incoming.ratings) ? incoming.ratings : []).map(normalizeRating).filter(Boolean);
  meta.ratings = mergeRatings(meta.ratings, incomingRatings, meta.ratingsDeleted);
  meta.weeklyReviews = mergeWeeklyReviews(meta.weeklyReviews, incoming.weeklyReviews);
  meta.course = mergeCourseProgress(meta.course, incoming.course);
  return meta;
}

/**
 * Importa um backup. mode 'merge' mescla sem apagar nada (itens casados por id, URL ou impressão digital do PDF);
 * mode 'replace' apaga a base local e grava o arquivo. Use backup.importBackup, que também cuida dos arquivos.
 */
export async function importData(data, { mode = 'merge' } = {}) {
  inspectImport(data);
  const incomingItems = data.items.map(normalizeItem);
  const incomingProjects = (Array.isArray(data.projects) ? data.projects : []).map(normalizeProject);
  const incomingNotes = (Array.isArray(data.notes) ? data.notes : []).map(normalizeNote);
  const contents = data.contents && typeof data.contents === 'object' ? data.contents : {};
  const summary = { mode, added: 0, updated: 0, unchanged: 0, projectsAdded: 0, projectsUpdated: 0, notesAdded: 0, notesUpdated: 0, contents: 0, files: 0 };

  if (mode === 'replace') {
    const writes = { [META_KEY]: normalizeMeta({ ...(data.meta || {}), createdAt: Date.now() }) };
    for (const it of incomingItems) writes[ITEM_PREFIX + it.id] = it;
    for (const p of incomingProjects) writes[PROJECT_PREFIX + p.id] = p;
    for (const n of incomingNotes) writes[NOTE_PREFIX + n.id] = n;
    for (const [id, c] of Object.entries(contents)) {
      if (writes[ITEM_PREFIX + id] && c && typeof c === 'object') {
        writes[CONTENT_PREFIX + id] = c;
        summary.contents++;
      }
    }
    // Só o chrome.storage: arquivos ainda usados pelos itens importados ficam; os órfãos saem em pruneOrphanFiles. Grava
    // antes de tirar o resto (não clear() e depois set()): sem a meta, mesmo por um instante, quem a lê cria uma padrão
    // e grava por cima das configurações importadas.
    const before = Object.keys(await storage().get(null));
    await storage().set(writes);
    // O link com o repositório de dados é desta máquina, não do backup: fica.
    const stale = before.filter((key) => !(key in writes) && key !== 'github:workspace');
    if (stale.length) await storage().remove(stale);
    summary.added = incomingItems.length;
    summary.projectsAdded = incomingProjects.length;
    summary.notesAdded = incomingNotes.length;
    return summary;
  }

  const { meta, items, projects, notes } = await loadAll();
  const original = new Map(items.map((it) => [it.id, it]));
  const byId = new Map(original);
  const byUrl = new Map(items.filter((it) => it.canonicalUrl).map((it) => [it.canonicalUrl, it]));
  // Mesmo PDF adicionado do disco nas duas máquinas. Só entre itens sem URL (links casam pela URL) e só com os que já
  // existem aqui: no próprio arquivo, um link de PDF e o mesmo PDF anexado são itens diferentes.
  const byFile = new Map(items.filter((it) => it.file?.sha256 && !it.canonicalUrl).map((it) => [it.file.sha256, it]));

  // 1ª passada: casa cada item do arquivo com um local (mesmo id, mesma URL ou mesmo PDF) para saber o id final.
  const idMap = new Map();
  for (const incoming of incomingItems) {
    const sha = !incoming.canonicalUrl && incoming.file?.sha256;
    const match = byId.get(incoming.id) || (incoming.canonicalUrl && byUrl.get(incoming.canonicalUrl)) || (sha && byFile.get(sha));
    idMap.set(incoming.id, match ? match.id : incoming.id);
    if (!match) {
      byId.set(incoming.id, incoming);
      if (incoming.canonicalUrl) byUrl.set(incoming.canonicalUrl, incoming);
    }
  }
  // Notas citam outros itens como [[id|título]]: troca os ids do arquivo pelos ids locais antes de mesclar.
  const remaps = [...idMap].filter(([from, to]) => from !== to);
  const remapRefs = (text) => remaps.reduce((acc, [from, to]) => acc.split(`[[${from}`).join(`[[${to}`), String(text || ''));

  // 2ª passada: adiciona ou mescla. Dois itens do arquivo podem cair no mesmo local: o 2º parte do que o 1º já mesclou.
  const writtenItems = new Map();
  const updatedIds = new Set();
  const unchangedIds = new Set();
  for (const raw of incomingItems) {
    const targetId = idMap.get(raw.id);
    const incoming = normalizeItem({
      ...raw,
      id: targetId,
      notes: remapRefs(raw.notes),
      summary: remapRefs(raw.summary),
      links: raw.links.map((l) => idMap.get(l) || l),
    });
    const base = writtenItems.get(targetId) || original.get(targetId);
    if (!base) {
      writtenItems.set(targetId, incoming);
      summary.added++;
      continue;
    }
    const merged = mergeItems(base, incoming);
    if (merged) {
      writtenItems.set(targetId, merged);
      if (original.has(targetId)) updatedIds.add(targetId);
    } else if (original.has(targetId)) {
      unchangedIds.add(targetId);
    }
  }
  summary.updated = updatedIds.size;
  summary.unchanged = [...unchangedIds].filter((id) => !updatedIds.has(id)).length;

  const writes = {};
  for (const it of writtenItems.values()) {
    it.links = uniqueStrings(it.links).filter((l) => l !== it.id && byId.has(l));
    writes[ITEM_PREFIX + it.id] = it;
  }

  const contentEntries = Object.entries(contents).filter(([id, c]) => idMap.has(id) && c && typeof c === 'object');
  if (contentEntries.length) {
    const localContents = await storage().get(contentEntries.map(([id]) => CONTENT_PREFIX + idMap.get(id)));
    for (const [id, c] of contentEntries) {
      const key = CONTENT_PREFIX + idMap.get(id);
      const current = localContents[key];
      if (!current) {
        writes[key] = c;
        summary.contents++;
      } else {
        const next = { ...c, ...current };
        if (JSON.stringify(next) !== JSON.stringify(current)) {
          writes[key] = next;
          summary.contents++;
        }
      }
    }
  }

  const projectsById = new Map(projects.map((p) => [p.id, p]));
  for (const incoming of incomingProjects) {
    incoming.itemIds = uniqueStrings(incoming.itemIds.map((l) => idMap.get(l) || l)).filter((l) => byId.has(l));
    incoming.notes = remapRefs(incoming.notes);
    const local = projectsById.get(incoming.id);
    if (!local) {
      writes[PROJECT_PREFIX + incoming.id] = incoming;
      summary.projectsAdded++;
      continue;
    }
    const merged = mergeProjects(local, incoming);
    if (merged) {
      writes[PROJECT_PREFIX + local.id] = merged;
      summary.projectsUpdated++;
    }
  }

  // Anotação: vale a versão editada por último. Juntar os dois textos repetiria a anotação a cada correção da
  // transcrição que chegasse de outra máquina.
  const notesById = new Map(notes.map((n) => [n.id, n]));
  for (const incoming of incomingNotes) {
    const local = notesById.get(incoming.id);
    if (!local) {
      writes[NOTE_PREFIX + incoming.id] = incoming;
      summary.notesAdded++;
    } else if (incoming.updatedAt > local.updatedAt) {
      writes[NOTE_PREFIX + local.id] = normalizeNote({ ...incoming, createdAt: Math.min(local.createdAt, incoming.createdAt) });
      summary.notesUpdated++;
    }
  }

  writes[META_KEY] = mergeMeta(meta, data.meta);
  await storage().set(writes);
  return summary;
}
