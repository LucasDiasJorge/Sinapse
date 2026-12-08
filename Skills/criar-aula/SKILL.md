---
name: criar-aula
description: Cria uma aula interativa da Sinapse (passos com diagrama animado, como um curso de system design) a partir de um estudo da biblioteca. Use quando pedirem para criar, gerar ou refazer uma aula de um estudo, artigo, vídeo ou livro da Sinapse, ou com /criar-aula <id do estudo> [foco].
argument-hint: <id do estudo, ex. itm_mwfcjgv79ba58eb9> [foco: capítulo ou parte] [--refazer]
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(node tools/estudoteca/scripts/aula-conteudo.mjs:*), Bash(node tools/estudoteca/scripts/check-aulas.mjs:*)
model: sonnet
---

# Criar uma aula da Sinapse

Uma aula é um arquivo JSON em `docs/estudoteca/aulas/<área>/<id>.json`. A aba **Estudar** da Sinapse mostra as aulas
agrupadas por área (as trilhas) e, dentro de cada trilha, por tema. Cada aula é uma sequência de passos; em cada passo,
um texto curto à esquerda e, à direita, um diagrama que se transforma de um passo para o outro, com números que mudam.

Pedido: `$ARGUMENTS` — o id do estudo (`itm_…`), às vezes um foco (“capítulo 5”, “só a parte de outbox”) e às vezes
`--refazer` (substituir a aula que já existe desse estudo e desse foco). Sem id, rode o passo 1 com `--lista` e
pergunte qual estudo usar (sem pergunta possível, escolha o primeiro sem aula).

## Passo a passo

1. Prepare o texto: `node tools/estudoteca/scripts/aula-conteudo.mjs <id>`. Ele grava o texto limpo em
   `tools/estudoteca/.cache/aulas/<id>.md` (dados do estudo no topo) e mostra o tamanho e o sumário com números de linha.
2. Antes de ler o texto, veja no topo do .md (só as primeiras ~30 linhas) se já existe aula desse estudo. Existindo,
   sem `--refazer` e sem um foco diferente, pare aqui: diga numa linha qual aula já existe. Com `--refazer`, sobrescreva
   o mesmo arquivo (mesmo id). Não abra outras aulas.
3. Leia o texto. Se passar de ~25 mil caracteres (livros, vídeos longos), não leia tudo: guiado pelo sumário, leia com
   offset/limit só as partes do tema, no máximo ~25 mil caracteres no total. Com foco, a parte do foco; sem foco, escolha
   **um** tema central do material (num livro, o capítulo mais importante ou o que as notas da pessoa indicam) e diga
   qual no `summary`. Uma aula cobre uma ideia bem, não o livro todo.
4. Olhe `exemplo.json`, ao lado deste arquivo: uma aula no formato certo, com só 4 dos passos (a sua terá 7 a 11). Siga o
   mesmo nível de cuidado.
5. Escreva a aula em `docs/estudoteca/aulas/<área>/<id>.json` (formato abaixo).
6. Confira: `node tools/estudoteca/scripts/check-aulas.mjs docs/estudoteca/aulas/<área>/<id>.json`. Se apontar erro,
   corrija com Edit só o trecho apontado, sem reescrever o arquivo; no máximo 3 tentativas.
7. Termine com uma linha: o caminho do arquivo, o título e quantos passos. Não mexa em nenhum outro arquivo.

## Como é uma boa aula

- **Português do Brasil**, frases curtas e diretas, com as suas palavras: explique o que o material ensina, sem copiar
  parágrafos dele (traduza a ideia, não o texto). Termos técnicos na primeira vez com `<span class="term">…</span>`.
- **Uma história concreta** que evolui do primeiro ao último passo: um sistema, um time, um código com um problema real
  (uma loja, um app de entregas, uma API de notas fiscais…). Cada passo muda alguma coisa nessa história.
- **Arco**: `contexto` → `problema` → `tecnica`/`solucao` (uma ou mais vezes) → `tradeoff` → `insight` (opcional) →
  `recap`. Entre 7 e 11 passos (5 a 7 se o material for curto ou raso). O último é sempre `recap`.
- **Texto de cada passo**: 1 a 3 parágrafos de até ~80 palavras; um bloco de código, lista ou tabela quando ajudar.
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
  "id": "saga-orquestracao",            // a-z, 0-9 e hífen; único entre todas as aulas; = nome do arquivo
  "title": "Sagas: uma compra, três serviços",
  "summary": "Uma ou duas frases: o que a pessoa vai entender.",
  "minutes": 10,                         // tempo de leitura estimado
  "level": "iniciante",                  // iniciante | intermediario | avancado
  "area": "arquitetura",                 // id da categoria do estudo (o .md mostra); também a pasta
  "topic": "Microsserviços",             // agrupa na trilha: de preferência uma das subcategorias da área (o .md lista)
  "order": 50,                           // ordem na trilha: o próximo múltiplo de 10 depois das aulas da pasta
  "source": { "itemId": "itm_…", "title": "título do estudo", "url": "url do estudo ou vazio" },
  "createdAt": "AAAA-MM-DD",
  "createdBy": "claude-code",
  "metrics": [ { "key": "p95", "label": "Resposta (p95)", "unit": "ms", "better": "low" } ],
  "goals": [ { "text": "O que é uma transação compensatória", "step": 3 } ],
  "steps": [ /* passos, abaixo */ ]
}
```

- `metrics`: 2 a 4. `unit`: `"ms"` (vira segundos acima de 1000), `"%"`, `"/s"`, `""` ou uma palavra curta.
  `better`: `"low"`, `"high"` ou ausente (neutro). A tela mostra seta verde/vermelha quando o valor melhora/piora.
- `goals`: 3 a 5; `step` é o índice (a partir de 0) do passo que explica o objetivo.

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
  "check": { "q": "pergunta", "options": ["a", "b", "c"], "answer": 1, "why": "por que" },  // obrigatório no recap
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
- **Fluxo** (pontinhos andando numa ligação): `{ "link", "back": true (sentido contrário), "tone", "n" (1 a 12), "dur" (s) }`.
  Tons: `accent` pedido, `ok` resposta, `warn` lento/desatualizado, `danger` erro, `violet` mensagem/cópia.
  Muitos pontos e `dur` curto = muito tráfego; um ponto com `dur` longo = lento.
