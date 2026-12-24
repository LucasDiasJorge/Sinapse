---
name: criar-aula
description: Cria uma aula interativa da Sinapse (passos com diagrama animado, como um curso de system design) a partir de um estudo da biblioteca. Use quando pedirem para criar, gerar ou refazer uma aula de um estudo, artigo, vídeo ou livro da Sinapse, ou com /criar-aula <id do estudo> [foco].
argument-hint: <id do estudo, ex. itm_mwfcjgv79ba58eb9> [foco: capítulo ou parte] [--refazer]
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(node scripts/aula-conteudo.mjs:*), Bash(node scripts/check-aulas.mjs:*)
model: sonnet
---

# Criar uma aula da Sinapse

Uma aula é um arquivo JSON em `<dados>/aulas/<área>/<id>.json`, onde `<dados>` é o repositório de dados da Sinapse
(`sinapse-dados`, ao lado deste; o caminho certo aparece na saída do passo 1). Rode os comandos na pasta deste
repositório (o código). A aba **Estudar** da Sinapse mostra as aulas
agrupadas por área (as trilhas) e, dentro de cada trilha, por tema. Cada aula é uma sequência de passos; em cada passo,
um texto curto à esquerda e, à direita, um diagrama que se transforma de um passo para o outro, com números que mudam.

Pedido: `$ARGUMENTS` — o id do estudo (`itm_…`), às vezes um foco (“capítulo 5”, “só a parte de outbox”) e às vezes
`--refazer` (substituir a aula que já existe desse estudo e desse foco). Sem id, rode o passo 1 com `--lista` e
pergunte qual estudo usar (sem pergunta possível, escolha o primeiro sem aula).

## Passo a passo

1. Prepare o texto: `node scripts/aula-conteudo.mjs <id>`. Ele grava o texto limpo em
   `.cache/aulas/<id>.md` (dados do estudo no topo) e mostra o tamanho e o sumário com números de linha.
2. Antes de ler o texto, veja no topo do .md (só as primeiras ~30 linhas) se já existe aula desse estudo. Existindo,
   sem `--refazer` e sem um foco diferente, pare aqui: diga numa linha qual aula já existe. Com `--refazer`, sobrescreva
   o mesmo arquivo (mesmo id). Não abra outras aulas.
3. Leia o texto. Se passar de ~25 mil caracteres (livros, vídeos longos), não leia tudo: guiado pelo sumário, leia com
   offset/limit só as partes do tema, no máximo ~25 mil caracteres no total. Com foco, a parte do foco; sem foco, escolha
   **um** tema central do material (num livro, o capítulo mais importante ou o que as notas da pessoa indicam) e diga
   qual no `summary`. Uma aula cobre uma ideia bem, não o livro todo.
4. Olhe `exemplo.json`, ao lado deste arquivo: uma aula no formato certo, com só 4 dos passos (a sua terá 7 a 11). Siga o
   mesmo nível de cuidado.
5. Escreva a aula em `<dados>/aulas/<área>/<id>.json` (formato abaixo).
6. Confira: `node scripts/check-aulas.mjs <dados>/aulas/<área>/<id>.json`. Se apontar erro,
   corrija com Edit só o trecho apontado, sem reescrever o arquivo; no máximo 3 tentativas. Linhas com `⚠` são avisos
   de desenho (rótulos sobrepostos, em cima de um ponto da linha do tempo ou saindo do palco): resolva também, movendo
   o item (`at`, `x`, `y`), encurtando o rótulo, passando-o para o `sub` da faixa ou tirando o tique do fim do `span`.
7. Termine com uma linha: o caminho do arquivo, o título e quantos passos. Não mexa em nenhum outro arquivo.

## Como é uma boa aula

- **Português do Brasil**, frases curtas e diretas, com as suas palavras: explique o que o material ensina, sem copiar
  parágrafos dele (traduza a ideia, não o texto). Termos técnicos na primeira vez com `<span class="term">…</span>`.
- **Uma história concreta** que evolui do primeiro ao último passo: um sistema, um time, um código com um problema real
  (uma loja, um app de entregas, uma API de notas fiscais…). Cada passo muda alguma coisa nessa história.
- **Arco**: `contexto` → `problema` → `tecnica`/`solucao` (uma ou mais vezes) → `tradeoff` → `insight` (opcional) →
  `recap`. Entre 7 e 11 passos (5 a 7 se o material for curto ou raso). O último é sempre `recap`.
- **Texto de cada passo**: 1 a 3 parágrafos de até ~80 palavras; um bloco de código, lista ou tabela quando ajudar.
  Frase com mais de ~28 palavras vira duas; enumeração ("1) … 2) …", "a; b; e c") vira `<ol>` ou `<ul>`.
  HTML permitido: `<b> <i> <code> <span class="term"> <ul> <ol> <li> <pre><code>…</code></pre> <table class="compare">`.
  No resumo, as lições em `<ul class="takeaways"><li>…</li></ul>` (4 ou 5 itens).
- **Fiel ao material**: o que a aula afirma vem dele ou é conhecimento consolidado que completa a explicação. Não
  invente números “do material”; os números das métricas são ilustrativos e plausíveis, e mudam de forma coerente.
- **Material raso** (uma busca do Google, um vídeo de opinião): faça uma aula curta sobre o conceito por trás dele.
- **Assunto de código** (um operador de C#, `yield`, um padrão de projeto): o diagrama mostra as peças conversando
  (`box`, `service`, `server`, `table`…) — chamador, iterador, coleção, objeto, dependência — e os fluxos são as chamadas
  ou os dados. Métricas podem ser coisas como “itens em memória”, “chamadas ao banco”, “linhas de código tocadas”.

## Formato

```json
{
  "id": "saga-orquestracao",            // a-z, 0-9 e hífen; descreve a ideia da aula (nunca o id do estudo, como rm-… ou itm_…); único; = nome do arquivo
  "title": "Sagas: uma compra, três serviços",
  "summary": "Uma ou duas frases: o que a pessoa vai entender.",
  "minutes": 10,                         // tempo de leitura estimado
  "level": "iniciante",                  // iniciante | intermediario | avancado
  "area": "arquitetura",                 // id da categoria do estudo (o .md mostra); também a pasta
  "topic": "Microsserviços",             // agrupa na trilha: de preferência uma das subcategorias da área (o .md lista)
  "order": 50,                           // ordem na trilha: o próximo múltiplo de 10 depois das aulas da pasta
  "requires": ["transacao-nao-e-escudo"],  // ids das aulas para ver antes desta; [] se não pede nenhuma
  "source": { "itemId": "itm_…", "title": "título do estudo", "url": "url do estudo ou vazio" },
  "createdAt": "AAAA-MM-DD",
  "createdBy": "claude-code",
  "metrics": [ { "key": "p95", "label": "Resposta (p95)", "unit": "ms", "better": "low" } ],
  "goals": [ { "text": "O que é uma transação compensatória", "step": 3 } ],
  "guess": { "q": "O pagamento passou e o estoque falhou. O que acontece com o dinheiro?", "options": ["…", "…", "…"], "answer": 1, "step": 3, "why": "…" },
  "steps": [ /* passos, abaixo */ ],
  "projects": [ /* 2 ou 3 ideias de projeto, abaixo */ ]
}
```

- `metrics`: 2 a 4. `unit`: `"ms"` (vira segundos acima de 1000), `"%"`, `"/s"`, `""` ou uma palavra curta.
  `better`: `"low"`, `"high"` ou ausente (neutro). A tela mostra seta verde/vermelha quando o valor melhora/piora.
- `requires`: de 0 a 3 aulas que ensinam o que esta usa sem explicar. Veja os ids que existem com Glob
  (`<dados>/aulas/*/*.json`; o nome do arquivo é o id, sem abrir as aulas) e cite só a dependência direta. Na dúvida,
  `[]`. É o que põe a aula nova no lugar certo da trilha.
- `goals`: 3 a 5; `step` é o índice (a partir de 0) do passo que explica o objetivo.
- `guess`: o **palpite antes de ler**. Uma pergunta que a pessoa consegue tentar sem saber a matéria, numa situação
  concreta, sobre a ideia central da aula (e não um detalhe ou um termo). `options`: 3 respostas plausíveis, de tamanho
  parecido; a certa não pode ser sempre a mais longa nem ficar sempre na mesma posição. `answer` é o índice da certa,
  `step` o índice do passo (a partir de 0, nunca o primeiro) que a explica, e `why` a explicação, em 1 a 3 frases. O app
  guarda o palpite e só o corrige na seção de `step`.

- `projects`: 2 ou 3 ideias do que construir para usar o que a aula ensina. Aparecem no fim da aula e depois das
  perguntas dela. Cada uma:
  ```json
  {
    "title": "Fila que sobrevive à queda",                     // até ~35 letras; não repete o de outra aula
    "what": "Um worker de e-mails que você derruba no meio, e nenhum se perde nem chega duas vezes.",  // 1 ou 2 frases concretas
    "steps": ["Publique mil tarefas", "Derrube o worker no meio", "Conte as que faltam e as que repetiram"],  // 3, no imperativo
    "done": "Mil tarefas, mil e-mails, com o worker caindo três vezes.",  // "Pronto quando:", algo que dá para conferir
    "hours": 4,                                                // até 4: uma tarde; até 10: um fim de semana
    "base": "Request-queue",                                   // só se continuar um projeto da pessoa: o name exato de <dados>/library/projects/*.json
    "terms": ["fila", "worker", "confirmação", "duplicada"]    // palavras que, numa pergunta, apontam para esta ideia
  }
  ```
  Boas ideias cabem numa pessoa só, dão para mostrar a alguém e usam a técnica da aula de verdade, não só o assunto.
  Faça uma pequena (uma tarde) e, nela ou na outra, aproveite um projeto da pessoa quando combinar (procure com Grep).

Cada passo:

```json
{
  "short": "Fila",                       // 1 a 2 palavras: o rótulo na faixa de passos
  "chapter": "tecnica",                  // contexto | problema | tecnica | solucao | tradeoff | insight | recap
  "title": "Uma fila no meio",
  "body": ["parágrafo com <b>HTML</b> simples", "<pre><code>código</code></pre>"],
  "callout": { "kind": "insight", "text": "frase curta" },   // opcional: insight | dica | alerta | proxima
  "changes": ["+ entrou", "~ mudou", "− saiu"],               // opcional: o que mudou neste passo
  "metrics": { "p95": 80 },                                   // valor de cada métrica neste passo (ou null)
  "check": { "q": "pergunta", "options": ["a", "b", "c"], "answer": 1, "why": "por que", "wrong": ["por que a falha", "", "por que c falha"] },  // obrigatório no recap
  "scene": { "nodes": { }, "links": { }, "flows": [ ] }
}
```

## A cena (o diagrama)

O palco tem **760 × 400**; `x`, `y` são o **centro** do nó, que tem 132 × 54 (a fonte da Sinapse é larga, então o nó
cresce com o texto até ~224 de largura).

- **Espaço**: colunas a pelo menos **190** de distância em x; linhas a pelo menos **100** em y. Mantenha o nó inteiro
  dentro do palco (x entre ~80 e ~680; y entre ~40 e ~360). Até ~7 nós por passo.
- **Mesmos ids entre os passos**: um nó que continua deve manter o id (ele desliza para a nova posição). Nó novo entra,
  nó que some sai — é assim que a pessoa vê o que mudou. Mude `tone`, `badge`, `load`, `down` para contar a história.
- **Nó**: `{ "kind", "x", "y", "label" (até ~18 letras), "sub" (até ~24), "tone", "badge" (até ~20), "load" (0 a 1),
  "down": true, "dim": true, "hot": true, "w", "h" }`.
  `kind`: `user`, `phone`, `server`, `db`, `cache`, `queue`, `lb`, `worker`, `service`, `cdn`, `table`, `index`, `box`,
  `mail`, `disk`. `tone`: `accent`, `ok`, `warn`, `danger`, `violet`.
- **Ligação** (chave = id): `{ "from", "to", "label" (até ~22), "style": "dashed" | "fail" | "faint", "bend": número }`.
  `bend` curva a linha (positivo para a direita de quem vai de `from` a `to`), útil para não cruzar um nó no meio.
  O app escolhe o lugar do rótulo para ele não cobrir caixa, texto nem linha; só precisa haver espaço entre os nós.
- **Fluxo** (pontinhos andando numa ligação): `{ "link", "back": true (sentido contrário), "tone", "n" (1 a 12), "dur" (s) }`.
  Tons: `accent` pedido, `ok` resposta, `warn` lento/desatualizado, `danger` erro, `violet` mensagem/cópia.
  Muitos pontos e `dur` curto = muito tráfego; um ponto com `dur` longo = lento.

### A aula como artigo

A aba Estudar abre toda aula como **artigo**: os passos viram seções numeradas numa página só que rola, cada uma com o
texto, a figura (a cena do passo, parada e recortada), o quadro de destaque, a nota e o teste rápido, com o índice ao
lado. O botão "Ver em passos" / "Ler como artigo" troca o jeito, e a escolha fica lembrada. Escreva também:

- `"figure": { "caption": "…" }` em cada passo: a legenda da figura, uma frase que diz o que olhar nela (sem "Figura N",
  que o app numera); sem ele, a figura fica sem legenda;
- `"aside": "…"` num passo (opcional): uma nota curta depois da figura (uma ressalva, um termo, uma dica), que não repete
  o texto do passo.
- `"more": [{ "title": "…", "body": ["…"] }]` em **2 a 4 passos**: um aprofundamento de 60 a 130 palavras, com o que o passo
  não disse. Escolha um tipo: um exemplo resolvido com números, o código completo, uma tabela que compara, ou como funciona
  por dentro. Continue a história da aula. O `body` aceita o mesmo HTML do passo, e `<table class='compare'>` e `<pre><code>`
  vão cada um no seu item da lista. No modo passos ele aparece fechado, em "Aprofundar".

E no nível da aula (fora de `steps`), o que fecha a leitura:

- `"mistakes": [{ "wrong": "…", "right": "…" }]`: 2 ou 3 crenças erradas comuns e a correção;
- `"recall": [{ "q": "…", "a": "…" }]`: 2 perguntas para responder de cabeça, com a resposta escondida. Elas também viram o
  **aquecimento** das aulas que pedem esta em `requires`: cada uma precisa fazer sentido sozinha, sem "a aula" nem "o
  exemplo";
- `"glossary": [{ "term": "…", "def": "…" }]`: 4 a 6 termos da aula, cada um numa frase;
- `"exercise": { "title": "…", "intro": ["…"], "hint": "…", "items": [{ "q": ["…"], "a": ["…"] }] }`: 3 a 6 perguntas de
  **aplicar** (prever a saída, achar o defeito, fazer a conta, escolher e justificar), da mais fácil à mais difícil. Cada
  pergunta tem a **própria resposta**, que fica escondida. `intro`, `q` e `a` são listas de blocos, como `body`; `intro`
  (a situação) e `hint` são opcionais;
- `"sources": [{ "title": "Autor, Obra", "url": "https://…", "note": "o que tem lá" }]`: 3 ou 4 fontes **primárias**
  (documentação oficial, RFC, artigo original, livro do autor, curso de universidade). Abra ou pesquise cada endereço
  antes de gravar; o que você não achou não entra. Confira os fatos da aula contra elas;
- `"further": ["…"]` (opcional): uma leitura sem link que **existe** e que você conhece. Na dúvida, não ponha.

**Teste rápido que ensina.** Em `check.wrong`, diga por que **cada** opção errada erra, na ordem das opções, com `""` na
certa. É texto simples, sem HTML, e aparece antes do `why` para quem escolheu aquela opção. As erradas são enganos que
alguém cometeria de verdade; a certa não pode ser sempre a mais longa nem ficar sempre na mesma posição. Não cite opção
por letra nem por posição.

**Rode o código.** Todo trecho com resultado prometido (saída, erro, tamanho, plano de consulta) é executado antes de
gravar, se a ferramenta existir aqui. O que não deu para rodar, diga no fim, para a pessoa saber.

Refaça toda conta dos exemplos antes de gravar, e some o tempo de leitura em `minutes` (170 palavras por minuto). Nos `check`,
`q`, `options` e `why` são texto puro: sem crase, asterisco ou HTML.

### Figuras além dos nós

Quando a ideia do passo é **tempo** (o que acontece em paralelo e em que ordem) ou **número** (distribuição,
comparação, curva), os nós não mostram: use uma figura. Um passo pode ter só a figura, ou a figura numa parte do palco
(`box`) e nós no resto. Use em 3 a 5 passos por aula (também em aulas de código: tempo de execução, memória, contagens), onde ela ensina mais que caixas e setas. Tons das figuras:
`accent`, `ok`, `warn`, `danger`, `violet`, `ink`. Elementos com a mesma chave (`id`, ou o rótulo) entre passos
seguidos deslizam e mudam de tamanho; dê `id` aos itens que continuam de um passo para o outro.

- **Linha do tempo** (`timeline`): faixas horizontais (transações, nós, serviços) e o tempo da esquerda para a direita.
  Para anomalias de isolamento, timeouts, relógios, leases, 2PC, mensagens duplicadas.
  ```json
  "timeline": { "span": [0, 10], "axis": "tempo", "ticks": [{ "at": 5, "label": "5 s" }],
    "lanes": [{ "id": "t1", "label": "Coordenador 1", "sub": "opcional" }, { "id": "db", "label": "Banco" }],
    "items": [
      { "type": "bar", "lane": "t1", "from": 1, "to": 4, "label": "FOR UPDATE … COMMIT", "tone": "accent", "style": "dashed | fail | faint" },
      { "type": "msg", "from": "t1", "to": "db", "at": 1.4, "end": 1.9, "label": "lê 10", "tone": "violet" },
      { "type": "dot", "lane": "db", "at": 5, "label": "11", "below": true },
      { "type": "mark", "at": 6, "label": "COMMIT", "tone": "ok" } ] }
  ```
  Até 7 faixas (3 ou 4 é o ideal). Mantenha o mesmo `span` entre passos. `msg` vai entre faixas diferentes; uma
  mensagem perdida usa `"style": "fail"`. Deixe pelo menos ~1,5 unidade de tempo entre rótulos na mesma altura.
- **Gráfico** (`chart`): `"type": "bars"` com `bars: [{ "label", "value", "tone", "note" }]` (histograma: `"gap": 0`
  e `"values": false`), ou `"type": "line"` com `series: [{ "id", "label", "tone", "points": [[x, y], …], "dots": true }]`
  e `xticks`. Comuns: `title`, `x`, `y` (rótulos dos eixos), `unit` (`"ms"`, `"%"`…), `min`, `max`,
  `refs: [{ "value", "label", "tone", "below": true, "at": "left" }]` (linha horizontal: meta, limite) e
  `marks: [{ "at", "label", "tone", "row" }]` (linha vertical: p50, p99; em barras, `at` é o índice da barra, pode ser
  fracionário; `row` 0, 1, 2 empilha rótulos próximos). Números ilustrativos: diga “(ilustrativo)” no título.
- **Células** (`cells`): uma fileira de caixinhas, para log, offsets, partições, faixas de chave.
  ```json
  "cells": { "log": { "x": 380, "y": 200, "cw": 96, "ch": 46, "index": 41, "label": "Log de mudanças",
    "items": [{ "t": "nota 7", "sub": "→ A", "tone": "violet" }, { "t": "", "empty": true }],
    "pointers": [{ "id": "busca", "at": 3, "label": "busca", "tone": "ok", "side": "above" }] } }
  ```
  `x`, `y` é o centro da fileira; a largura é `itens × cw + vãos`, e precisa caber nos 760. `index` numera as células
  (offsets). Um ponteiro que muda de `at` entre passos anda pela fileira. `hot: true` e `dim: true` também valem.
- **Áreas** (`zones`): retângulos atrás dos nós, para fronteiras (camadas do hexágono, contexto delimitado, agregado,
  região de rede, sistema no C4). `{ "x", "y", "w", "h", "label", "tone", "style": "dashed", "labelAt": "bottom" }`,
  com centro e tamanho no palco, inteira dentro dele. Deixe ~25 de folga acima do nó mais alto para o rótulo.
- **`box`** (em `timeline` e `chart`): `{ "x", "y", "w", "h" }` (centro e tamanho) para ocupar só parte do palco;
  sem `box`, a figura usa o palco inteiro.
