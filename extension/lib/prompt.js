import { formatClock, formatMinutes } from './util.js';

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
    text: `${value.slice(0, head)}\n\n[... trecho omitido pela Estudoteca para caber no limite de ${maxChars} caracteres ...]\n\n${value.slice(-tail)}`,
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

/** Escolhe o melhor texto disponível para a IA: transcrição, artigo, descrição ou notas. */
export function pickContent(item, content) {
  const segments = content?.transcript?.segments;
  if (segments?.length) return { text: transcriptToText(segments), origin: 'transcrição do vídeo' };
  if (content?.article?.text) return { text: content.article.text, origin: 'texto extraído da página' };
  if (item.description) return { text: item.description, origin: 'descrição da página; o texto completo não foi capturado' };
  return { text: '(sem texto capturado: use o título e a URL e avise o que é inferência)', origin: 'sem texto' };
}

export function buildTldrPrompt({ item, content, categoryName, typeLabel, settings }) {
  const picked = pickContent(item, content);
  const fitted = fitText(picked.text, settings.maxPromptChars);
  const notes = item.notes?.trim() ? `\nMinhas anotações até agora:\n${fitText(item.notes, 4000).text}\n` : '';
  return fillTemplate(settings.promptTemplate || DEFAULT_PROMPT_TEMPLATE, {
    titulo: item.title,
    url: item.url,
    tipo: typeLabel,
    duracao: item.estimatedMinutes ? ` · ${formatMinutes(item.estimatedMinutes)}` : '',
    categoria: categoryName,
    subcategorias: item.subcategories?.length ? ` › ${item.subcategories.join(', ')}` : '',
    notas: notes,
    origem: fitted.truncated ? `${picked.origin}, truncado` : picked.origin,
    conteudo: fitted.text,
  });
}

export function buildSelectionPrompt({ item, selection }) {
  return `Explique o trecho abaixo em português do Brasil, de forma enxuta e didática: o que significa, por que importa e um exemplo curto (código mínimo, se fizer sentido).

Contexto: "${item.title}" (${item.url})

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
          return `- ${it.title} (${it.url}): ${categoryName(it.category)}${subs}${resume ? `\n  Resumo: ${resume}` : ''}`;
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
