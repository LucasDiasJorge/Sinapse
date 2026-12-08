// Estudo ↔ prática. A análise de código de um projeto aponta achados (catch vazio, senha no config, função longa…);
// cada achado cai num tema, e cada tema puxa os estudos e aulas da biblioteca que tratam dele. No outro sentido, uma
// aula concluída sugere tarefas (as lições do resumo dela) nos projetos que ela ajuda: o projeto ligado ao estudo de
// origem e os projetos com achados do mesmo tema. Tudo aqui é puro (sem armazenamento); o Android tem uma cópia dos
// temas em Practice.kt — mudou aqui, mude lá.
import { normalizeText } from './util.js';

/**
 * Os temas. finding: casa com o texto do achado (já sem acento, minúsculo); dims: as dimensões da análise que caem no
 * tema quando nenhum finding casa; terms: o que procurar no título, nas subcategorias e na descrição dos estudos e aulas.
 */
export const PRACTICE_THEMES = [
  { id: 'testes', label: 'Testes automatizados', finding: /teste/, dims: ['tests'], terms: ['teste', 'tdd', 'xunit', 'jest', 'mock'] },
  { id: 'segredos', label: 'Segredos e credenciais', finding: /senha|chave|segredo|\.env\b|connection string|token/, dims: [], terms: ['segredo', 'secret', 'credencia', 'appsec', 'owasp', 'seguranca de aplica'] },
  { id: 'sql', label: 'SQL seguro (injeção)', finding: /sql montado|injec/, dims: [], terms: ['injecao', 'injection', 'owasp', 'appsec', 'sql e bancos', 'dapper', 'orm'] },
  { id: 'tls', label: 'TLS e HTTPS', finding: /tls|certificado|https/, dims: [], terms: ['tls', 'https', 'redes'] },
  { id: 'erros', label: 'Tratamento de erros e resiliência', finding: /erro engolido|captura|catch|except/, dims: ['errors'], terms: ['tratamento de erro', 'excec', 'resiliencia', 'tolerancia a falha', 'retry', 'validacao'] },
  { id: 'complexidade', label: 'Complexidade e código limpo', finding: /complexidade/, dims: ['complexity'], terms: ['complexidade ciclomatica', 'clean code', 'refatora', 'codigo legado'] },
  { id: 'funcoes', label: 'Funções e arquivos enxutos', finding: /(funcao|arquivo) .* com \d+ linhas/, dims: ['functions'], terms: ['clean code', 'refatora', 'solid', 'responsabilidade', 'shotgun'] },
  { id: 'duplicacao', label: 'Duplicação', finding: /repetido|duplica/, dims: ['duplication'], terms: ['duplica', 'refatora', 'padroes de projeto', 'design pattern', 'desacopl'] },
  { id: 'arquitetura', label: 'Organização e arquitetura', finding: /acoplad|camada|dependencia circular/, dims: ['design'], terms: ['arquitetura', 'hexagonal', 'ports and adapters', 'ddd', 'domain-driven', 'solid', 'desacopl'] },
  { id: 'legibilidade', label: 'Legibilidade', finding: /legib|nome|comentario/, dims: ['readability'], terms: ['clean code', 'legib', 'code review', 'documentacao'] },
  { id: 'seguranca', label: 'Segurança de aplicações', finding: /eval|hash|cors|xss/, dims: ['security'], terms: ['appsec', 'owasp', 'seguranca', 'autenticacao'] },
];

const themeById = new Map(PRACTICE_THEMES.map((theme) => [theme.id, theme]));
export const practiceTheme = (id) => themeById.get(id) || null;

/** O tema de um achado ({ dim, text, fix }): o primeiro cujo padrão casa com o texto; senão, o da dimensão. */
export function themeOfFinding(finding) {
  const text = normalizeText(`${finding?.text || ''} ${finding?.fix || ''}`);
  const byText = PRACTICE_THEMES.find((theme) => theme.finding.test(text));
  if (byText) return byText.id;
  return PRACTICE_THEMES.find((theme) => theme.dims.includes(finding?.dim))?.id || null;
}

/** Os temas dos achados, do mais frequente (e mais grave) ao menos. → [{ theme, findings }] */
export function themesOfFindings(findings = []) {
  const weight = { alta: 3, media: 2, baixa: 1 };
  const groups = new Map();
  for (const finding of findings) {
    const id = themeOfFinding(finding);
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(finding);
  }
  const score = (list) => list.reduce((total, f) => total + (weight[f.severity] || 1), 0);
  return [...groups].map(([id, list]) => ({ theme: themeById.get(id), findings: list })).sort((a, b) => score(b.findings) - score(a.findings));
}

/** Quanto um texto casa com os termos de um tema (0: nada). title vale mais que tags, que vale mais que o resto. */
function relevance(theme, { title = '', tags = '', rest = '' }) {
  const [t, g, r] = [normalizeText(title), normalizeText(tags), normalizeText(rest)];
  let score = 0;
  // Título e tags somam (um estudo marcado "Testes" e com "testes" no título é mais do tema que uma aula que só cita).
  for (const term of theme.terms) {
    const hit = (t.includes(term) ? 3 : 0) + (g.includes(term) ? 2 : 0);
    score += hit || (r.includes(term) ? 1 : 0);
  }
  return score;
}

const STATUS_BONUS = { doing: 0.5, todo: 0.25, done: 0 };

/**
 * Os estudos e aulas de um tema, do mais ao menos ligado. Aulas ganham um pouco (já estão prontas para estudar);
 * estudos que já viraram aula saem (a aula representa o estudo). → [{ kind: 'lesson'|'item', id, title, score }]
 */
export function studiesForTheme(themeId, { items = [], lessons = [] } = {}, limit = 3) {
  const theme = themeById.get(themeId);
  if (!theme) return [];
  const out = [];
  const withLesson = new Set(lessons.map((lesson) => lesson.source?.itemId).filter(Boolean));
  for (const lesson of lessons) {
    const score = relevance(theme, { title: lesson.title, tags: lesson.topic, rest: lesson.summary });
    if (score) out.push({ kind: 'lesson', id: lesson.id, title: lesson.title, score: score + 1 });
  }
  for (const item of items) {
    if (item.status === 'discarded' || withLesson.has(item.id)) continue;
    const score = relevance(theme, { title: item.title, tags: (item.subcategories || []).join(' '), rest: item.description });
    if (score) out.push({ kind: 'item', id: item.id, title: item.title, score: score + (STATUS_BONUS[item.status] ?? 0) });
  }
  return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR')).slice(0, limit);
}

/** Os temas de que uma aula trata (pelo título, tema e resumo). */
export function themesOfLesson(lesson) {
  return PRACTICE_THEMES.filter((theme) => relevance(theme, { title: lesson.title, tags: lesson.topic, rest: lesson.summary }) >= 2).map((theme) => theme.id);
}

const stripTags = (value) =>
  String(value || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** As lições da aula: os itens de <ul class="takeaways"> do resumo; sem eles, os objetivos. */
export function lessonTakeaways(lesson) {
  const recap = [...(lesson.steps || [])].reverse().find((step) => step.chapter === 'recap');
  const out = [];
  for (const part of recap?.body || []) {
    const list = String(part).match(/<ul class="takeaways">([\s\S]*?)<\/ul>/);
    if (!list) continue;
    for (const li of list[1].matchAll(/<li>([\s\S]*?)<\/li>/g)) out.push(stripTags(li[1]));
  }
  if (!out.length) for (const goal of lesson.goals || []) out.push(stripTags(goal.text));
  return out.filter(Boolean);
}

/** O texto da tarefa que leva uma lição da aula para o projeto. */
export const practiceTaskText = (lesson, takeaway) => `Aplicar: ${takeaway} (aula “${lesson.title}”)`.slice(0, 500);

/**
 * Os projetos em que a aula ajuda, do mais ao menos ligado: os que têm o estudo de origem e os com achados de um tema
 * da aula. → [{ project, why }]
 */
export function projectsForLesson(lesson, projects = []) {
  const themes = new Set(themesOfLesson(lesson));
  const out = [];
  for (const project of projects) {
    if (project.status === 'done') continue;
    const linked = !!lesson.source?.itemId && (project.itemIds || []).includes(lesson.source.itemId);
    const findings = [...(project.repo?.analysis?.findings || []), ...(project.repo?.ai?.findings || [])];
    const hits = findings.filter((finding) => themes.has(themeOfFinding(finding)));
    if (!linked && !hits.length) continue;
    const why = [linked && 'ligado ao estudo da aula', hits.length && `${hits.length} achado(s) de ${[...new Set(hits.map((f) => themeById.get(themeOfFinding(f)).label.toLowerCase()))].join(', ')}`].filter(Boolean).join(' · ');
    out.push({ project, why, score: (linked ? 100 : 0) + hits.length });
  }
  return out.sort((a, b) => b.score - a.score || (b.project.updatedAt || 0) - (a.project.updatedAt || 0)).map(({ project, why }) => ({ project, why }));
}

// "Projeto para estudar": a análise do código achou problemas em muitos temas diferentes (o painel 🎯 Para estudar
// fica cheio). É onde estudar rende mais prática.
export const STUDY_PROJECT_MIN_THEMES = 4;

/** Os temas de estudo dos achados de um projeto (análise automática e revisão da IA). */
export const projectThemes = (project) => themesOfFindings([...(project?.repo?.analysis?.findings || []), ...(project?.repo?.ai?.findings || [])]);

/** O projeto tem tópicos "Para estudar" em pelo menos STUDY_PROJECT_MIN_THEMES temas. */
export const isStudyProject = (project) => projectThemes(project).length >= STUDY_PROJECT_MIN_THEMES;
