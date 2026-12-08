// 🧪 Revisão do código com IA, por projeto: o pedido (as medidas e os achados da análise automática, a estrutura e os
// trechos de código que mais importam) e a leitura da resposta (o bloco JSON com a nota, as dimensões e os achados, e a
// revisão em Markdown). A IA avalia o código em si, não a vitrine do repositório. Funções puras.
import { CODE_DIMENSIONS, codeExcerpt, fenceOf, isTestPath, languageOf } from './code-analysis.js';
import { treeOutline } from './repo-analysis.js';
import { DIRECT_ANSWER, jsonObjects, oneLine, pickNoteReply, stripJsonBlocks } from './prompt.js';
import { clamp } from './util.js';

// As dimensões no JSON da resposta (em português, sem acento) → as da análise automática.
const REVIEW_IDS = { organizacao: 'design', arquitetura: 'design', funcoes: 'functions', complexidade: 'complexity', duplicacao: 'duplication', erros: 'errors', seguranca: 'security', legibilidade: 'readability', testes: 'tests' };
const ID_TO_REVIEW = { design: 'organizacao', functions: 'funcoes', complexity: 'complexidade', duplication: 'duplicacao', errors: 'erros', security: 'seguranca', readability: 'legibilidade', tests: 'testes' };
const OUTLINE_FILES = 120;
const HOTSPOT_CHARS = 2600;
const FILE_CHARS = 3600;

const plain = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const toScore = (value) => {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return value != null && value !== '' && Number.isFinite(n) ? clamp(Math.round(n), 0, 100) : null;
};
const severity = (value) => (['alta', 'media', 'baixa'].includes(plain(value)) ? plain(value) : 'media');
const dimensionId = (value) => {
  const id = plain(value).replace(/[^a-z]/g, '');
  return REVIEW_IDS[id] || (CODE_DIMENSIONS.some((d) => d.id === id) ? id : '');
};

/** Os trechos do código para a IA: os que a análise apontou e o começo dos maiores arquivos, até budget caracteres. */
function codeSection(data, analysis, budget) {
  const byPath = new Map((data.sources || []).map((s) => [s.path, s.text]));
  const blocks = [];
  let used = 0;
  const add = (path, from, to, title, max) => {
    const text = byPath.get(path);
    if (text == null || used >= budget) return;
    const body = codeExcerpt(text, from, to, { maxChars: Math.min(max, budget - used) });
    if (!body.trim()) return;
    const block = `### ${path} (${title})\n\`\`\`${fenceOf(path)}\n${body}\n\`\`\``;
    blocks.push(block);
    used += block.length + 2;
  };
  for (const spot of analysis.hotspots || []) add(spot.file, spot.line, spot.end, `linhas ${spot.line} a ${spot.end}${spot.name ? `: ${spot.name}, ${spot.why}` : `, ${spot.why}`}`, HOTSPOT_CHARS);
  const shown = new Set((analysis.hotspots || []).map((s) => s.file));
  const files = [...byPath.keys()].filter((p) => languageOf(p) && !isTestPath(p) && !shown.has(p)).sort((a, b) => byPath.get(b).length - byPath.get(a).length);
  for (const path of files) add(path, 1, 140, 'início do arquivo', FILE_CHARS);
  const test = [...byPath.keys()].find((p) => languageOf(p) && isTestPath(p));
  if (test) add(test, 1, 70, 'um dos testes', 2000);
  return blocks.join('\n\n') || '(não deu para ler o código)';
}

/**
 * O pedido da revisão do código. data: github.collectRepo (com sources); analysis: repo-analysis.analyzeRepo. Os
 * trechos de código ocupam o que sobra de maxChars depois das medidas e da estrutura.
 */
export function buildCodeReviewPrompt({ data, analysis, maxChars = 30000 }) {
  const { repo } = data;
  const m = analysis.metrics || {};
  const dims = (analysis.dimensions || []).map((d) => `- ${d.label}: ${d.score ?? '—'} (${d.detail})`).join('\n');
  const findings = (analysis.findings || []).map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''}: ${f.text}`).join('\n') || '- (nenhum)';
  const outline = treeOutline(data.files.filter((f) => languageOf(f.path) || isTestPath(f.path)), OUTLINE_FILES).join('\n');
  const head = `Revise o CÓDIGO do meu repositório como um revisor técnico sênior, em português do Brasil. Avalie o código em si: design e arquitetura, clareza e tamanho das funções, complexidade, duplicação, tratamento de erros, segurança no código e os testes como código. Não comente README, licença, descrição, tópicos, CI nem outras configurações do repositório: elas não medem o código.

Use as medidas e os achados da análise automática como pistas, não como verdade: confirme ou corrija com os trechos de código. O que não der para ver nos trechos, marque com "(suposição)". Calibre a nota com o mercado: 40 a 54 iniciante, 55 a 64 júnior, 65 a 74 júnior forte a pleno, 75 a 84 pleno a sênior, 85 ou mais sênior.

Responda com UM bloco de código JSON com exatamente estas chaves (troque cada <…> pelo valor) e, depois dele, a revisão em Markdown:
\`\`\`json
{"nota": <0 a 100>, "resumo": "<2 ou 3 frases sobre o código>", "dimensoes": [{"id": "<${Object.values(ID_TO_REVIEW).join(', ')}>", "nota": <0 a 100>, "comentario": "<1 frase>"}], "achados": [{"arquivo": "<caminho>", "linha": <número, ou 0>, "gravidade": "<alta, media ou baixa>", "problema": "<o que está errado>", "sugestao": "<como melhorar>"}]}
\`\`\`
Na revisão em Markdown: ## Visão geral do código, ## Pontos fortes, ## Problemas (do mais grave ao menos grave, com arquivo e linha), ## Refatorações sugeridas (com um antes e depois curto quando ajudar) e ## Próximos passos (lista "- [ ] passo", cada um para uma sessão de trabalho).
${DIRECT_ANSWER}

---
Repositório: ${repo.fullName} (${repo.private ? 'privado' : 'público'}${repo.archived ? ', arquivado' : ''}${repo.fork ? ', fork' : ''}), branch ${analysis.ref || repo.defaultBranch || 'padrão'}
Descrição: ${oneLine(repo.description, 300) || '(sem descrição)'}
Linguagens: ${(analysis.languages || []).map((l) => `${l.name} ${l.pct}%`).join(', ') || '(não detectadas)'}
Stack: ${(analysis.stack || []).join(', ') || '(não detectada)'}
Tamanho: ${m.sourceFiles ?? '?'} arquivo(s) de código (~${(m.estimatedLines || 0).toLocaleString('pt-BR')} linhas), ${m.testFiles ?? 0} de teste; ${m.sampledFiles ?? 0} lidos para a análise.

Análise automática do código (${analysis.score ?? '—'}/100):
${dims}

Achados automáticos:
${findings}

Estrutura (arquivos de código):
${outline || '(nenhum)'}

Código:
`;
  return `${head}${codeSection(data, analysis, Math.max(2000, maxChars - head.length))}`;
}

/** A revisão dentro do texto da resposta: o último JSON com "nota" ou "dimensoes", ou null. */
export function parseReviewAnswer(text) {
  const objects = jsonObjects(String(text || ''));
  for (let index = objects.length - 1; index >= 0; index--) {
    const o = objects[index];
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const score = toScore(o.nota ?? o.score);
    const given = Array.isArray(o.dimensoes) ? o.dimensoes : Array.isArray(o.dimensions) ? o.dimensions : [];
    const dimensions = given
      .map((d) => ({ id: dimensionId(d?.id ?? d?.nome), score: toScore(d?.nota ?? d?.score), comment: oneLine(d?.comentario ?? d?.comment, 300) }))
      .filter((d) => d.id && d.score != null)
      .map((d) => ({ ...d, label: CODE_DIMENSIONS.find((x) => x.id === d.id).label }));
    if (score == null && !dimensions.length) continue;
    const findings = (Array.isArray(o.achados) ? o.achados : Array.isArray(o.findings) ? o.findings : [])
      .map((f) => ({ file: oneLine(f?.arquivo ?? f?.file, 300), line: Math.max(0, Math.round(Number(f?.linha ?? f?.line) || 0)), severity: severity(f?.gravidade ?? f?.severity), text: oneLine(f?.problema ?? f?.text, 300), fix: oneLine(f?.sugestao ?? f?.fix, 300) }))
      .filter((f) => f.text)
      .slice(0, 12);
    return { score, summary: oneLine(o.resumo ?? o.summary, 600), dimensions, findings };
  }
  return null;
}

/** A resposta na leitura da página da IA, em Markdown, só depois que o bloco JSON da revisão chegou ('' antes). */
export function pickReviewAnswer(read = {}) {
  const reply = pickNoteReply(read);
  return parseReviewAnswer(reply) ? reply : '';
}

/**
 * A revisão para mostrar: a resposta sem o bloco JSON (que vira a nota, as dimensões e os achados), com ou sem as
 * cercas ```json (a leitura da página da IA pode trazer o bloco sem elas, só com o rótulo "json").
 */
export const reviewMarkdown = (text) => stripJsonBlocks(text, (json) => !!parseReviewAnswer(json));

/**
 * O pedido da análise pelo Claude Code, que roda DENTRO do clone do repositório (lê os arquivos que quiser) e
 * responde no mesmo formato da revisão do navegador: o bloco JSON da nota e a revisão em Markdown. project: o projeto
 * da Sinapse (nome, objetivo, descrição, notas); analysis: a análise automática atual, quando há (pistas).
 */
export function buildClaudeCodePrompt({ project, analysis = null, fullName = '' }) {
  const dims = (analysis?.dimensions || []).map((d) => `- ${d.label}: ${d.score ?? '—'} (${d.detail})`).join('\n');
  const findings = (analysis?.findings || []).map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''}: ${f.text}`).join('\n');
  const tasks = (project.tasks || []).filter((t) => !t.done).slice(0, 15).map((t) => `- ${t.text}`).join('\n');
  return `Você está na pasta do repositório ${fullName || 'do projeto'}. Analise o CÓDIGO como um revisor técnico sênior, em português do Brasil, lendo os arquivos de verdade (use Glob, Grep e Read; git log ajuda a ver a evolução). Não altere nada: esta é uma análise só de leitura.

Avalie: design e arquitetura, clareza e tamanho das funções, complexidade, duplicação, tratamento de erros, segurança no código e os testes como código. Diga também se a implementação atende ao objetivo do projeto. Use a análise automática abaixo como pistas, não como verdade: confirme ou corrija lendo o código. Calibre a nota com o mercado: 40 a 54 iniciante, 55 a 64 júnior, 65 a 74 júnior forte a pleno, 75 a 84 pleno a sênior, 85 ou mais sênior.

Sua resposta final (e só ela) deve ser: UM bloco de código JSON com exatamente estas chaves e, depois dele, a análise em Markdown.
\`\`\`json
{"nota": <0 a 100>, "resumo": "<2 ou 3 frases sobre o código e a implementação>", "dimensoes": [{"id": "<${Object.values(ID_TO_REVIEW).join(', ')}>", "nota": <0 a 100>, "comentario": "<1 frase>"}], "achados": [{"arquivo": "<caminho>", "linha": <número, ou 0>, "gravidade": "<alta, media ou baixa>", "problema": "<o que está errado>", "sugestao": "<como melhorar>"}]}
\`\`\`
Na análise em Markdown: ## Visão geral, ## A implementação diante do objetivo, ## Pontos fortes, ## Problemas (do mais grave ao menos grave, com arquivo e linha), ## Refatorações sugeridas (com um antes e depois curto quando ajudar) e ## Próximos passos (lista "- [ ] passo", cada um para uma sessão de trabalho).

---
Projeto na Sinapse: ${project.name}
Objetivo: ${oneLine(project.goal, 400) || '(não definido)'}
Descrição: ${oneLine(project.description, 400) || '(sem descrição)'}
${project.notes ? `Notas do projeto:\n${String(project.notes).slice(0, 2500)}\n` : ''}${tasks ? `Tarefas em aberto:\n${tasks}\n` : ''}
Análise automática (${analysis?.score ?? '—'}/100):
${dims || '(sem análise automática)'}

Achados automáticos:
${findings || '- (nenhum)'}
`;
}
