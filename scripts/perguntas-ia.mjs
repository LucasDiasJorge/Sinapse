// Cria perguntas novas com o Claude Code, parecidas com as que receberam nota 3 no celular (plano/respostas/*.json,
// "ratings"). Quem chama é o plano do dia (plano-diario.mjs); as novas entram em plano/perguntas.json.
// O Claude Code roda sem ferramentas (--tools ""): só devolve o JSON, que é conferido aqui antes de ser gravado.
import { spawn } from 'node:child_process';
import os from 'node:os';
import { findClaude } from '../host/lessons.js';
import { textSimilarity } from '../extension/lib/daily.js';

/** Perguntas criadas por dia; com FRESH_LIMIT criadas e ainda não perguntadas, não cria mais. */
export const NEW_PER_DAY = 6;
const FRESH_LIMIT = 6;
const TIMEOUT_MS = 5 * 60 * 1000;

const SCHEMA = {
  type: 'object',
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['topic', 'lessonId', 'context', 'q', 'code', 'options', 'answer', 'why', 'keep', 'fix', 'difficulty'],
        properties: {
          topic: { type: 'string' },
          lessonId: { type: 'string' },
          context: { type: 'string' },
          q: { type: 'string' },
          options: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 },
          answer: { type: 'integer', minimum: 0, maximum: 2 },
          why: { type: 'string' },
          keep: { type: 'string' },
          code: { type: 'string' },
          fix: { type: 'string' },
          difficulty: { type: 'integer', minimum: 1, maximum: 5 },
        },
      },
    },
  },
};

/** As perguntas com uma nota, da nota mais recente para a mais antiga. */
export const ratedWith = (value, ratings, questions) =>
  questions.filter((q) => ratings[q.key]?.value === value).sort((a, b) => ratings[b.key].at - ratings[a.key].at);

/** Quantas criar agora: 0 sem nenhuma nota 3, se já criou hoje ou se ainda há bastante pergunta nova por sair. */
export function howMany({ bank, ratings, questions, answers = {}, asked = {}, date }) {
  if (!ratedWith(3, ratings, questions).length) return 0;
  const made = (bank?.questions || []).filter((q) => q.source === 'ia');
  if (made.some((q) => q.createdAt === date)) return 0;
  const fresh = made.filter((q) => !answers[`cenario:${q.id}`] && !asked[`cenario:${q.id}`]);
  return fresh.length >= FRESH_LIMIT ? 0 : NEW_PER_DAY;
}

const sample = (q) => ({ topic: q.topic || undefined, lessonId: q.lessonId, q: q.q, options: q.options, answer: q.answer, why: q.why });

export function buildPrompt({ count, ratings, questions, lessons }) {
  const liked = ratedWith(3, ratings, questions).slice(0, 5);
  const disliked = ratedWith(1, ratings, questions).slice(0, 5);
  return `Crie ${count} perguntas de múltipla escolha, em português do Brasil, para quem estuda para ser dev backend sênior.

Esta pessoa deu nota 3 (a máxima) às perguntas abaixo. Crie perguntas novas do mesmo estilo: o mesmo tipo de raciocínio, formato de enunciado e dificuldade, em situações diferentes. Não reescreva as mesmas.
${JSON.stringify(liked.map(sample), null, 1)}
${disliked.length ? `\nEstas receberam nota 1. Evite o estilo e o assunto delas:\n${JSON.stringify(disliked.map((q) => q.q), null, 1)}\n` : ''}
Cada pergunta é uma miniaula: quem nunca viu o assunto tem de conseguir entender, raciocinar e aprender só com ela, sem abrir aula nenhuma.

Regras:
- "context": de 200 a 400 caracteres, lidos antes da pergunta. Explique o conceito de que ela precisa: o que é, como funciona e o que quer dizer cada termo ou sigla, com um exemplo ou uma comparação do dia a dia. Não pode entregar qual é a certa.
- Enunciado de até 260 caracteres, com uma situação concreta (quem, o quê, quantos) e, se couber, números. Nada vago, nem "segundo o livro" ou "como na aula": tudo o que ele cita tem de estar explicado nele ou em "context".
- "keep": a regra para guardar, numa frase de até 140 caracteres que sirva para outros casos.
- Exatamente 3 opções de tamanho parecido, cada uma com até 90 caracteres; só uma certa, e as erradas plausíveis. "answer" é o índice da certa (0 a 2).
- "why" de até 350 caracteres: por que a certa é certa e por que as outras não servem. Não cite as opções por letra nem por posição: elas são embaralhadas depois.
- "code": a situação em código, SQL, log ou um esquema em texto, com 3 a 8 linhas de até 44 caracteres (é lida no celular). Aparece antes da resposta: não pode entregar qual é a certa.
- "fix": como fica com a resposta certa, no mesmo formato; em pergunta de conta, a conta feita.
- Um caminho entre peças vira desenho no celular se ficar num trecho só dele (linha em branco antes e depois), uma linha por caminho: "celular ──2 GB──► API ──► banco". Um que se divide: "pedido ─┬─► estoque" e, na linha de baixo, "       └─► cartão".
- No enunciado, nas opções, em "context" e em "why", os nomes de código vão entre crases, como \`yield\` e \`Count()\`. Código com mais de uma instrução vai em "code", nunca no enunciado. Em "context", **negrito** no termo que está sendo explicado; itálico, nunca.
- "code" e "fix" sem Markdown e sem cercas de código, com os comentários em português.
- "difficulty": de 1 (um conceito básico resolve) a 5 (exige juntar vários conceitos ou uma armadilha que pega gente experiente); 3 é o que um dev pleno costuma acertar. Dê a nota com rigor.
- "topic": o assunto em 1 a 3 palavras.
- "lessonId": o id da aula que melhor explica a resposta, desta lista:
${lessons.map((l) => `${l.id}: ${l.title}`).join('\n')}

Perguntas que já existem, para não repetir:
${questions.map((q) => `- ${q.q.slice(0, 140)}`).join('\n')}`;
}

/** Um exemplo de código que cabe na tela do celular, ou '' (a pergunta vale sem ele). */
function snippet(raw) {
  const text = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/^```.*$/gm, '')
    .replace(/^\n+|\s+$/g, '');
  return text.length <= 600 && text.split('\n').length <= 12 ? text : '';
}

/** A situação: a explicação e o exemplo, em Markdown (a cerca vazia avisa o celular de que há texto). */
function situation(context, code) {
  if (!context) return code;
  const parts = [];
  for (const text of code.split(/\n(?:[ \t]*\n)+/).filter((part) => part.trim())) {
    const flow = /[►◄]/.test(text);
    if (!flow && parts.length && !parts.at(-1).flow) parts.at(-1).text += `\n\n${text}`;
    else parts.push({ flow, text });
  }
  const fences = parts.map(({ flow, text }) => `\`\`\`${flow ? 'fluxo' : ''}\n${text}\n\`\`\``);
  return [context, ...(fences.length ? fences : ['```\n\n```'])].join('\n\n');
}

/** Confere o que voltou e devolve só as boas, com id, data e as opções embaralhadas (random: 0 a 1). */
export function acceptQuestions(list, { lessons, existing, date, count, random = Math.random }) {
  const ids = new Set(lessons.map((l) => l.id));
  const texts = existing.map((q) => q.q);
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= count) break;
    const q = String(raw?.q || '').trim();
    const why = String(raw?.why || '').trim();
    const context = String(raw?.context || '').replaceAll('```', '').trim();
    const keep = String(raw?.keep || '').replaceAll('**', '').trim();
    const options = Array.isArray(raw?.options) ? raw.options.map((o) => String(o).trim()) : [];
    const right = options[raw?.answer];
    if (!q || q.length > 400 || !why || why.length > 600 || context.length > 800 || keep.length > 300 || !ids.has(raw.lessonId)) continue;
    if (options.length !== 3 || new Set(options).size !== 3 || !right || options.some((o) => !o || o.length > 140)) continue;
    if (texts.some((text) => textSimilarity(text, q) > 0.6)) continue;
    const mixed = [...options];
    for (let i = mixed.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
    texts.push(q);
    const [code, fix] = [situation(context, snippet(raw.code)), snippet(raw.fix)];
    const difficulty = Number.isInteger(raw.difficulty) && raw.difficulty >= 1 && raw.difficulty <= 5 ? { difficulty: raw.difficulty } : {};
    out.push({ id: `ia-${date}-${out.length + 1}`, source: 'ia', createdAt: date, topic: String(raw.topic || 'Arquitetura').trim().slice(0, 40), lessonId: raw.lessonId, ...difficulty, q, options: mixed, answer: mixed.indexOf(right), why: keep ? `${why}\n\n**Para guardar:** ${keep}` : why, ...(code ? { code } : {}), ...(fix ? { fix } : {}) });
  }
  return out;
}

/** Pede ao Claude Code. Devolve a lista crua; lança um erro com o motivo se não deu. */
export function askClaude(prompt, { config = {}, run = spawn, exe = findClaude(config) } = {}) {
  if (!exe) return Promise.reject(new Error('não achei o Claude Code neste PC'));
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--model', 'sonnet'];
  return new Promise((resolve, reject) => {
    // Numa pasta neutra, para não carregar as instruções de um projeto.
    const child = run(exe, args, { cwd: os.tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'sinapse' } });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt, 'utf8');
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('o Claude Code passou de 5 minutos e foi interrompido'));
    }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr = (stderr + chunk).slice(-2000)));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const result = JSON.parse(stdout);
        if (result.is_error) throw new Error(String(result.result).slice(0, 300));
        const data = result.structured_output || JSON.parse(String(result.result).replace(/^[^{]*|[^}]*$/g, ''));
        resolve(data.questions || []);
      } catch (error) {
        reject(new Error(`o Claude Code não devolveu as perguntas (código ${code}): ${stderr.trim() || error.message}`));
      }
    });
  });
}
