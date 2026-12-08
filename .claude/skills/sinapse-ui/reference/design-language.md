# Linguagem visual da Sinapse

A Sinapse é um app de estudo para uma pessoa só, usado por horas, muitas vezes cansada. O visual segue de uma ideia: **calma que ajuda a ler**.
Nada compete com o conteúdo. Uma cor de destaque, neutros sem matiz, ícones de linha, movimento curto e raro.

Três heranças, nesta ordem de peso:

1. **macOS** — neutros sem matiz, painéis agrupados, anel de foco translúcido, controle segmentado, menus com item em destaque, cores de estado da Apple.
2. **Windows 11 (Fluent / WinUI)** — barra de título de 35 px com busca no meio (como o VS Code), barra lateral NavigationView (itens de 36 px, pílula de destaque à esquerda do item atual), botão de destaque, fundo translúcido (Mica) opcional, cartões de rodapé.
3. **Acessibilidade para dislexia** — fonte **OpenDyslexic** por padrão, sem caixa-alta em palavras inteiras, contraste ≥ 4,5:1 no texto de destaque, linhas curtas.

## Tokens (todos em `assets/sinapse.css`; nunca invente cor, sempre use `var(--…)`)

### Superfícies (4 degraus de elevação)
| Token | Escuro | Claro | Uso |
|---|---|---|---|
| `--bg` | `#1c1c1e` | `#f5f5f7` | fundo da tela |
| `--bg-side` | `#252527` | `#eaeaed` | barra lateral e barra de título |
| `--bg-elev` | `#262628` | `#ffffff` | painéis, cartões, diálogos (um tom acima do fundo) |
| `--bg-elev-2` | `#313134` | `#ececef` | campos, blocos de código, trilhos |
| `--bg-hover` | branco 7% | preto 5% | fundo ao passar o mouse |
| `--glass` | `rgba(42,42,46,.9)` | `rgba(251,251,253,.9)` | só coisas flutuantes (menu, paleta, popover) |

Bordas: `--border` (8%, quase invisível) e `--border-strong` (16%). Painéis têm 1 px de `--border`; no tema escuro os campos **não têm borda** (`--field-border: transparent`), no claro têm.

### Texto
`--text` (principal) · `--text-dim` (secundário, rótulos, subtítulos) · `--text-faint` (meta, dicas, desabilitado). Três níveis bastam; não crie um quarto.

### Destaque — UMA cor
`--accent` (preenchimento: botão primário, item escolhido) · `--accent-strong` (preenchimento ao passar o mouse) · `--accent-ink` (a cor quando é **texto** sobre o fundo; já tem contraste 4,5:1) · `--accent-2` (tom complementar, usado no degradê do fundo) · `--on-accent` (texto sobre o preenchimento) · `--accent-soft` (22% — fundo de item escolhido, chip de filtro).
O usuário troca a cor com `applyAccent('#rrggbb')`; o JS recalcula os 5 tokens para os dois temas. **Por isso nunca escreva `#0078d4` no CSS** — use os tokens.
Regra de uso: `--accent` preenche; `--accent-ink` escreve. Link, kicker, termo técnico e número de destaque usam `--accent-ink`.

### Estados (cores de sistema da Apple, cada uma com tom suave)
`--ok`/`--ok-soft` verde (estudado, sucesso, melhorou) · `--warn`/`--warn-soft` laranja (em andamento, atenção, ritmo caiu) · `--danger`/`--danger-soft` vermelho (erro, descartar, piorou) · `--star` amarelo (importante). Estado é **sempre** cor + ícone/texto (nunca só cor).
Vermelho é raro: queda de ritmo é laranja; vermelho é para erro real e ação destrutiva.

### Controles
`--control` / `--control-hover` / `--control-border` / `--control-shadow` (botões); `--chip` (fundo de chip, trilho de progresso, segmentos).

### Forma
| Raio | Onde |
|---|---|
| 4 px | itens da barra lateral, botão de destaque do Windows, itens de menu da barra de título |
| 5–7 px (`--radius-sm` = 7) | botões, campos, itens de menu, segmentos |
| 8–10 px (`--radius` = 10) | cartões pequenos, KPI, blocos de código, opções |
| 12 px | painéis, cartões, filtros, toast |
| 14 px | diálogo, paleta, cartões de destaque, palco do diagrama |
| 999 px | chips, pílulas, abas de capítulo, barra de progresso |

Sombra: só `--shadow` em coisas flutuantes. Cartões não têm sombra no escuro (`--shadow-card: none`) e uma sombra de 1 px no claro.

### Espaço
Escala em múltiplos de 2: **4, 6, 8, 10, 12, 14, 16, 18, 24, 26, 32**. Espaço entre irmãos: 8 (controles), 12–14 (cartões), 16 (painéis). Página: `padding: 26px 32px 60px`. Painel: `14px 16px`. Linha de lista: `7–9px`.

### Tipografia
- Família: `var(--font)` = **OpenDyslexic** → Segoe UI Symbol/system. Código: `var(--mono)`. `font-size-adjust: 0.5` iguala a altura-x à da fonte do sistema (a OpenDyslexic é maior): **não** reduza tamanhos "porque a fonte é grande".
- Base **14 px / 1.5**. Escala: 11,5–12 (meta, selos) · 12,5 (`.small`, rótulos, botão pequeno) · 13 (menus, tabelas) · 14 (corpo) · 14,5 (título de cartão) · 15 (`<h2>` de painel) · 16 (`.lead`, título de diálogo) · 18–20 (destaque, título de aula) · 21–24 (`<h1>`).
- Pesos: 400 corpo · 600 rótulos e kicker · **700 títulos** (a OpenDyslexic só tem Regular e Bold: 500 vira 400, 600 vira 700).
- `letter-spacing: -0.01em` só em títulos grandes (≥ 18 px). Números que mudam: `font-variant-numeric: tabular-nums`.
- **Sem caixa-alta** em palavras inteiras (perde o contorno, difícil com dislexia). Única exceção: o rótulo de capítulo das aulas (`.cs-chapter`, 1–2 palavras) e títulos `h3` de seções de aula.
- Medida de leitura: textos longos em `72ch`, nunca largura total.

### Ícones
- Linha, 24×24, `stroke: currentColor`, `stroke-width: 1.7`, pontas redondas (`.icon`). 16 px na barra lateral/título, 18 px no resto. Use `icon('nome')` do `sinapse.js` (≈ 45 nomes: home, book, library, note, bolt, graph, map, calendar, folder, plus, search, settings, sync, sound, globe, back, forward, chevron, check, star, trash, sparkle, close, sidebar, link, play, pause, sun, moon, filter, grid, list, copy, edit, download, upload, info, alert, clock, user, more).
- Emoji é aceito como **ícone de conteúdo** (tipo do estudo, área, categoria) porque dá reconhecimento rápido, mas `font-variant-emoji: text` os deixa monocromáticos, na cor do texto. Nunca emoji como único rótulo de uma ação sem `title`/`aria-label`.
- Ícone sempre herda a cor; não pinte ícone com cor fixa.

## Tema, fonte, fundo
- `<html data-theme="dark|light">` (+ `data-tone="sepia"` para a **sépia**, que é o claro em bege amarelado) · `data-font="opendyslexic|atkinson|lexend|literata|system"` · `data-backdrop="mica"` (opcional).
- **Sépia**: o meio-termo entre claro e escuro (fundo `#f2e8d0`, texto `#3f3122`, marrom nas bordas e sombras). Não é um tema à parte: reaproveita tudo do claro e só troca os tokens em `:root[data-theme='light'][data-tone='sepia']`. Componente novo que usa só `var(--token)` já funciona nela; se precisar de ajuste por tema, escreva `:root[data-theme='light']` e, se for diferente na sépia, `[data-tone='sepia']`.
- **Fontes**: OpenDyslexic (padrão, a única com `font-size-adjust: 0.5`), **Atkinson Hyperlegible** (letras bem distintas, baixa visão), **Lexend** (espaçamento para leitura fluente), **Literata** (serifada, para textos longos; combina com a sépia) e a do sistema. Todas em `assets/fonts/`, subconjunto latino (acentos do português).
- `assets/theme-boot.js` no `<head>` aplica tudo antes do primeiro quadro (sem piscar). `sinapse.js`: `applyTheme`, `applyFont`, `applyAccent`, `applyBackdrop`, `initAppearance`.
- **Todo componente novo precisa ficar bom nos três temas (escuro, claro, sépia) e com as fontes largas e as normais.** Teste com `?theme=light`, `?theme=sepia` e `?font=system` (e `atkinson`, `lexend`, `literata`) (o `theme-boot.js` lê esses parâmetros).
- `--win-accent` é o preenchimento no estilo Windows: tom *claro* do destaque no escuro (texto preto), tom *escuro* no claro (texto branco). Usado no botão "Adicionar" e na pílula do item atual.

## Movimento
- Curto e funcional: 0,08–0,18 s em hover/toggle; 0,32 s fade de nós; 0,52 s deslize do diagrama; toast entra em 0,18 s com 8 px de subida. Nada de bounce, parallax ou loop decorativo.
- Loops só para estado real: spinner (carregando), `.cs-hot-ring` (sobrecarga), pontinhos de fluxo.
- `prefers-reduced-motion` já zera as transições no `sinapse.css`; o diagrama passa a mostrar setas no lugar dos pontinhos (`createScene({ motion:false })`).
- Cartões clicáveis do curso sobem 1 px (`translateY(-1px)`) e ganham borda na cor da área. É o único "movimento de hover" de cartão.

## Superfícies de vidro
`backdrop-filter: blur(24–30px) saturate(1.4–1.6)` com fundo `color-mix(in srgb, var(--bg-elev) 88%, transparent)` — **somente** em menu, toast, popover, paleta, barra de seleção, gaveta da barra lateral recolhida. Nunca em cartão ou painel da página (custa desempenho e polui).

## Densidade e responsividade
- A tela (`.view`) é um **container** (`container: view / inline-size`): use `@container view (max-width: …)`, não `@media`, para layout de conteúdo. `@media` só para a casca (barra lateral some < 760 px; menus da barra de título somem < 860 px).
- Grades: `repeat(auto-fill, minmax(290px, 1fr))` (cartões), `repeat(auto-fit, minmax(160px, 1fr))` (campos), `minmax(150px, 1fr)` (KPI). Deixe quebrar sozinha; evite breakpoints por coluna.
- Título nunca encolhe até sumir: os botões do cabeçalho é que descem de linha.
- Com fonte larga (OpenDyslexic) textos crescem ~15%: use `min-width: 0`, `overflow: hidden; text-overflow: ellipsis` e `-webkit-line-clamp` (títulos: 2 linhas em cartão, 1 em lista).

## Acessibilidade (obrigatório)
- Foco visível: `:focus-visible` (anel de 3 px do destaque a 55%); campos mostram o anel de `:focus`. **Nunca** `outline: none` sem substituto.
- `<html lang="pt-BR">`; um `<h1>` por tela; `aria-label` em todo botão só com ícone; `aria-live="polite"` no container de toasts e no texto do passo da aula; `aria-current`/`aria-pressed` onde há estado.
- Contraste: texto normal ≥ 4,5:1 (por isso `--accent-ink` existe), e **estado nunca só por cor**.
- Alvos de toque: ícone-botão 28 px no desktop; em `hover: none` as ações de cartão ficam sempre visíveis.
- Teclado: tudo operável; Esc fecha overlay; Enter confirma o botão primário do diálogo; ← → navegam passos; Ctrl+K busca; Ctrl+\ recolhe a barra lateral.

## O que evitar (já decidido, não reabra)
- ❌ Gradientes decorativos (o único gradiente é o do "continuar" `.st-continue/.cs-resume`, 135°, destaque 20% → `--bg-elev`, e o fundo Mica opcional).
- ❌ Sombras grandes em cartões, bordas grossas, cantos > 14 px (exceto círculos e pílulas).
- ❌ Cor fixa em CSS/JS, segunda cor de destaque, arco-íris em gráfico.
- ❌ Caixa-alta, negrito em parágrafo inteiro, texto < 11,5 px.
- ❌ Animação de entrada em tudo; skeleton cintilante (use `.spinner` ou texto "Carregando…").
- ❌ Modal para informação passageira (use toast), toast para decisão (use diálogo).
- ❌ Dois botões primários na mesma área; botão "OK" em diálogo destrutivo.
- ❌ Biblioteca de UI externa por cima (o kit já cobre); framework de ícones (use `icon()`).
