// 📈 Avaliação técnica: a nota de 0 a 100 que a IA dá ao CÓDIGO dos projetos que a pessoa escolhe, com as dimensões
// (arquitetura, qualidade, complexidade, erros, dados, testes, segurança…) e a nota de cada projeto. Funções puras: o
// pedido (o modelo é editável nas Configurações e a pergunta, no painel), com a análise automática do código de cada
// projeto e trechos dele; a leitura do JSON da resposta; e o histórico (meta.ratings), que o painel de evolução analisa
// (lib/evolution.js).
import { AI_PROVIDERS } from './ai.js';
import { fenceOf } from './code-analysis.js';
import { ANALYSIS_VERSION } from './repo-analysis.js';
import { fillTemplate, jsonObjects, oneLine, stripJsonBlocks } from './prompt.js';
import { parseReviewAnswer } from './code-review.js';
import { formatDate, normalizeText, truncate } from './util.js';

export const DEFAULT_RATING_QUESTION = 'Como eu me saio de 0 a 100 como dev backend?';
export const RATING_VARIABLES = ['pergunta', 'data', 'objetivo', 'anterior', 'qtd_projetos', 'projetos', 'estudos'];
// Quantas avaliações o histórico guarda (as mais antigas saem).
export const MAX_RATINGS = 200;
const MAX_ATTRIBUTES = 8;
const MAX_PROJECT_SCORES = 40;
const MAX_EVALUATED = 200;
const FENCE = '```';

// O exemplo de resposta usa <…> no lugar dos valores: não é JSON válido, então nunca é lido como a nota (a mensagem
// enviada também aparece na conversa).
export const DEFAULT_RATING_TEMPLATE = `Você é um tech lead sênior que avalia o CÓDIGO de desenvolvedores com franqueza e critério.

Pergunta: {{pergunta}}

Como avaliar:
- Avalie o código dos projetos abaixo: design e arquitetura, qualidade e clareza, complexidade, tratamento de erros, dados e persistência, testes (como código) e segurança no código. README, licença, CI e outras configurações do repositório não contam.
- As medidas e os achados vêm de uma análise automática (heurística, sobre uma amostra dos arquivos): use-os como pistas e confirme ou corrija com os trechos de código. O que não der para confirmar não conta a favor; marque com "(suposição)".
- Todo repositório escolhido vale como projeto: codebase de estudo, exercício, laboratório ou prova de conceito conta tanto quanto um projeto "real" ou de produção. Avalie o código que está lá; o propósito do repositório, o tamanho, ter usuários ou estar "terminado" não tiram nem dão pontos. Não existe projeto concluído ou em andamento: vale o estado atual do código.
- O que já estudei (cursos, livros e artigos, no fim) é só contexto: a nota vem do código.
- Seja calibrado com o mercado: 40 a 54 iniciante, 55 a 64 júnior, 65 a 74 júnior forte a pleno, 75 a 84 pleno a sênior, 85 a 92 sênior, 93 ou mais referência. Não infle a nota.
- Dê de 5 a 8 dimensões escolhidas para a pergunta, cada uma com sigla de 3 letras, nome curto e nota de 0 a 100. Para dev backend, por exemplo: ARQ (arquitetura e design), COD (qualidade do código), CPX (complexidade), ERR (tratamento de erros), DAD (dados e persistência), TST (testes) e SEG (segurança no código). A nota geral ("overall") é a sua avaliação, não a média.
- Em "projetos", dê a nota de cada projeto avaliado (com o nome como está abaixo) e um comentário de 1 frase sobre o código dele.
- Em "proximos", de 3 a 5 passos concretos no código, de 1 a 4 semanas cada, que mais subiriam a nota.

{{anterior}}

Responda com UM bloco de código JSON com exatamente estas chaves (troque cada <…> pelo valor) e, depois dele, uma explicação curta em Markdown:
\`\`\`json
{"overall": <0 a 100>, "posicao": "<a função avaliada, ex.: Dev Backend>", "nivel": "<iniciante, júnior, pleno, sênior ou especialista>", "dimensoes": [{"sigla": "<3 letras>", "nome": "<nome curto>", "nota": <0 a 100>}], "projetos": [{"nome": "<nome do projeto>", "nota": <0 a 100>, "comentario": "<1 frase>"}], "resumo": "<2 ou 3 frases>", "fortes": ["<ponto forte>"], "fracos": ["<o que falta>"], "proximos": ["<próximo passo>"], "evolucao": "<o que mudou desde a avaliação anterior; vazio na primeira>"}
\`\`\`

---
Hoje: {{data}}
Objetivo principal: {{objetivo}}

Projetos avaliados ({{qtd_projetos}}):
{{projetos}}

O que já estudei:
{{estudos}}`;

// O modelo padrão anterior (com projeto concluído ou em andamento e estudos valendo menos): vira o novo.
export const PREVIOUS_RATING_TEMPLATE = `Você é um tech lead sênior que avalia o CÓDIGO de desenvolvedores com franqueza e critério.

Pergunta: {{pergunta}}

Como avaliar:
- Avalie o código dos projetos abaixo: design e arquitetura, qualidade e clareza, complexidade, tratamento de erros, dados e persistência, testes (como código) e segurança no código. README, licença, CI e outras configurações do repositório não contam.
- As medidas e os achados vêm de uma análise automática (heurística, sobre uma amostra dos arquivos): use-os como pistas e confirme ou corrija com os trechos de código. O que não der para confirmar não conta a favor; marque com "(suposição)".
- Projetos pesam mais que estudos: os estudos só mostram o que estou aprendendo.
- Seja calibrado com o mercado: 40 a 54 iniciante, 55 a 64 júnior, 65 a 74 júnior forte a pleno, 75 a 84 pleno a sênior, 85 a 92 sênior, 93 ou mais referência. Não infle a nota.
- Dê de 5 a 8 dimensões escolhidas para a pergunta, cada uma com sigla de 3 letras, nome curto e nota de 0 a 100. Para dev backend, por exemplo: ARQ (arquitetura e design), COD (qualidade do código), CPX (complexidade), ERR (tratamento de erros), DAD (dados e persistência), TST (testes) e SEG (segurança no código). A nota geral ("overall") é a sua avaliação, não a média.
- Em "projetos", dê a nota de cada projeto avaliado (com o nome como está abaixo) e um comentário de 1 frase sobre o código dele.
- Em "proximos", de 3 a 5 passos concretos no código, de 1 a 4 semanas cada, que mais subiriam a nota.

{{anterior}}

Responda com UM bloco de código JSON com exatamente estas chaves (troque cada <…> pelo valor) e, depois dele, uma explicação curta em Markdown:
\`\`\`json
{"overall": <0 a 100>, "posicao": "<a função avaliada, ex.: Dev Backend>", "nivel": "<iniciante, júnior, pleno, sênior ou especialista>", "dimensoes": [{"sigla": "<3 letras>", "nome": "<nome curto>", "nota": <0 a 100>}], "projetos": [{"nome": "<nome do projeto>", "nota": <0 a 100>, "comentario": "<1 frase>"}], "resumo": "<2 ou 3 frases>", "fortes": ["<ponto forte>"], "fracos": ["<o que falta>"], "proximos": ["<próximo passo>"], "evolucao": "<o que mudou desde a avaliação anterior; vazio na primeira>"}
\`\`\`

---
Hoje: {{data}}
Objetivo principal: {{objetivo}}

Projetos avaliados ({{qtd_projetos}}):
{{projetos}}

O que já estudei:
{{estudos}}`;

// O modelo padrão de antes (a carta do FIFA): guardado nas configurações de quem nunca o editou, ele vira o novo.
export const LEGACY_RATING_TEMPLATE = `Você é um tech lead sênior que avalia desenvolvedores com franqueza, como o olheiro que dá o overall de um jogador numa carta do FIFA (EA FC).

Pergunta: {{pergunta}}

Como avaliar:
- Use só o que os dados abaixo mostram. Projetos pesam mais que estudos: código publicado, com testes, CI, README e padrões bem aplicados vale mais que teoria estudada. O que não der para confirmar não conta a favor; marque com "(suposição)".
- Seja calibrado com o mercado: 40 a 54 iniciante, 55 a 64 júnior, 65 a 74 júnior forte a pleno, 75 a 84 pleno a sênior, 85 a 92 sênior, 93 a 99 referência. Não infle a nota.
- Dê 6 atributos, como os da carta (PAC, SHO, PAS…): sigla de 3 letras, nome curto e nota de 0 a 100, escolhidos para a pergunta. Para dev backend, por exemplo: ARQ (arquitetura e design), COD (qualidade de código), DAD (dados e SQL), TST (testes), OPS (infra, cloud e DevOps) e SEG (segurança). O overall é a sua nota geral, não a média.
- Em "proximos", de 3 a 5 passos concretos, de 1 a 4 semanas cada, que mais subiriam a nota.

{{anterior}}

Responda com UM bloco de código JSON com exatamente estas chaves (troque cada <…> pelo valor) e, depois dele, uma explicação curta em Markdown:
\`\`\`json
{"overall": <0 a 100>, "posicao": "<a função avaliada, ex.: Dev Backend>", "sigla": "<2 a 4 letras, ex.: BCK>", "nivel": "<iniciante, júnior, pleno, sênior ou especialista>", "atributos": [{"sigla": "<3 letras>", "nome": "<nome curto>", "nota": <0 a 100>}], "resumo": "<2 ou 3 frases>", "fortes": ["<ponto forte>"], "fracos": ["<o que falta>"], "proximos": ["<próximo passo>"], "evolucao": "<o que mudou desde a avaliação anterior; vazio na primeira>"}
\`\`\`

---
Hoje: {{data}}
Objetivo principal: {{objetivo}}

Meus projetos ({{qtd_projetos}}):
{{projetos}}

O que já estudei:
{{estudos}}`;

const sameText = (a, b) => String(a || '').replace(/\r\n?/g, '\n').trim() === String(b || '').replace(/\r\n?/g, '\n').trim();

/** O modelo nas configurações: um padrão antigo (ou vazio) vira o padrão de agora; um modelo editado fica como está. */
export const upgradeRatingTemplate = (template) =>
  !String(template || '').trim() || [LEGACY_RATING_TEMPLATE, PREVIOUS_RATING_TEMPLATE].some((old) => sameText(template, old)) ? DEFAULT_RATING_TEMPLATE : String(template);

// ---------- a resposta da IA ----------

const pick = (raw, ...keys) => keys.map((key) => raw?.[key]).find((value) => value != null && value !== '');
const score = (value) => {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return value != null && value !== '' && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null;
};
const text = (value, max) => truncate(String(value ?? '').replace(/\s+/g, ' ').trim(), max);
const code = (value, max = 4) =>
  normalizeText(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, max);
const list = (value, max = 5) => (Array.isArray(value) ? value : []).map((entry) => text(entry, 220)).filter(Boolean).slice(0, max);
const arrayOf = (value) => (Array.isArray(value) ? value : []);

/**
 * Os campos de uma avaliação, das chaves que o prompt pede (em português) ou das guardadas (em inglês). null sem um
 * "overall" numérico: um JSON qualquer na resposta não vira nota. As dimensões ficam em attributes (o nome de antes).
 */
export function ratingFields(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const overall = score(raw.overall);
  if (overall == null) return null;
  const attributes = arrayOf(pick(raw, 'dimensoes', 'dimensões', 'atributos', 'attributes', 'dimensions'))
    .map((a) => ({ code: code(pick(a, 'sigla', 'code')), name: text(pick(a, 'nome', 'name'), 40), score: score(pick(a, 'nota', 'score')) }))
    .filter((a) => a.code && a.score != null)
    .slice(0, MAX_ATTRIBUTES);
  // Guardada, a nota de cada projeto fica em projectScores ("projects" é quantos projetos foram avaliados).
  const projectScores = arrayOf(pick(raw, 'projectScores', 'projetos'))
    .map((p) => ({ id: text(p?.id, 60), name: text(pick(p, 'nome', 'name'), 120), score: score(pick(p, 'nota', 'score')), comment: text(pick(p, 'comentario', 'comentário', 'comment'), 300) }))
    .filter((p) => p.name && p.score != null)
    .slice(0, MAX_PROJECT_SCORES);
  return {
    overall,
    position: text(pick(raw, 'posicao', 'posição', 'position'), 40),
    code: code(pick(raw, 'sigla', 'code')),
    level: text(pick(raw, 'nivel', 'nível', 'level'), 30),
    attributes,
    projectScores,
    summary: text(pick(raw, 'resumo', 'summary'), 700),
    strengths: list(pick(raw, 'fortes', 'pontos_fortes', 'strengths')),
    gaps: list(pick(raw, 'fracos', 'pontos_fracos', 'gaps')),
    next: list(pick(raw, 'proximos', 'próximos', 'proximos_passos', 'next')),
    evolution: text(pick(raw, 'evolucao', 'evolução', 'evolution'), 600),
  };
}

/** A nota dentro da resposta (o bloco JSON, com ou sem cercas de código), ou null. Vale o último JSON de nota. */
export function parseRatingAnswer(answer) {
  const objects = jsonObjects(String(answer || ''));
  for (let index = objects.length - 1; index >= 0; index--) {
    const fields = ratingFields(objects[index]);
    if (fields) return fields;
  }
  return null;
}

/**
 * A nota na leitura da página da IA (readAiAnswer), como texto estável para a espera do ai-browser.js: só da última
 * resposta; os blocos da página inteira, só sem ela marcada (o site mudou). '' = ainda não há nota.
 */
export function pickRatingAnswer({ wrapped = '', markdown = '', answerBlocks = [], answer = '', blocks = [] } = {}) {
  const own = [wrapped, markdown, ...answerBlocks, answer].filter(Boolean).join('\n');
  const fields = parseRatingAnswer(own || blocks.join('\n'));
  return fields ? JSON.stringify(fields) : '';
}

const nameKey = (value) =>
  normalizeText(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Liga a nota de cada projeto da resposta (a IA o chama pelo nome) ao projeto avaliado ({ id, name }): o mesmo nome,
 * sem diferença de acentos e pontuação, ou um nome dentro do outro ("dono/repo" e "repo").
 */
export function matchProjectScores(scores = [], evaluated = []) {
  const used = new Set();
  return scores.map((s) => {
    const key = nameKey(s.name);
    const found =
      evaluated.find((p) => !used.has(p.id) && nameKey(p.name) === key) ||
      evaluated.find((p) => !used.has(p.id) && key && nameKey(p.name) && (key.includes(nameKey(p.name)) || nameKey(p.name).includes(key)));
    if (found) used.add(found.id);
    return { ...s, id: found?.id || '', name: found?.name || s.name };
  });
}

// ---------- o histórico ----------

/**
 * Uma avaliação do histórico: os campos da nota, com id, data, pergunta, IA, quantos projetos foram avaliados e quais
 * (evaluated: [{ id, name, code: a nota da análise automática do código na hora }]; vazio nas avaliações antigas).
 */
export function normalizeRating(raw) {
  const fields = ratingFields(raw);
  if (!fields || !raw.id) return null;
  const evaluated = arrayOf(raw.evaluated)
    .map((p) => ({ id: text(p?.id, 60), name: text(p?.name, 120), code: score(p?.code) }))
    .filter((p) => p.id && p.name)
    .slice(0, MAX_EVALUATED);
  return {
    id: String(raw.id),
    at: Number(raw.at) || Date.now(),
    question: text(raw.question, 300),
    provider: text(raw.provider, 20),
    projects: Math.max(0, Math.round(Number(raw.projects) || 0)),
    evaluated,
    ...fields,
  };
}

/** Junta dois históricos (o daqui vale no mesmo id), sem os excluídos, do mais antigo ao mais recente. */
export function mergeRatings(local = [], incoming = [], deleted = []) {
  const gone = new Set(deleted);
  const byId = new Map();
  for (const rating of [...incoming, ...local]) if (rating?.id && !gone.has(rating.id)) byId.set(rating.id, rating);
  return [...byId.values()].sort((a, b) => a.at - b.at).slice(-MAX_RATINGS);
}

/** A mesma pergunta, sem diferença de acentos, maiúsculas e pontuação ("backend dev??" = "Backend dev"). */
export const ratingTrack = (question) =>
  normalizeText(question)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** As avaliações da mesma pergunta, da mais antiga para a mais recente. */
export function sameQuestion(ratings, question) {
  const track = ratingTrack(question);
  return ratings.filter((rating) => ratingTrack(rating.question) === track).sort((a, b) => a.at - b.at);
}

/** A avaliação mais recente da pergunta, ou null. */
export const latestRating = (ratings, question) => sameQuestion(ratings, question).at(-1) || null;

/** A avaliação da mesma pergunta logo antes desta, ou null. */
export const previousRating = (ratings, rating) => sameQuestion(ratings, rating.question).filter((other) => other.at < rating.at).at(-1) || null;

/** Quanto cada dimensão mudou desde a anterior: sigla → diferença (só as siglas que as duas têm). */
export function attributeDeltas(rating, previous) {
  const before = new Map((previous?.attributes || []).map((a) => [a.code, a.score]));
  return new Map(rating.attributes.filter((a) => before.has(a.code)).map((a) => [a.code, a.score - before.get(a.code)]));
}

// ---------- o pedido ----------

const SEVERITY = { alta: 'alta', media: 'média', baixa: 'baixa' };
const baseName = (path) => String(path || '').split('/').pop();
const hasCode = (p) => p.repo?.analysis?.version === ANALYSIS_VERSION;

/** Mais evidência primeiro: a análise do código, a revisão da IA e um repositório. Projeto de estudo vale como os outros. */
const evidence = (p) => (hasCode(p) ? 4 : p.repo?.analysis ? 1 : 0) + (p.repo?.ai?.text ? 2 : 0) + (p.repo?.fullName || p.repoUrl ? 1 : 0);

/** A revisão da IA guardada no projeto: o resumo do JSON ou, nas antigas, o texto sem o bloco JSON. */
const reviewText = (ai) => ai.summary || stripJsonBlocks(ai.text, (json) => !!parseReviewAnswer(json));

/** Um achado numa linha: [gravidade] o problema (arquivo:linha). */
function findingText(f) {
  const where = f.file && !f.text.includes(baseName(f.file)) ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : '';
  return `[${SEVERITY[f.severity] || f.severity}] ${oneLine(f.text, 140)}${where}`;
}

/** A análise automática do código no pedido: a nota, o tamanho, as dimensões e os achados, conforme o nível. */
function codeLines(a, level) {
  const m = a.metrics || {};
  const langs = a.languages
    .slice(0, 3)
    .map((l) => `${l.name} ${l.pct}%`)
    .join(', ');
  const size = `${m.sampledFiles ?? 0} de ${m.sourceFiles ?? 0} arquivo(s) lidos, ~${Number(m.estimatedLines || 0).toLocaleString('pt-BR')} linhas${a.lowConfidence ? ', pouco código: confiança baixa' : ''}`;
  const lines = [`   Código (análise automática${a.score != null ? `: ${a.score}/100` : ''}; ${size})${langs ? `: ${langs}` : ''}${level >= 2 && a.stack.length ? `; stack: ${a.stack.slice(0, 8).join(', ')}` : ''}`];
  const dims = a.dimensions.filter((d) => d.score != null);
  if (level >= 3) lines.push(...dims.map((d) => `   - ${d.label} ${d.score}: ${oneLine(d.detail, 170)}`));
  else if (dims.length) lines.push(`   Dimensões: ${dims.map((d) => `${d.label} ${d.score}`).join(', ')}`);
  const findings = level >= 2 ? a.findings.slice(0, level >= 3 ? 5 : 3) : [];
  if (findings.length) lines.push(`   Achados: ${findings.map(findingText).join('; ')}`);
  return lines;
}

/**
 * Um projeto no pedido, em três níveis de detalhe: 1, a nota e as dimensões em poucas linhas; 2, com a descrição, a
 * stack, os achados principais, a revisão da IA e os estudos ligados; 3, com o detalhe de cada dimensão, mais
 * achados e os trechos de código (excerpts: [{ file, name, why, code }]).
 */
function projectBlock(p, number, itemsById, level, excerpts = []) {
  const repo = p.repo?.fullName || '';
  const where = repo ? ` · github.com/${repo}${p.repo.private ? ' (privado)' : ''}` : p.repoUrl ? ` · ${p.repoUrl}` : '';
  // Sem "concluído" ou "em andamento": a avaliação é do código como está (projeto de estudo vale como os outros).
  const lines = [`${number}. ${oneLine(p.name, 120)}${where}`];
  if (level >= 2 && p.description.trim()) lines.push(`   Descrição: ${oneLine(p.description, 300)}`);
  if (level >= 2 && p.goal.trim()) lines.push(`   Objetivo: ${oneLine(p.goal, 200)}`);
  const a = p.repo?.analysis;
  if (hasCode(p)) lines.push(...codeLines(a, level));
  else if (repo) lines.push(`   Código: ainda sem a análise do código${a?.languages?.length ? ` (linguagens: ${a.languages.slice(0, 3).map((l) => l.name).join(', ')})` : ''}.`);
  else lines.push('   Código: sem repositório no GitHub; só a descrição.');
  const ai = p.repo?.ai;
  if (ai?.text?.trim()) {
    const by = AI_PROVIDERS[ai.provider]?.name || ai.provider || 'IA';
    const head = `   Revisão da IA do código (${by}, ${formatDate(ai.at)})${ai.score != null ? `: ${ai.score}/100` : ''}`;
    lines.push(level >= 2 ? `${head}. ${oneLine(reviewText(ai), level >= 3 ? 600 : 260)}` : head);
  }
  if (level >= 2) {
    const studies = p.itemIds.map((id) => itemsById.get(id)).filter(Boolean);
    if (studies.length) lines.push(`   Estudos ligados: ${studies.slice(0, 5).map((it) => oneLine(it.title, 70)).join('; ')}${studies.length > 5 ? ` (e mais ${studies.length - 5})` : ''}`);
  }
  if (level >= 3) {
    for (const e of excerpts) lines.push(`   Trecho de ${e.file} (${[e.name, e.why].filter(Boolean).join(', ')}):\n${FENCE}${fenceOf(e.file)}\n${e.code}\n${FENCE}`);
  }
  return lines.join('\n');
}

/**
 * Os projetos que cabem em budget caracteres: todos no nível 1; depois, na ordem de evidência, os que couberem sobem
 * para o 2 e, por fim, para o 3 (com os trechos de código). Se nem o nível 1 couber, os de menos evidência ficam só
 * com o nome.
 */
function projectsText(projects, itemsById, budget, excerpts = new Map()) {
  if (!projects.length) return '(nenhum projeto escolhido)';
  const sorted = [...projects].sort((a, b) => evidence(b) - evidence(a) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const block = (p, index, level) => projectBlock(p, index + 1, itemsById, level, excerpts.get(p.id));
  const blocks = sorted.map((p, index) => block(p, index, 1));
  let used = blocks.reduce((n, b) => n + b.length + 2, 0);
  if (used <= budget) {
    for (const level of [2, 3]) {
      sorted.forEach((p, index) => {
        const next = block(p, index, level);
        if (used - blocks[index].length + next.length > budget) return;
        used += next.length - blocks[index].length;
        blocks[index] = next;
      });
    }
    return blocks.join('\n\n');
  }
  const kept = [];
  used = 0;
  for (const b of blocks) {
    if (kept.length && used + b.length + 2 > budget * 0.85) break;
    kept.push(b);
    used += b.length + 2;
  }
  const rest = sorted.slice(kept.length);
  if (rest.length) kept.push(truncate(`(e mais ${rest.length} projeto(s), com menos dados: ${rest.map((p) => oneLine(p.name, 60)).join(', ')})`, Math.max(80, budget - used)));
  return kept.join('\n\n');
}

/** Os estudos em poucas linhas: quantos, por área, os em andamento e os títulos concluídos mais recentes que couberem. */
function studiesText(items, categoryName, focusSeconds, budget) {
  const studiedAt = (it) => it.studiedAt || it.updatedAt || 0;
  const done = items.filter((it) => it.status === 'done').sort((a, b) => studiedAt(b) - studiedAt(a));
  const doing = items.filter((it) => it.status === 'doing');
  if (!done.length && !doing.length) return '(nenhum estudo concluído ou em andamento)';
  const areas = new Map();
  for (const it of done) areas.set(categoryName(it.category), (areas.get(categoryName(it.category)) || 0) + 1);
  const hours = Math.round(focusSeconds / 3600);
  const lines = [`${done.length} concluído(s) e ${doing.length} em andamento${hours ? `; ${hours} h de foco registradas` : ''}.`];
  if (areas.size) lines.push(`Concluídos por área: ${[...areas].sort((a, b) => b[1] - a[1]).map(([area, count]) => `${area} (${count})`).join(', ')}.`);
  if (doing.length) lines.push(`Em andamento: ${doing.slice(0, 10).map((it) => oneLine(it.title, 70)).join('; ')}${doing.length > 10 ? ` (e mais ${doing.length - 10})` : ''}.`);
  let used = lines.join('\n').length + 40;
  const titles = [];
  for (const it of done) {
    const line = `- ${oneLine(it.title, 90)} (${categoryName(it.category)})`;
    if (used + line.length + 1 > budget) break;
    titles.push(line);
    used += line.length + 1;
  }
  if (titles.length) lines.push(`Concluídos mais recentes:\n${titles.join('\n')}${titles.length < done.length ? `\n(e mais ${done.length - titles.length})` : ''}`);
  return lines.join('\n');
}

const names = (values, max = 8) => `${values.slice(0, max).join(', ')}${values.length > max ? ` e mais ${values.length - max}` : ''}`;

/** Os projetos que entraram e saíram desde a avaliação anterior (pelo id), ou null se ela não guardou quais eram. */
export function projectSetChange(previous, projects) {
  if (!previous?.evaluated?.length) return null;
  const was = new Set(previous.evaluated.map((p) => p.id));
  const now = new Set(projects.map((p) => p.id));
  return { entered: projects.filter((p) => !was.has(p.id)), left: previous.evaluated.filter((p) => !now.has(p.id)) };
}

/** A avaliação anterior da mesma pergunta, para a IA manter as dimensões, comparar e saber se os projetos mudaram. */
function previousText(previous, projects) {
  if (!previous) return 'Esta é a minha primeira avaliação.';
  const by = AI_PROVIDERS[previous.provider] ? ` (pelo ${AI_PROVIDERS[previous.provider].name})` : '';
  const role = [previous.position, previous.level ? `(${previous.level})` : ''].filter(Boolean).join(' ');
  const dims = previous.attributes.map((a) => `${a.code} ${a.score}${a.name ? ` (${a.name})` : ''}`).join(', ');
  const change = projectSetChange(previous, projects);
  const moved = change && (change.entered.length || change.left.length);
  const set = !change
    ? ''
    : moved
      ? `Os projetos avaliados mudaram desde ela: ${[change.entered.length ? `entraram ${names(change.entered.map((p) => p.name))}` : '', change.left.length ? `saíram ${names(change.left.map((p) => p.name))}` : ''].filter(Boolean).join('; ')}. Leve isso em conta ao comparar.`
      : 'Os projetos avaliados são os mesmos da anterior.';
  const scores = previous.projectScores?.length ? `Notas por projeto: ${previous.projectScores.slice(0, 15).map((p) => `${p.name} ${p.score}`).join(', ')}.` : '';
  const same = previous.attributes.length ? `Use as mesmas ${previous.attributes.length} dimensões (as mesmas siglas, na mesma ordem) e, em "evolucao", compare` : 'Em "evolucao", compare';
  return [
    `Minha avaliação anterior, de ${formatDate(previous.at)}${by}: nota geral ${previous.overall}${role ? `, ${role}` : ''}.`,
    dims ? `Dimensões: ${dims}.` : '',
    set,
    scores,
    previous.gaps.length ? `O que faltava: ${previous.gaps.join('; ')}.` : '',
    previous.next.length ? `Próximos passos sugeridos: ${previous.next.join('; ')}.` : '',
    `${same} com ela: o que melhorou, o que piorou e por quê. Sem evidência nova no código, não suba a nota.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * O pedido da nota. template: o modelo (com as variáveis de RATING_VARIABLES); projects: só os escolhidos para a
 * avaliação; excerpts: projectId → trechos de código ([{ file, name, why, code }]); previous: a avaliação anterior da
 * mesma pergunta; categoryName(id) → nome da área; focusSeconds: o tempo de foco registrado. Os projetos e os estudos
 * entram no que sobra de maxChars depois do modelo: os de mais evidência com mais detalhe.
 */
export function buildRatingPrompt({ template = DEFAULT_RATING_TEMPLATE, question = '', projects = [], excerpts = new Map(), items = [], categoryName = (id) => id, previous = null, goal = '', focusSeconds = 0, maxChars = 30000, now = Date.now() } = {}) {
  const base = String(template || '').trim() ? String(template) : DEFAULT_RATING_TEMPLATE;
  const vars = {
    pergunta: String(question || '').trim() || DEFAULT_RATING_QUESTION,
    data: formatDate(now),
    objetivo: String(goal || '').trim() || '(não definido)',
    anterior: previousText(previous, projects),
    qtd_projetos: String(projects.length),
  };
  const room = Math.max(2000, maxChars - fillTemplate(base, { ...vars, projetos: '', estudos: '' }).length);
  const estudos = studiesText(items, categoryName, focusSeconds, Math.min(4000, Math.floor(room * 0.15)));
  const projetos = projectsText(projects, new Map(items.map((it) => [it.id, it])), room - estudos.length, excerpts);
  return fillTemplate(base, { ...vars, projetos, estudos });
}
