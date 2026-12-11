// O texto das perguntas (o mesmo Markdown curto do celular, em QuestionText.kt): parágrafos, `código`, **negrito** e
// blocos de código entre cercas. Aqui só separa as partes; quem desenha é a tela.

/** [{ code, text }]: os parágrafos e os blocos de código, sem os vazios. */
export function textBlocks(source) {
  return String(source || '')
    .replace(/\r\n/g, '\n')
    .split(/^```.*$/m)
    .flatMap((part, i) => (i % 2 ? [{ code: true, text: part.replace(/^\n+|\s+$/g, '') }] : part.split(/\n\s*\n/).map((text) => ({ code: false, text: text.trim() }))))
    .filter((block) => block.text);
}

/** A situação da pergunta: com cercas, texto e código; sem elas (as antigas), é tudo código. */
export const exampleBlocks = (source) => (/^```/m.test(source || '') ? textBlocks(source) : [{ code: true, text: String(source || '') }]);

/** [{ kind, text }] de um parágrafo: 'code', 'bold' ou '' (texto comum). */
export function textSpans(source) {
  return String(source || '')
    .split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)
    .map((part, i) => (i % 2 === 0 ? { kind: '', text: part } : part.startsWith('`') ? { kind: 'code', text: part.slice(1, -1) } : { kind: 'bold', text: part.slice(2, -2) }))
    .filter((span) => span.text);
}
