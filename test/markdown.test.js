import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMarkdown, markdownToText, parseMarkdownDocument, markdownImageRefs, findImageFile } from '../extension/lib/markdown.js';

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

test('as imagens locais do .md são achadas entre as que vieram junto: pelo caminho da pasta, senão pelo nome', () => {
  const md = '![Arquitetura](./image-1.png)\n![](imgs/fluxo%20geral.svg "Fluxo")\n![logo](https://x.dev/l.png) ![](./image-1.png)';
  assert.deepEqual(markdownImageRefs(md), ['./image-1.png', 'imgs/fluxo%20geral.svg']);
  const folder = [
    { name: 'image-1.png', path: 'docs/outro/image-1.png' },
    { name: 'image-1.png', path: 'docs/guia/image-1.png' },
    { name: 'fluxo geral.svg', path: 'docs/guia/imgs/fluxo geral.svg' },
  ];
  assert.equal(findImageFile('./image-1.png', folder, 'docs/guia/leia.md'), folder[1]);
  assert.equal(findImageFile('imgs/fluxo%20geral.svg', folder, 'docs/guia/leia.md'), folder[2]);
  // Escolhidos juntos (sem pastas): pelo nome; com dois do mesmo nome, o de caminho mais parecido.
  assert.equal(findImageFile('../assets/Image-1.PNG', [{ name: 'image-1.png' }], 'leia.md')?.name, 'image-1.png');
  assert.equal(findImageFile('guia/image-1.png', folder, 'leia.md'), folder[1]);
  assert.equal(findImageFile('https://x.dev/l.png', folder, 'leia.md'), null);
});

test('no .md importado, a imagem que veio vira data URL e a que não veio vira um aviso no lugar da sintaxe crua', () => {
  const images = new Map([['./a.png', 'data:image/png;base64,iVBORw0KGgo=']]);
  const html = renderMarkdown('![Diagrama](./a.png) e ![](./b.png)', { linkLabels: true, resolveImage: (url) => images.get(url) || '' });
  assert.match(html, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="Diagrama"/);
  assert.match(html, /<span class="md-img-missing" title="[^"]+">🖼 b\.png<\/span>/);
  // Fora de um .md importado (notas, respostas da IA), nada muda.
  assert.match(renderMarkdown('![](./b.png)'), /!\[\]\(\.\/b\.png\)/);
});

test('as marcas de página dos .md convertidos de PDF (comentários HTML) não aparecem na leitura nem no texto', () => {
  const md = 'Primeiro parágrafo.\n\n<!-- pagina 26/613 -->\n\nSegundo parágrafo.\n<!-- comentário\nem duas linhas -->\n\n```\n<!-- dentro do código fica -->\n```';
  const html = renderMarkdown(md);
  assert.equal(html.includes('pagina 26'), false);
  assert.equal(html.includes('duas linhas'), false);
  assert.match(html, /<p>Primeiro parágrafo\.<\/p><p>Segundo parágrafo\.<\/p>/);
  assert.match(html, /&lt;!-- dentro do código fica --&gt;/);
  assert.equal(markdownToText('Antes.\n\n<!-- pagina 2/3 -->\n\nDepois.'), 'Antes.\n\nDepois.');
});
