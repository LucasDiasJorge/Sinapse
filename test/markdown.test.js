import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMarkdown, markdownToText, parseMarkdownDocument } from '../extension/lib/markdown.js';

test('o título do .md importado sai do "# Título" de abertura (que deixa o corpo) ou do frontmatter', () => {
  assert.deepEqual(parseMarkdownDocument('\uFEFF# Ports and adapters na `emissão`\r\n\r\n> Fonte\r\n\r\n## 1. A ideia'), {
    title: 'Ports and adapters na emissão',
    body: '> Fonte\n\n## 1. A ideia',
  });
  assert.deepEqual(parseMarkdownDocument('---\ntitle: "Do frontmatter"\ntags: [a]\n---\n# Outro título\n\nTexto'), {
    title: 'Do frontmatter',
    body: '# Outro título\n\nTexto',
  });
  assert.deepEqual(parseMarkdownDocument('---\ntitle: Igual\n---\n# Igual\nTexto'), { title: 'Igual', body: 'Texto' });
  assert.deepEqual(parseMarkdownDocument('Texto sem título\n\n# Seção'), { title: '', body: 'Texto sem título\n\n# Seção' });
});

test('tabela com \\| na célula mantém o pipe e não abre coluna nova', () => {
  const html = renderMarkdown('| Peça | Chave |\n|---|---|\n| Adapter | empresa\\|operação |');
  assert.match(html, /<td>empresa\|operação<\/td><\/tr><\/tbody>/);
  assert.equal((html.match(/<td>/g) || []).length, 2);
});

test('com linkLabels, links relativos viram só o rótulo; sem a opção, continuam como texto cru', () => {
  const md = 'Veja [InvoiceService.cs](../../x/InvoiceService.cs) e [Cockburn](https://alistair.cockburn.us/)';
  const labeled = renderMarkdown(md, { linkLabels: true });
  assert.match(labeled, /Veja InvoiceService\.cs e <a href="https:\/\/alistair\.cockburn\.us\/"/);
  assert.match(renderMarkdown(md), /\[InvoiceService\.cs\]\(\.\.\/\.\.\/x\/InvoiceService\.cs\)/);
});

test('o texto corrido tira a sintaxe e guarda o conteúdo para busca e contagem de palavras', () => {
  const text = markdownToText('## 1. A ideia\n\n> **Fonte:** `api`, veja [guia](./g.md)\n\n| A | B |\n|---|---|\n| x\\|y | z |\n\n- [x] feito\n\n```csharp\nvar a = 1;\n```');
  assert.equal(text, '1. A ideia\n\nFonte: api, veja guia\n\nA B\n\nx|y z\n\nfeito\n\nvar a = 1;');
});
