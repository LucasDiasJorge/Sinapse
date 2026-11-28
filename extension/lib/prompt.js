import { AI_PROVIDERS } from './ai.js';
import { formatClock, formatMinutes, clamp, truncate } from './util.js';

export const DEFAULT_PROMPT_TEMPLATE = `Você é meu tutor de computação. Explique o conteúdo abaixo em português do Brasil, de forma ENXUTA e ESTRUTURADA, para eu estudar sem me cansar.

Responda neste formato, com títulos curtos e bullets de no máximo 1 linha:
1. TL;DR: até 3 linhas.
2. Conceitos-chave: de 3 a 7 bullets.
3. Como funciona: passo a passo curto.
4. Exemplo prático: código mínimo, se fizer sentido.
5. Armadilhas comuns: até 3.
6. Teste rápido: 3 perguntas para eu checar se entendi (respostas no fim).
7. Mini-projeto: 1 ideia para praticar e publicar no GitHub (escopo de 1 a 3 dias).

Se o conteúdo estiver incompleto ou truncado, deixe claro o que é inferência sua.

---
Título: {{titulo}}
Fonte: {{url}}
Tipo: {{tipo}}{{duracao}} · Categoria: {{categoria}}{{subcategorias}}
{{notas}}
Conteúdo ({{origem}}):
"""
{{conteudo}}
"""`;

export const PROMPT_VARIABLES = ['titulo', 'url', 'tipo', 'duracao', 'categoria', 'subcategorias', 'notas', 'origem', 'conteudo'];

export function fillTemplate(template, vars) {
  return String(template).replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => (key in vars ? String(vars[key] ?? '') : match));
}

export function fitText(text, maxChars) {
  const value = String(text || '').trim();
  if (!maxChars || value.length <= maxChars) return { text: value, truncated: false };
  const head = Math.floor(maxChars * 0.75);
  const tail = maxChars - head;
  return {
    text: `${value.slice(0, head)}\n\n[... trecho omitido pela Sinapse para caber no limite de ${maxChars} caracteres ...]\n\n${value.slice(-tail)}`,
    truncated: true,
  };
}

/** Transcrição em texto corrido, com uma marca de tempo a cada ~2 minutos para a IA poder citar trechos. */
export function transcriptToText(segments, markEverySec = 120) {
  let out = '';
  let nextMark = 0;
  for (const seg of segments || []) {
    if (seg.s >= nextMark) {
      out += `${out ? '\n' : ''}[${formatClock(seg.s)}] `;
      nextMark = seg.s + markEverySec;
    }
    out += `${seg.t} `;
  }
  return out.trim();
}

/** Como citar a origem do item no prompt: URL, arquivo local ou tópico sem fonte. */
export function sourceLabel(item) {
  if (item.url) return item.url;
  if (item.file) return `arquivo local "${item.file.name}"${item.file.pages ? `, ${item.file.pages} páginas` : ''}`;
  return item.type === 'topic' ? 'tópico anotado, ainda sem fonte' : 'sem fonte';
}

/** Texto das páginas do PDF (1-based, inclusivo) com marcas [p. N] para a IA poder citar a página. */
export function pdfPagesToText(pages, from = 1, to = pages.length) {
  const out = [];
  for (let p = Math.max(1, from); p <= Math.min(pages.length, to); p++) {
    const text = String(pages[p - 1] || '').trim();
    if (text) out.push(`[p. ${p}]\n${text}`);
  }
  return out.join('\n\n');
}

/** Escolhe o melhor texto disponível para a IA: transcrição, texto do PDF, artigo, descrição ou notas. */
export function pickContent(item, content, { pages: range } = {}) {
  const segments = content?.transcript?.segments;
  if (segments?.length) return { text: transcriptToText(segments), origin: 'transcrição do vídeo' };
  const pdfPages = content?.pdfText?.pages;
  if (pdfPages?.length) {
    const [from, to] = range || [1, pdfPages.length];
    const whole = from <= 1 && to >= pdfPages.length;
    const text = pdfPagesToText(pdfPages, from, to);
    if (text) return { text, origin: whole ? `texto do PDF (${pdfPages.length} páginas)` : `texto do PDF, páginas ${from} a ${to} de ${pdfPages.length}` };
  }
  if (content?.article?.text) return { text: content.article.text, origin: 'texto extraído da página' };
  if (item.description) return { text: item.description, origin: 'descrição da página; o texto completo não foi capturado' };
  return { text: '(sem texto capturado: use o título e a URL e avise o que é inferência)', origin: 'sem texto' };
}

function contentBlock(item, content, settings, pages) {
  const picked = pickContent(item, content, { pages });
  const fitted = fitText(picked.text, settings.maxPromptChars);
  return `Título: ${item.title}
Fonte: ${sourceLabel(item)}
Conteúdo (${fitted.truncated ? `${picked.origin}, truncado` : picked.origin}):
"""
${fitted.text}
"""`;
}

export function buildTldrPrompt({ item, content, categoryName, typeLabel, settings, pages }) {
  const picked = pickContent(item, content, { pages });
  const fitted = fitText(picked.text, settings.maxPromptChars);
  const notes = item.notes?.trim() ? `\nMinhas anotações até agora:\n${fitText(item.notes, 4000).text}\n` : '';
  return fillTemplate(settings.promptTemplate || DEFAULT_PROMPT_TEMPLATE, {
    titulo: item.title,
    url: sourceLabel(item),
    tipo: typeLabel,
    duracao: item.estimatedMinutes ? ` · ${formatMinutes(item.estimatedMinutes)}` : '',
    categoria: categoryName,
    subcategorias: item.subcategories?.length ? ` › ${item.subcategories.join(', ')}` : '',
    notas: notes,
    origem: fitted.truncated ? `${picked.origin}, truncado` : picked.origin,
    conteudo: fitted.text,
  });
}

/** Tópico sem fonte: a IA explica o essencial e sugere por onde começar. */
export function buildTopicPrompt({ item, categoryName }) {
  const subs = item.subcategories?.length ? ` › ${item.subcategories.join(', ')}` : '';
  const notes = [item.description, item.notes].map((t) => String(t || '').trim()).filter(Boolean).join('\n');
  return `Anotei que preciso estudar o tópico abaixo, mas ainda não tenho uma fonte. Me oriente de forma ENXUTA e ESTRUTURADA, em português do Brasil:
1. O que é: até 3 linhas.
2. Por que importa e onde aparece na prática.
3. Pré-requisitos: bullets curtos.
4. Roteiro de estudo em 3 a 5 passos, com o tempo estimado de cada um.
5. Fontes para começar: documentação oficial, um curso ou vídeo, um livro ou artigo clássico. Só dê links se tiver certeza de que existem; senão, diga o que buscar.
6. Termos de busca em inglês e em português.
7. Mini-projeto para praticar e publicar no GitHub (escopo de 1 a 3 dias).

Tópico: ${item.title}
Área: ${categoryName}${subs}${notes ? `\nMinhas anotações:\n${fitText(notes, 4000).text}` : ''}`;
}

/** Flashcards no formato P:/R:, que a aba Materiais importa colando a resposta da IA. */
export function buildFlashcardsPrompt({ item, content, settings, pages, count = 15 }) {
  return `Crie ${count} flashcards em português do Brasil para eu revisar o conteúdo abaixo em poucos minutos, num dia de pouca energia.

Regras:
- Uma ideia por cartão: pergunta direta e resposta de no máximo 2 linhas.
- Priorize conceitos, comparações (X vs Y), quando usar e armadilhas; evite decorar datas e nomes.
- Use só o que está no conteúdo; se ele estiver truncado, ignore a parte que falta.
- Responda SOMENTE com os cartões, sem numeração e sem Markdown, separados por uma linha em branco, neste formato exato:

P: pergunta
R: resposta

---
${contentBlock(item, content, settings, pages)}`;
}

/** Resumo curto para dias cansados (a resposta volta colada como material). */
export function buildTiredSummaryPrompt({ item, content, settings, pages }) {
  return `Resuma o conteúdo abaixo para um dia em que estou cansado: leitura de no máximo 5 minutos, em português do Brasil, em Markdown, neste formato:
## Em uma frase
## As 5 ideias principais (bullets de 1 linha)
## Uma analogia do dia a dia
## Exemplo mínimo (código curto, se fizer sentido)
## Para lembrar amanhã (1 pergunta, com a resposta logo abaixo)

---
${contentBlock(item, content, settings, pages)}`;
}

export const pagesLabel = (from, to) => (from === to ? `p. ${from}` : `p. ${from}–${to}`);

/** Resumo de leitura de um trecho do livro; a resposta vem num bloco markdown para a Sinapse copiar sozinha. */
export function buildReadingSummaryPrompt({ item, content, settings, pages: [from, to] }) {
  return `Faça um resumo de LEITURA das páginas ${from} a ${to} de "${item.title}", em português do Brasil, para eu estudar por ele: fiel ao texto, na ordem do livro e sem enrolação.

Formato:
# ${item.title} · ${pagesLabel(from, to)}
## Visão geral
3 a 5 linhas: do que trata o trecho e por que importa.
## Seção por seção
Para cada seção ou assunto, na ordem: um título "### Assunto (p. N)" e de 3 a 6 bullets com as ideias, definições e argumentos principais.
## Conceitos-chave
Um bullet por termo: "**termo**: definição de 1 linha (p. N)".
## Exemplos
Os exemplos importantes do trecho, resumidos; código mínimo, se houver.
## Para revisar
3 perguntas, cada uma com a resposta logo abaixo.

Regras:
- Use só o que está no texto; o que for seu, marque com "(inferência)".
- Cite as páginas a partir das marcas [p. N] do texto.
- Entregue o resumo inteiro dentro de UM ÚNICO bloco de código markdown, sem nada antes ou depois e sem artefatos ou documentos à parte: a Sinapse copia o conteúdo desse bloco automaticamente.
- Dentro do resumo, use ~~~ (e não crases) para blocos de código, para não fechar o bloco markdown.

---
${contentBlock(item, content, settings, [from, to])}`;
}

const MIN_SUMMARY_CHARS = 200;

/**
 * O resumo dentro da leitura da aba da IA (readAiAnswer): o maior bloco de código da última resposta.
 * Se a IA não usou bloco, o texto da resposta (perde a formatação Markdown). '' = ainda não há resumo.
 */
export function pickSummaryAnswer({ answerBlocks = [], blocks = [], answer = '' } = {}) {
  const candidates = answerBlocks.length || answer.trim() ? answerBlocks : blocks;
  const block = candidates.map((b) => b.trim()).sort((a, b) => b.length - a.length)[0] || '';
  if (block.length >= MIN_SUMMARY_CHARS) return block;
  return answer.trim().length >= MIN_SUMMARY_CHARS ? answer.trim() : '';
}

// ---------- ✨ perguntar à IA sobre uma anotação ----------

// Quantas respostas anteriores vão junto, para a IA continuar a conversa da anotação.
export const NOTE_THREAD_REPLIES = 3;

// A resposta é lida da página da IA, no navegador ao lado: precisa estar na própria conversa, não num painel à parte.
export const DIRECT_ANSWER = 'Responda direto aqui na conversa, em Markdown, sem artefatos, documentos ou canvas à parte: a Sinapse copia a resposta da tela e a guarda.';

/**
 * A anotação (e as últimas respostas dela) para o Claude ou o ChatGPT. question: o que a pessoa quer saber (opcional).
 * A resposta vem direto na conversa, e a Sinapse a lê em Markdown (pickNoteReply).
 */
export function buildNoteReplyPrompt({ note, categoryName = '', question = '', maxChars = 30000 }) {
  const ask = String(question || '').trim();
  const thread = note.replies.slice(-NOTE_THREAD_REPLIES);
  // O que sobra das instruções vai para a anotação e para as respostas anteriores, meio a meio quando há respostas.
  const budget = Math.max(1000, maxChars - 2500);
  const noteText = fitText(note.text, thread.length ? Math.floor(budget / 2) : budget).text;
  const replyChars = thread.length ? Math.floor(budget / 2 / thread.length) : 0;
  const area = [categoryName, note.subcategories.join(', ')].filter(Boolean).join(' › ');
  const previous = thread.map(
    (reply, index) => `### Resposta ${index + 1} (${AI_PROVIDERS[reply.provider]?.name || 'IA'}${reply.question ? `; pergunta: ${oneLine(reply.question, 300)}` : ''})
"""
${fitText(reply.text, replyChars).text}
"""`,
  );
  return `Você é meu tutor. Responda à minha anotação abaixo em português do Brasil, de forma enxuta e didática.

${ask ? `O que eu quero saber: ${ask}` : 'Se ela for uma pergunta, responda. Se for uma ideia, um lembrete ou um rascunho de estudo, explique os conceitos envolvidos, corrija o que estiver errado e sugira os próximos passos.'}

Regras:
- Vá direto ao ponto: títulos curtos, bullets de até 1 linha e código mínimo quando ajudar.${note.source === 'voice' ? '\n- A anotação foi ditada: se uma palavra parecer erro de transcrição, considere o termo técnico mais provável e diga qual considerou.' : ''}${thread.length ? '\n- Continue a partir das respostas anteriores, sem repetir o que já foi dito.' : ''}
- O que for inferência sua, marque com "(inferência)".
- ${DIRECT_ANSWER}

---
Anotação (${note.source === 'voice' ? 'ditada' : 'digitada'}${area ? `; área: ${area}` : ''}):
"""
${noteText}
"""${previous.length ? `\n\nRespostas anteriores a esta anotação, da mais antiga para a mais recente:\n\n${previous.join('\n\n')}` : ''}`;
}

/**
 * A resposta na leitura da página da IA (readAiAnswer), em Markdown: a resposta inteira num bloco markdown vale pelo
 * conteúdo dele; senão, a resposta convertida da tela (títulos, listas, código, tabelas). Sem a conversão (leitura
 * antiga), vale o maior bloco quando ele é a maior parte da resposta, ou o texto todo. Sem a resposta marcada na página
 * (o site mudou), vale o bloco de código da página. Enquanto a IA escreve, texto curto não conta: pode ser só o
 * "Pensando…". '' = ainda não há resposta.
 */
export function pickNoteReply({ answerBlocks = [], blocks = [], answer = '', markdown = '', wrapped = '', busy = false } = {}) {
  const text = answer.trim();
  let reply = String(wrapped || '').trim() || String(markdown || '').trim();
  if (!reply) {
    const block = (text ? answerBlocks : blocks).map((b) => b.trim()).sort((a, b) => b.length - a.length)[0] || '';
    reply = block && block.length >= text.length / 2 ? block : text;
  }
  return busy && reply.length < MIN_SUMMARY_CHARS ? '' : reply;
}

const MIN_TLDR_CHARS = 80;

/** O TL;DR na leitura da página da IA: como na anotação, mas uma resposta curta demais ainda não é o TL;DR. */
export function pickTldrAnswer(read = {}) {
  const reply = pickNoteReply(read);
  return reply.length >= MIN_TLDR_CHARS ? reply : '';
}

/** O prompt do TL;DR quando a Sinapse lê a resposta sozinha: o modelo escolhido, com o pedido de responder na conversa. */
export const withDirectAnswer = (prompt) => `${String(prompt || '').trimEnd()}\n\n${DIRECT_ANSWER}`;

/** Textos para colar no campo "personalizar" de cada recurso do Estúdio do Gemini Notebook (ou no chat). */
export const NOTEBOOK_INSTRUCTIONS = {
  flashcards: 'Em português do Brasil. Uma ideia por cartão, resposta de até 2 linhas, focando em conceitos, comparações (X vs Y), quando usar e armadilhas. Evite datas e nomes próprios.',
  video: 'Em português do Brasil, para um dia de pouca energia: só as 3 ideias mais importantes, com uma analogia e um exemplo prático de computação.',
  audio: 'Em português do Brasil, conversa leve de até 10 minutos sobre as ideias principais e como aplicá-las em um projeto de software.',
  summary: 'Em português do Brasil, um resumo de leitura de 5 minutos em Markdown: uma frase-síntese, as 5 ideias principais em bullets de 1 linha, uma analogia, um exemplo mínimo e uma pergunta de revisão com a resposta.',
};

export function buildSelectionPrompt({ item, selection }) {
  return `Explique o trecho abaixo em português do Brasil, de forma enxuta e didática: o que significa, por que importa e um exemplo curto (código mínimo, se fizer sentido).

Contexto: "${item.title}" (${sourceLabel(item)})

Trecho:
"""
${fitText(selection, 12000).text}
"""`;
}

export function buildProjectPrompt({ project, items, categoryName }) {
  const tasks = project.tasks.length ? project.tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n') : '- (nenhuma ainda)';
  const studies = items.length
    ? items
        .map((it) => {
          const resume = (it.summary || it.notes || it.description || '').trim().replace(/\s+/g, ' ').slice(0, 400);
          const subs = it.subcategories.length ? ` › ${it.subcategories.join(', ')}` : '';
          return `- ${it.title} (${sourceLabel(it)}): ${categoryName(it.category)}${subs}${resume ? `\n  Resumo: ${resume}` : ''}`;
        })
        .join('\n')
    : '- (nenhum estudo vinculado)';
  return `Quero transformar meus estudos em um projeto para o meu GitHub. Me ajude a planejar de forma enxuta e estruturada, em português do Brasil:
1. Escopo do MVP: o mínimo que demonstra o aprendizado.
2. Stack sugerida e por quê.
3. Estrutura de pastas.
4. Marcos (3 a 5), cada um com critério de pronto.
5. README inicial em Markdown.
6. Ideias de evolução.

Projeto: ${project.name}
Descrição: ${project.description || '(sem descrição)'}
Objetivo: ${project.goal || '(sem objetivo definido)'}
Tarefas já previstas:
${tasks}

Estudos de referência:
${studies}`;
}

// ---------- priorização com IA ----------

export const oneLine = (value, max) => truncate(String(value || '').replace(/[\s|]+/g, ' ').trim(), max);

/**
 * Lista os conteúdos com números curtos (1, 2, 3…) no lugar dos ids, para a resposta caber e não errar o id.
 * refs: número (texto) → id do item.
 */
export function buildPriorityPrompt({ goal, items, categoryName, typeLabel, statusLabel }) {
  const refs = new Map();
  const lines = items.map((it, index) => {
    const ref = String(index + 1);
    refs.set(ref, it.id);
    const kind = [typeLabel(it.type), it.estimatedMinutes ? formatMinutes(it.estimatedMinutes) : ''].filter(Boolean).join(', ');
    const area = `${categoryName(it.category)}${it.subcategories.length ? ` › ${it.subcategories.join(', ')}` : ''}`;
    const percent = it.status === 'doing' && it.progress.percent > 0 ? ` ${Math.round(it.progress.percent)}%` : '';
    const about = oneLine(it.description || it.summary || it.notes, 120);
    return [ref, oneLine(it.title, 140), kind, area, `${statusLabel(it.status)}${percent}${it.important ? ' ★' : ''}`, about].filter(Boolean).join(' | ');
  });
  const prompt = `Meu objetivo principal de estudo é:
"""
${String(goal).trim()}
"""

Abaixo está a lista dos meus ${items.length} conteúdos salvos. Dê a cada um uma nota de prioridade de 0 a 10, segundo o quanto estudá-lo AGORA me aproxima desse objetivo:
- 10: essencial e urgente; 7 a 9: muito útil; 4 a 6: útil, mas pode esperar; 1 a 3: pouco relacionado; 0: nada a ver.
- Pré-requisitos de outros conteúdos importantes valem mais. Itens "Estudado" só merecem nota alta se revisá-los ajudar o objetivo.
- Motivo: no máximo 12 palavras, em português do Brasil.

Responda SOMENTE com um bloco de código JSON, com todos os ${items.length} itens, usando o número de cada um em "r", a nota em "n" e o motivo em "m":
\`\`\`json
{"itens": [{"r": <número>, "n": <nota de 0 a 10>, "m": "<motivo>"}]}
\`\`\`

Conteúdos (número | título | tipo | área › subcategorias | status | sobre):
${lines.join('\n')}`;
  return { prompt, refs };
}

/** Objetos JSON completos dentro de um texto qualquer (ignora chaves dentro de strings). */
export function jsonObjects(text) {
  return jsonSpans(text).map((span) => span.value);
}

/** Os objetos JSON do texto, com onde cada um começa e termina: [{ start, end (exclusivo), value }]. */
export function jsonSpans(text) {
  const out = [];
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          out.push({ start, end: i + 1, value: JSON.parse(text.slice(start, i + 1)) });
          start = i;
        } catch {
          // não é JSON: tenta a partir da próxima chave
        }
        break;
      }
    }
  }
  return out;
}

/**
 * O texto sem os blocos JSON que accept aprova (o JSON vira dados, não texto para ler), com as cercas ```json em volta
 * e o rótulo "json" solto que a leitura da página da IA deixa quando o bloco de código chega sem as cercas.
 */
export function stripJsonBlocks(text, accept = () => true) {
  let out = String(text || '');
  const spans = jsonSpans(out).filter((span) => accept(out.slice(span.start, span.end)));
  for (const { start, end } of spans.reverse()) {
    const before = out.slice(0, start).replace(/(?:`{3,}[ \t]*(?:json)?|(?:^|\n)[ \t]*json)[ \t]*\n?\s*$/i, '');
    const after = out.slice(end).replace(/^\s*`{3,}[ \t]*/, '');
    out = `${before.trimEnd()}\n\n${after.trimStart()}`;
  }
  return out.trim();
}

/** Lê as notas da resposta da IA. Devolve Map id do item → { score, reason }; vazio se não achou um JSON válido. */
export function parsePriorityAnswer(text, refs) {
  const objects = jsonObjects(String(text || ''));
  const withList = objects.filter((o) => Array.isArray(o?.itens));
  const rows = withList.length ? withList.flatMap((o) => o.itens) : objects.filter((o) => o && 'r' in o && 'n' in o);
  const result = new Map();
  for (const row of rows) {
    const id = refs.get(String(row?.r ?? '').trim());
    const score = Number(row?.n);
    if (!id || row?.n === null || row?.n === '' || !Number.isFinite(score)) continue;
    result.set(id, { score: clamp(Math.round(score), 0, 10), reason: oneLine(row.m, 300) });
  }
  return result;
}

/** Leitor de waitForAiAnswer: as notas, assim que a aba da IA mostra um JSON com elas. */
export const priorityAnswerReader = (refs) => (read) => {
  const scores = parsePriorityAnswer([...read.blocks, read.answer].join('\n'), refs);
  return scores.size ? { value: scores, key: [...scores].map(([id, s]) => `${id}:${s.score}`).join() } : null;
};

/** O pick do askInBrowser (navegador ao lado): o texto lido na tela, assim que ele tem notas; '' enquanto não tem. */
export const pickPriorityAnswer = (refs) => (read) => {
  const text = [...(read.blocks || []), read.answer || ''].join('\n');
  return parsePriorityAnswer(text, refs).size ? text : '';
};
