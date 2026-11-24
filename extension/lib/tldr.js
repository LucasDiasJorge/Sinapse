// O Resumo IA guarda a resposta inteira da IA (o prompt padrão pede "1. TL;DR" e mais seis partes); o TL;DR é a seção rotulada assim.
const LABEL = /^TL\s*;?\s*DR\b/i;
const NOT_WORD = /^[^\p{L}\p{N}]+/u;
const FENCE = /^\s*(```|~~~)/;

/** Texto da linha sem a marcação do Markdown na frente: título (#), citação, lista, emoji, numeração e negrito. */
const bare = (line) => line.replace(NOT_WORD, '').replace(/^\d+[.)]\s*/, '').replace(NOT_WORD, '');
const headingLevel = (line) => /^\s{0,3}(#{1,6})\s/.exec(line)?.[1].length ?? 0;
const isBoldOnly = (line) => /^\s*(\*\*|__)[^*_].*\1\s*:?\s*$/.test(line);
const isRule = (line) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);

/** Primeira linha, fora de bloco de código, que começa com o rótulo TL;DR; -1 se não houver. */
function labelLine(lines) {
  let code = false;
  return lines.findIndex((line) => {
    if (FENCE.test(line)) code = !code;
    return !code && LABEL.test(bare(line));
  });
}

/**
 * Separa o Resumo IA em três partes sem mudar o texto: o que vem antes da seção TL;DR, a seção (com o rótulo) e o
 * resto. Sem seção TL;DR, tudo fica em `before`. Título sozinho na linha (`## 1. TL;DR`, `**TL;DR**`): a seção vai até
 * o próximo título. Rótulo no meio do texto (`TL;DR: …`, `1. TL;DR: …`): vai até a linha em branco ou o próximo item.
 */
export function splitTldr(summary) {
  const lines = String(summary || '').replace(/\r\n?/g, '\n').split('\n');
  const none = { before: lines.join('\n'), tldr: '', after: '' };
  const start = labelLine(lines);
  if (start < 0) return none;
  const first = lines[start];
  const level = headingLevel(first);
  const inline = !level && /[\p{L}\p{N}]/u.test(bare(first).replace(LABEL, ''));
  const boldTitle = !level && !inline && isBoldOnly(first);
  const outline = /^(\s*)\d+[.)]\s/.exec(first);
  const nextItem = outline && new RegExp(`^${outline[1]}\\d+[.)]\\s`);

  let end = start + 1;
  let started = inline;
  let code = false;
  for (; end < lines.length; end++) {
    const line = lines[end];
    if (FENCE.test(line)) code = !code;
    if (code) continue;
    const blank = !line.trim();
    const heading = headingLevel(line);
    if (heading && (!level || heading <= level)) break;
    if (isRule(line) || (boldTitle && isBoldOnly(line)) || nextItem?.test(line)) break;
    if (!level && !boldTitle && blank && started) break;
    if (!blank) started = true;
  }
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  if (!inline && !lines.slice(start + 1, end).some((line) => line.trim())) return none;
  return { before: lines.slice(0, start).join('\n'), tldr: lines.slice(start, end).join('\n'), after: lines.slice(end).join('\n') };
}
