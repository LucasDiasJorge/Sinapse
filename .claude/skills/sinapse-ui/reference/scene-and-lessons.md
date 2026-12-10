# Cena animada e aulas

A parte mais característica da Sinapse: **um diagrama que se transforma de passo em passo**. Serve para explicar qualquer sistema (arquitetura, fluxo de dados, ciclo de vida, antes/depois) — não só aulas.

## Usar a cena sozinha (sem aula)
```js
import { createScene } from './sinapse/sinapse.js';
const stage = createScene(document.querySelector('.cs-svg-host'), { motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, label: 'Diagrama: fila entre API e trabalhador' });
stage.update(cenaDoPasso1, { instant: true });   // 1º desenho sem animar
stage.update(cenaDoPasso2);                       // nós com o mesmo id deslizam; novos aparecem; os que somem desaparecem
stage.destroy();                                  // ao sair da tela
```
HTML do palco: `<div class="cs-stage"><div class="cs-svg-host"></div><div class="cs-legend">…</div><div class="cs-metrics">…</div></div>` (o `.cs-svg-host` tem a folha pontilhada de fundo).

## Formato da cena
O palco tem **760 × 400** (desenhado num viewBox 900 × 420). `x` e `y` são o **centro** do nó (132 × 54; cresce com o texto até ~224 de largura, porque a OpenDyslexic é larga).

- **Espaço**: colunas ≥ **190** de distância em x; linhas ≥ **100** em y. Nó inteiro dentro do palco (x entre ~80 e ~680, y entre ~40 e ~360). **Até ~7 nós por passo.**
- **Ids estáveis entre passos**: mesmo id = o nó desliza para a nova posição; id novo = entra; id ausente = sai. Mude `tone`, `badge`, `load`, `down` para contar a história.
- **Nó**: `{ kind, x, y, label (≤ ~18 letras), sub (≤ ~24), tone, badge (≤ ~20), load (0–1), down: true, dim: true, hot: true, w, h }`
  - `kind`: `user phone server db cache queue lb worker service cdn table index box mail disk`
  - `tone`: `accent ok warn danger violet`
  - `load` desenha uma barra no pé do nó (verde < 0,7 · laranja ≥ 0,7 · vermelho ≥ 0,9); `down` risca com X e tracejado vermelho; `hot` pulsa em vermelho (sobrecarga); `dim` apaga (38%).
- **Ligação** (chave = id): `{ from, to, label (≤ ~22), style: 'dashed'|'fail'|'faint', bend }` — `bend` (número, + = para a direita de quem vai de `from` a `to`) curva a linha para não cruzar um nó.
- **Fluxo** (pontinhos andando numa ligação): `{ link, back: true, tone, n (1–12), dur (s) }`. Tons: `accent` pedido · `ok` resposta · `warn` lento/desatualizado · `danger` erro · `violet` mensagem/cópia. Muitos pontos + `dur` curto = muito tráfego; um ponto + `dur` longo = lento.

```js
const cena = {
  nodes: {
    u:   { kind: 'user',   x: 90,  y: 200, label: 'Compradores' },
    api: { kind: 'server', x: 330, y: 200, label: 'API', sub: 'só grava', tone: 'ok', badge: '80 ms' },
    q:   { kind: 'queue',  x: 600, y: 120, label: 'Fila', sub: '12 tarefas', tone: 'violet' },
    w:   { kind: 'worker', x: 600, y: 290, label: 'Trabalhador', load: 0.45 },
  },
  links: { a: { from: 'u', to: 'api', label: 'pedido' }, b: { from: 'api', to: 'q', label: 'enfileira' }, c: { from: 'q', to: 'w' } },
  flows: [{ link: 'a', n: 4, dur: 1.2 }, { link: 'a', n: 4, dur: 1.2, back: true, tone: 'ok' }, { link: 'b', n: 3, tone: 'violet' }],
};
```
Dica de composição: conte uma história — **um sistema concreto** (loja, entrega, nota fiscal), cada passo muda **uma** coisa visível.

## Figuras além dos nós
Quando a ideia é **ordem no tempo** ou **número**, caixas e setas não mostram: use uma figura, sozinha ou com nós no resto do palco.
Elementos com o mesmo `id` (ou rótulo) deslizam de um passo para o outro. Tons: os dos nós, mais `ink`. Tipos: `Timeline`, `Chart`, `CellRow`, `Zone`.

- **Linha do tempo**: `timeline: { span: [0, 10], axis, ticks: [{ at, label }], lanes: [{ id, label, sub }], items: [...] }` (3 ou 4 faixas; mesmo `span` entre passos). Itens:
  `{ type: 'bar', lane, from, to, label, tone, style: 'dashed'|'fail'|'faint' }` · `{ type: 'msg', from: faixa, to: faixa, at, end, label }` (perdida: `style: 'fail'`) · `{ type: 'dot', lane, at, label, below }` · `{ type: 'mark', at, label }`.
- **Gráfico**: `chart: { type: 'bars', bars: [{ label, value, tone, note }] }` ou `{ type: 'line', series: [{ id, label, tone, points: [[x, y]], dots }] }`. Comuns: `title` (diga “(ilustrativo)”), `x`, `y`, `unit`, `min`, `max`, `refs` (linha horizontal: meta), `marks` (linha vertical: p99).
- **Células**: `cells: { log: { x, y, cw, ch, index, label, items: [{ t, sub, tone, dim, hot, empty }], pointers: [{ id, at, label, side: 'above' }] } }` — log, partições; o ponteiro que muda de `at` anda.
- **Áreas**: `zones: { id: { x, y, w, h, label, tone, style: 'dashed' } }` — retângulo atrás dos nós (camada, rede, contexto).
- `box: { x, y, w, h }` em `timeline`/`chart` ocupa só parte do palco.

## Montar uma aula inteira
```js
import { mountLesson } from './sinapse/lesson.js';
const off = mountLesson(view, lesson, { backHref: '#/estudar', backLabel: 'Arquitetura', area: { icon: '🏛', color: '#bf5af2' }, start: 0, nextHref: '#/aula/proxima', nextLabel: 'Próxima aula: Sagas', onStep: (i, maisLonge) => salvarProgresso(i) });
// off() desmonta (remove listeners e o SVG)
```
`mountLesson` desenha o cabeçalho, a faixa de passos (cor por capítulo), texto + callouts + "o que mudou" + teste rápido, o palco, a legenda dos fluxos usados, as métricas com seta ↑/↓ e o rodapé com "Próximo". Teclado: ← → Home End. O HTML dos textos passa por uma **lista fechada de tags** (`cleanHtml`).

## Formato da aula (JSON) — exemplo completo em `templates/lesson-sample.json`
```json
{
  "id": "filas", "title": "Filas: responder agora, trabalhar depois",
  "summary": "Uma ou duas frases: o que a pessoa vai entender.",
  "minutes": 13, "level": "iniciante|intermediario|avancado",
  "area": "arquitetura", "topic": "Mensageria & Eventos", "order": 30,
  "metrics": [ { "key": "resposta", "label": "Resposta ao comprador", "unit": "ms", "better": "low" } ],
  "goals":   [ { "text": "Como a fila absorve picos", "step": 3 } ],
  "steps": [ {
    "short": "Fila", "chapter": "contexto|problema|tecnica|solucao|tradeoff|insight|recap",
    "title": "Uma fila no meio",
    "body": ["parágrafo com <b>HTML</b> simples", "<pre><code>código</code></pre>"],
    "callout": { "kind": "insight|dica|alerta|proxima", "text": "frase curta" },
    "changes": ["+ entrou", "~ mudou", "− saiu"],
    "metrics": { "resposta": 80 },
    "check": { "q": "pergunta", "options": ["a","b","c"], "answer": 1, "why": "por que" },
    "scene": { "nodes": {}, "links": {}, "flows": [] }
  } ]
}
```
- 7–11 passos (5–7 se o material é curto); o último é `recap` e **tem** `check`. Texto: ≤ 3 parágrafos de ≤ 80 palavras. HTML permitido: `b i code span.term ul ol li pre>code table.compare` (+ `ul.takeaways` no resumo).
- `metrics` (2–4) mostram valores que **mudam coerentemente** entre passos (ilustrativos, não "dados do material"). `unit`: `ms`, `%`, `/s`, `""` ou palavra curta; `better`: `low`/`high`/ausente.
- Para **gerar aulas a partir de um estudo da biblioteca** da Sinapse existe a skill `criar-aula` (ela usa este mesmo formato e tem o verificador de aulas). Esta skill cuida de **como a aula é desenhada na tela**.

## Capítulos e cores
contexto = areia (`--t-sand`) · problema = vermelho · técnica = azul (destaque) · solução = verde · trade-off = âmbar · insight = violeta · resumo = cinza (`--t-ink`). A cor de cada **área** do curso entra pela variável `--tone` no elemento (`style="--tone:#bf5af2"`).
