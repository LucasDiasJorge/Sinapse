# Catálogo de componentes

Cada linha: **o que é → classes → exemplo pronto**. Os exemplos (`components/*.html`) são o few-shot: **copie o markup, troque o conteúdo**, não invente estrutura nova.
Veja todos renderizados em `showcase.html` (`node scripts/serve.ts` → `/showcase.html`, com `?only=<seção>` e `?theme=light`).

## Casca do app (`templates/app-shell.html`)
| Peça | Classes / ids | Notas |
|---|---|---|
| Grade da tela | `.layout#layout` | `grid: [barra lateral] [tela]` × `[35px] [1fr]`; `.is-collapsed` recolhe a barra (ela vira gaveta de vidro ao encostar na borda: `.is-peek`) |
| Barra de título | `.titlebar > .tb-left .tb-center .tb-right` | `.menubar-item`, `.tb-btn` (26×24), `.command-center#open-palette` (busca Ctrl+K), `#toggle-sidebar.is-on` |
| Barra lateral | `.sidebar > .quick-add + nav.nav + .side-bottom` | item: `a[data-route]` com `.nav-icon .nav-label` e `<em>` (contador); atual = `.is-on` (pílula à esquerda). Rodapé fixo: `.side-bottom` |
| Grupo "Mais" | `details.nav-more > summary.nav-button + .nav-more-list > a` | telas de uso eventual; o `createRouter` abre o grupo quando a tela atual está nele |
| Pé de ícones | `nav.nav.nav-icons` | ferramentas só com o ícone; o `.nav-label` continua no markup (leitor de tela) e o nome vai no `title` |
| Tela | `main.view#view` | rola sozinha; é um *container*; dentro dela sempre `.page` |
| Roteador | `createRouter(view, rotas)` | hash (`#/painel`, `#/aula/:id`), marca `.is-on` no nav |

## Página
| Peça | Classes | Exemplo |
|---|---|---|
| Página | `.page` (+ `.page-wide` 1500 / `.page-narrow` 920) | `01-page-head` |
| Cabeçalho | `.page-head > .grow(h1 + p.muted) + .row(ações)` | `01` |
| Seção | `.section-title`, `.lead` | `01` |
| Painel | `.panel` > `.panel-head(h2 + .small.muted)` | `03`, `04` |
| Destaque | `.hero(.no-media) > .hero-body > .hero-kicker .hero-title .progress` | `04` |
| KPI | `.wk-kpis > .wk-kpi(.is-up/.is-down) > .wk-kpi-label .wk-kpi-value .wk-kpi-sub` | `04` |
| Colunas | `.wk-cols` (auto-fit 340 px) | `04` |
| Aviso em linha | `.callout` (+ `-info` `-ok` `-danger`) | `04` |
| Lista de dados | `dl.ws-status` (rótulo/valor) | `04` |
| Cartão de estado | `.state-card` + `.state-dot(.is-ok/.is-warn/.is-danger)` + `.meter > span` | `04` |

## Controles
| Peça | Classes | Exemplo |
|---|---|---|
| Botão | `.btn` `.btn-primary` `.btn-ghost` `.btn-danger` `.btn-sm` `.is-on` | `02` |
| Ícone-botão | `.icon-btn` (+ `.is-star/.is-done/.is-discard` + `.is-on`) | `02` |
| Segmentado | `.segmented > button.is-on` | `02`, `06` |
| Pílulas | `.pills > .pill(.is-on) > em` | `02`, `06` |
| Chip / selo | `.chip` `.chip-cat style="--cat:#…"` `.chip-filter` · `.badge` `.badge-doing/-done/-danger/-accent` · `.count-badge` | `02` |
| Progresso | `.progress > span[style=width:%]` | `02` |
| Carregando | `.spinner` | `02` |
| Tecla | `kbd` | `02` |
| Campo | `.field > label + input/select/textarea (+ p.small.faint)` · `.field-grid` | `03` |
| Opções | `.check` (checkbox/radio) · `.chip-input` · `input[type=color]` · `input[type=range]` | `03` |
| Menu | `details.menu > summary.btn + .menu-list > .menu-item(.is-danger) + .menu-sep` | `07` |
| Opção grande | `.perf-options > label.perf-option(.is-on)` · `.option-grid > .option-tile` | `07` |

## Conteúdo em lista
| Peça | Classes | Exemplo |
|---|---|---|
| Grade de cartões | `.cards` (+ `.cards-list` para virar lista) | `05` |
| Cartão | `.card(.is-done/.is-selected/.is-discarded)[style=--cat] > .card-body(.card-top .card-title .card-meta .chips .progress) .card-actions` | `05` |
| Linha compacta | `.mini-list > .mini > .mini-type + .grow(.mini-title .mini-meta) + .mini-actions` | `05` |
| Sugestão + linhas | `.tired > .tired-hero(.tired-hero-icon/-text/-actions) + .tired-list > .tired-row(.tired-row-icon/-text/-min)` | `10` |
| Trilha | `.cs-goal(.cs-goal-text + btn + details.cs-goal-list > ol > li.is-done/.is-next)` | `10` |
| Números do topo | `.p-stats > .p-stat(.p-stat-icon + b + small)` | `10` |
| Pergunta e trechos | `.kn-ask` + `.kn-group > .kn-hit > b + .kn-passage(mark)` | `11` |
| Comparar com a meta | `.kn-areas > .kn-area(.is-behind) > .kn-bars > .kn-bar.is-you/.is-goal > i[style=width:%]` + `.kn-advice` | `11` |
| Linha de leitura | `.st-groups > div > h2 + .st-list > a.st-row(.st-row-icon .st-row-text .st-row-go)` | `05` |
| Continuar | `a.st-continue(.st-continue-kicker/-title/-meta)` | `05` |
| Estado vazio | `.empty > .empty-icon h3 p.muted .row.center` | `05` |
| Tabela | `.table-wrap > table.table` (`.num` à direita) | `08` |
| Gráfico de barras | `.wk-chart > .wk-day(.is-today) > .wk-bar > i[style=height:%]` | `04` |
| Grade de contribuições | `.ghb > .ghb-grid > i.ghb-cell[data-l=0..4]` | `04` |

## Navegação interna e filtros (`06`)
`.st-tabs-row > nav.st-tabs > a(.is-on)` + `.st-search` (telas irmãs) · `.p-box > .p-tabs > button.p-tab(.is-on) > em` + `.p-pane` (abas dentro de uma caixa) · `.toolbar(.toolbar-row)` sticky · `.active-filters > .chip-filter` · `.filters-panel` · `.bulk-bar`.

## Sobreposições (`07`) — prefira as funções do JS
| Função | Faz |
|---|---|
| `toast(msg, { type:'ok'\|'error'\|'info', action:{label,onClick}, timeout })` | aviso no canto inferior direito, some sozinho (`timeout:0` = fica) |
| `confirmDialog(msg, { title, okLabel, danger })` → `Promise<boolean>` | confirmar |
| `promptDialog({ title, label, value, placeholder, multiline, hint })` → `Promise<string\|null>` | pedir texto |
| `openDialog({ title, body, actions:[{label,value,primary,danger,collect}], wide, onOpen })` | diálogo livre; `body` é `html```; resolve com o `value`/`collect(dialog)` |
| `openPalette({ commands:[{label,icon,hint,sub,keywords,group,run}] })` | paleta Ctrl+K (filtra sem acento); `sub` é a 2ª linha, `keywords` acha sem aparecer |
| `.popover`, `.selection-bar` | contêineres de vidro para popover/barra flutuante (posicione com `position:fixed`) |

## Curso (`09` e `templates/lesson.html`)
`.cs-home` → `.cs-overview(.cs-overview-text + a.cs-resume)` → `.cs-areas > a.cs-area[style=--tone]` → `.cs-topic > h2 + .cs-cards > a.cs-card(.is-doing/.is-done)`.
Tela da aula: `mountLesson(view, lesson)` (em `assets/lesson.js`) monta `.cs-lesson` com `.cs-top`, `.cs-strip` (passos), `.cs-main > .cs-text + .cs-stage(.cs-svg-host .cs-legend .cs-metrics)`, `.cs-foot`. Dentro do texto: `.cs-chapter`, `.cs-goals`, `.cs-callout.kind-(insight|dica|alerta|proxima)`, `.cs-changes`, `.cs-check`, `.cs-body ul.takeaways`, `table.compare`, `.term`.
Detalhes do formato da cena e da aula: `reference/scene-and-lessons.md`.

## Como criar um componente novo (só se nenhum acima servir)
1. Procure o parecido em `components/` e parta dele — mesmo vocabulário de classes (`.nome`, `.nome-parte`, `.is-estado`).
2. Só tokens (`var(--…)`); raios e espaços da escala; ambos os temas e as duas fontes.
3. Estado sempre por classe `.is-*` (nunca estilo inline, exceto variável de dado: `--tone`, `--cat`, `width:%`, `height:%`).
4. Escreva o CSS num bloco `/* ---------- nome ---------- */` com um comentário de uma linha dizendo *por que* é assim.
5. Rode `node scripts/check-ui.ts <arquivo>` e fotografe nos dois temas.
