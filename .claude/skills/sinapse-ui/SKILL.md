---
name: sinapse-ui
description: Projeta e implementa UI e UX no estilo da Sinapse (app de estudo: macOS + Windows 11, tema escuro/claro/sépia, uma cor de destaque, fonte OpenDyslexic (ou Atkinson, Lexend, Literata), diagramas animados). Funciona sozinha, sem o projeto Sinapse: traz CSS, JS, fontes e componentes prontos como exemplo. Use quando pedirem uma tela, componente, dashboard, formulário, lista, diálogo, fluxo ou aula visual "no estilo da Sinapse", ou /sinapse-ui <o que criar>.
argument-hint: <o que criar, ex. "tela de configurações" | "painel com KPIs" | "revisar esta tela"> [pasta de destino]
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(node:*)
---

# UI e UX no estilo Sinapse

Esta skill é **autocontida**: o kit inteiro (CSS, JS, fontes, ícone) e os exemplos estão na pasta dela. Não precisa do projeto
Sinapse nem de nenhuma biblioteca; os scripts pedem **Node 22.18+** (rodam o `.ts` direto, sem instalar nada). `SKILL_DIR` abaixo = a pasta onde está este `SKILL.md`
(normalmente `.claude/skills/sinapse-ui`, ou `~/.claude/skills/sinapse-ui` se instalada para o usuário).

Pedido: `$ARGUMENTS` — o que construir (uma tela, um componente, um fluxo, a revisão de uma UI existente) e, às vezes, a pasta de destino.
Sem pasta, use a do projeto aberto; sem ideia do que construir, pergunte **uma** coisa: qual é a ação principal da tela.

## A identidade em 8 linhas (a lista curta; o detalhe está em `reference/`)
1. **Neutros sem matiz + UMA cor de destaque** (`--accent`); estados em verde/laranja/vermelho de sistema. Nunca cor fixa: só `var(--token)`.
2. **Escuro por padrão, claro e sépia igual de bons.** Três temas (escuro, claro, sépia: o meio-termo bege que cansa menos os olhos) e cinco fontes (OpenDyslexic, Atkinson Hyperlegible, Lexend, Literata e a do sistema), sempre testados.
3. **OpenDyslexic, sem caixa-alta**, 14 px/1.5, títulos em 700, números em `tabular-nums`.
4. **Casca Windows 11**: barra de título 35 px com busca Ctrl+K no meio; barra lateral de 36 px por item com pílula do item atual.
5. **Superfícies macOS**: `.panel`/`.card` um tom acima do fundo, raio 12, borda de 1 px quase invisível, sem sombra no escuro; vidro (blur) só em coisa flutuante.
6. **Ícones de linha** (`icon('nome')`, 24×24, `currentColor`); emoji só como ícone de conteúdo.
7. **Calma**: uma coisa por vez, movimento curto e funcional, ações discretas até o hover, sem decoração.
8. **Estado nunca só por cor; foco sempre visível; tudo por teclado.**

## Passo a passo

1. **Entenda a tarefa.** Qual a ação principal? Quem usa, quando, cansado? Tela nova, componente ou revisão? Qual a stack do destino
   (HTML puro / React / Vue / outra)? Sem stack definida, **HTML + CSS + módulos ES**. Projeto com TypeScript: escreva `.ts`; os tipos do kit (`.d.ts`) já vêm junto.
2. **Leia, nesta ordem** (sempre os dois primeiros; os demais conforme a tarefa):
   - `reference/design-language.md` — tokens, tipografia, espaço, forma, movimento, acessibilidade, o que evitar.
   - `reference/ux-patterns.md` — anatomia da tela, estados (carregando/vazio/erro/sucesso), feedback, formulários, texto pt-BR, checklist.
   - `reference/components.md` — catálogo: qual classe/função usar para cada coisa.
   - `reference/scene-and-lessons.md` — só se for diagrama animado ou aula.
3. **Procure o exemplo mais parecido (few-shot) e parta dele.** Leia o(s) arquivo(s) em `components/` (`01` página · `02` botões/chips ·
   `03` formulários · `04` painel/KPI/gráficos · `05` cartões/listas/vazio · `06` toolbar/filtros/abas · `07` overlays/menus ·
   `08` tabela · `09` curso · `10` sugestão/trilha/números · `11` perguntar e comparar) e as casas completas em `templates/` (`app-shell.html` = app com roteador e 5 telas;
   `lesson.html` = aula). **Copie o markup e troque o conteúdo; não invente estrutura nem classes.** Se nada serve, siga
   "Como criar um componente novo" em `reference/components.md`.
4. **Instale o kit no destino** (uma vez por projeto), a não ser que ele já tenha `sinapse/`:
   ```
   node SKILL_DIR/scripts/scaffold.ts <pasta-destino>              # kit + casca do app (index.html)
   node SKILL_DIR/scripts/scaffold.ts <pasta-destino> --no-template   # só o kit (css, js, fontes, ícone)
   ```
   Isso cria `<destino>/sinapse/` (`sinapse.css`, `components.css`, `sinapse.js`, `lesson.js` e os módulos deles com os tipos `.d.ts`, `theme-boot.js`, `icon.svg`, `fonts/`).
   Em projeto com React/Vue/etc.: importe os dois CSS, mantenha **as mesmas classes** nos componentes e use `sinapse.js` só para
   `toast`/`openDialog`/`openPalette`/`applyTheme`/`createScene` (com tipos: `import type { Scene, Command } from './sinapse/sinapse.js'`); os tokens são variáveis CSS e valem em qualquer stack.
5. **Escreva.** Regras de ouro:
   - Estrutura de `.page > .page-head + conteúdo` dentro de `main.view`; um `<h1>`; um botão primário por área.
   - HTML dinâmico **sempre** com `html```(escapa tudo); `raw()` só para marcação confiável. Nunca `innerHTML` com dado cru.
   - Estilo novo → token (`var(--…)`), escala de raio/espaço (`reference/design-language.md`), classe de estado `.is-*`, CSS num bloco comentado.
     Variável por elemento (`--tone`, `--cat`) e `width/height:%` inline são os únicos estilos inline aceitos.
   - Texto da interface em **português do Brasil**, curto, verbo + objeto, sem caixa-alta (veja `ux-patterns.md §7`).
   - Os 4 estados de todo dado: carregando, vazio (com a ação que resolve), erro (o que fazer), sucesso (com desfazer).
   - `<html lang="pt-BR">`, `theme-boot.js` no `<head>`, `aria-label` em botão só com ícone.
6. **Verifique** (não pule):
   ```
   node SKILL_DIR/scripts/check-ui.ts <arquivos .html/.css/.js/.ts que você escreveu>
   ```
   Corrija os **erros** (variável CSS inexistente, `<img>` sem `alt`, `<html>` sem `lang`) e leia os **avisos** (classe fora do kit,
   cor fixa, caixa-alta, outline removido, botão sem rótulo). Depois **veja a tela renderizada**, nos dois temas:
   ```
   node SKILL_DIR/scripts/serve.ts <pasta> 5173          # em segundo plano; módulos ES não abrem em file://
   chrome --headless=new --hide-scrollbars --virtual-time-budget=7000 --window-size=1400,820 \
          --screenshot=<saida.png> "http://localhost:5173/index.html?theme=light#/painel"
   ```
   (`?theme=light|dark|sepia`, `?font=atkinson|lexend|literata|system` valem para a abertura; no Windows o Chrome fica em `C:\Program Files\Google\Chrome\Application\chrome.exe`,
   ou use o Edge/Playwright se houver.) Abra o PNG e confira: espaçamento, truncamento, contraste, os dois temas, janela estreita (~700 px) e larga.
   Sem navegador disponível, diga que não conseguiu ver a tela e valide só pelo `check-ui` e pela leitura do código.
7. **Entregue** em poucas linhas: arquivos criados/alterados, como abrir (`serve.ts` + URL), decisões que você tomou e qual
   exemplo seguiu. Se mexeu em CSS do kit, diga o quê e por quê (preferível: **não** edite `sinapse.css`/`components.css`; acrescente
   o CSS novo num `<style>` ou arquivo próprio do projeto).

## Modos de uso comuns
- **"Faça a tela X"** → passos 1–7; a maioria das telas é composição de `components/01…11` dentro da casca de `templates/app-shell.html`.
- **"Revise/ajuste esta UI para o estilo Sinapse"** → leia a UI existente, rode `check-ui.ts`, liste divergências (cor fixa, raio fora da escala,
  caixa-alta, falta de estado vazio, foco…), corrija na ordem: tokens → estrutura → estados → texto → acessibilidade; mostre antes/depois.
- **"Quero só um componente"** → entregue o fragmento (HTML + CSS necessário) e diga qual arquivo do kit ele exige.
- **"Explique/mostre o estilo"** → `node SKILL_DIR/scripts/build-showcase.ts` (regenera) e `serve.ts`; abra `/showcase.html`.
- **"Diagrama animado / aula"** → `reference/scene-and-lessons.md`, `assets/lesson.js`, `templates/lesson.html`.
- **Instalar para todos os projetos** → copie a pasta `sinapse-ui` para `~/.claude/skills/` (a skill não depende de nada fora dela).

## Mexer no código do kit (TypeScript)
O navegador não roda `.ts`: a fonte fica em `src/` e o `assets/*.js` é compilado e versionado, para a skill funcionar sem instalar nada.
Só para **mudar** o kit: `npm install` (uma vez) e `npm run build` na pasta da skill (confere os tipos, gera `assets/*.js` + `*.d.ts` e o
`showcase.html`). Nunca edite `assets/*.js`. CSS e HTML não passam pelo build.

## Mapa da pasta
```
SKILL.md                    este arquivo
reference/                  design-language.md · ux-patterns.md · components.md · scene-and-lessons.md
src/                        o runtime em TypeScript: core · sinapse · scene · figures · lesson · theme-boot (edite AQUI)
assets/                     GERADO de src/: *.js + *.d.ts (não edite à mão) · sinapse.css (tokens+base+casca) · components.css · sinapse.js · lesson.js · theme-boot.js · icon.svg · fonts/ (OpenDyslexic, Atkinson Hyperlegible, Lexend, Literata; OFL)
components/                 01…11 *.html — exemplos de marcação (few-shot), cada um com as regras de uso no comentário do topo
templates/                  app-shell.html · lesson.html · lesson-sample.json
scripts/                    scaffold.ts · serve.ts · check-ui.ts · build-showcase.ts
showcase.html               galeria gerada (todos os componentes, tema/fonte/destaque ao vivo)
```
Licenças: as quatro fontes são SIL OFL 1.1 (`assets/fonts/OFL.txt` e `NOTICE.txt`) — podem ser embutidas e redistribuídas com o kit.
