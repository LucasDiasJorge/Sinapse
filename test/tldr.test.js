import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitTldr } from '../extension/lib/tldr.js';

const parts = (summary) => {
  const { before, tldr, after } = splitTldr(summary);
  return [before.trim(), tldr, after.trim()];
};

test('a seção TL;DR sai do Resumo IA como está, com o rótulo, em cada formato que a IA costuma devolver', () => {
  const cases = [
    ['título em Markdown', '# Cap. 1\n\n## 1. TL;DR\n- Apps são *data-intensive*.\n- Vira projetista.\n\n## 2. Conceitos-chave\n- x', ['# Cap. 1', '## 1. TL;DR\n- Apps são *data-intensive*.\n- Vira projetista.', '## 2. Conceitos-chave\n- x']],
    ['título em negrito', '**1. TL;DR**\nTexto curto.\n\n**2. Conceitos-chave**\n- x', ['', '**1. TL;DR**\nTexto curto.', '**2. Conceitos-chave**\n- x']],
    ['rótulo na mesma linha', '**TL;DR:** Uma linha só.\n\nOutro parágrafo.', ['', '**TL;DR:** Uma linha só.', 'Outro parágrafo.']],
    ['lista numerada sem linhas em branco', '1. TL;DR: texto\n2. Conceitos-chave:\n- a', ['', '1. TL;DR: texto', '2. Conceitos-chave:\n- a']],
    ['rótulo sozinho, em texto simples', 'TL;DR:\n- a\n- b\n\nConceitos-chave:\n- c', ['', 'TL;DR:\n- a\n- b', 'Conceitos-chave:\n- c']],
    ['itens recuados sob o rótulo numerado', '1. TL;DR:\n    - a\n    - b\n\n2. Outro', ['', '1. TL;DR:\n    - a\n    - b', '2. Outro']],
    ['emoji, caixa baixa e CRLF', '## ⚡ tldr\r\ntexto\r\n\r\n## Próximo', ['', '## ⚡ tldr\ntexto', '## Próximo']],
    ['subtítulo fica dentro; linha horizontal fecha', '## TL;DR\ntexto\n### Detalhe\nmais\n---\nfora', ['', '## TL;DR\ntexto\n### Detalhe\nmais', '---\nfora']],
    ['bloco de código dentro da seção não a corta', '## TL;DR\n```\n## não é título\n```\n- a\n\n## Outro', ['', '## TL;DR\n```\n## não é título\n```\n- a', '## Outro']],
  ];
  for (const [name, summary, expected] of cases) assert.deepEqual(parts(summary), expected, name);
});

test('sem seção TL;DR (vazia, ausente ou só dentro de código), o resumo inteiro fica antes e nada vai em destaque', () => {
  for (const summary of ['', undefined, '## 1. Conceitos-chave\n- a', '## TL;DR\n\n## 2. Outro\n- a', '## Exemplo\n```\n// TL;DR: aqui não\n```']) {
    assert.deepEqual(splitTldr(summary), { before: String(summary || ''), tldr: '', after: '' }, String(summary));
  }
});
