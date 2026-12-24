# Sinapse

**A study workspace for software engineers: save anything you want to learn, and Sinapse organizes it, quizzes you on it and shows how it all connects.**
**Um espaço de estudos para quem programa: salve o que quer aprender e a Sinapse organiza, revisa com você e mostra como tudo se liga.**

<p align="center">
  <img src="docs/screenshots/painel.png" alt="Painel da Sinapse: o que estudar hoje, revisões e a semana" width="49%">
  <img src="docs/screenshots/grafo.png" alt="Grafo de conhecimento: áreas, subcategorias, estudos e projetos ligados" width="49%">
</p>

> Personal project, built and used by [Lucas Dias Jorge](https://github.com/LucasDiasJorge). The interface is in Brazilian Portuguese; the code, the data model and this summary are meant to be read by anyone.
> Projeto pessoal, feito e usado por mim. A interface está em português do Brasil.

## English

**What it is.** A Chrome extension (Manifest V3), a local host, a Windows desktop shell and an Android app that share one study library. You save videos, courses, articles, docs, repositories, papers and book PDFs from the browser; Sinapse classifies each item into one of 16 areas, tracks progress, schedules spaced reviews and keeps everything in plain JSON files that sync through a Git repository you own.

**Highlights**

- **Capture and organize**: one click saves a tab (video transcripts, article text, PDFs); items are classified by area and subcategory with an n-gram classifier, and a work-in-progress limit keeps the "studying" list honest.
- **Study, don't just collect**: distraction-free reader, read-aloud, highlights, notes in Markdown, TL;DR and flashcards through Claude or ChatGPT in a side browser, spaced reviews (3, 7, 21 and 60 days), a weekly review and a "tired day" mode.
- **See the whole picture**: a knowledge graph linking areas, studies and projects, plus a senior-developer roadmap you can tick off.
- **Projects with a score**: import GitHub repositories, read the code and get a 0-100 rating (organization, complexity, security, tests...) that you can track over time.
- **Interactive lessons**: step-by-step lessons with animated diagrams, written with Claude Code (see `.claude/skills`).
- **Voice notes**: wake phrase and speech recognition running on the device.
- **Your data stays yours**: everything lives in `chrome.storage` and in a Git repository you choose; there is no server. The Android app (Kotlin, Jetpack Compose) reads and writes the same repository through the GitHub API.
- **Accessibility**: OpenDyslexic by default, with light, dark and sepia themes and a single accent color.

**How it is built**

| Piece | Stack |
|---|---|
| Extension | Manifest V3, plain JavaScript (ES modules), no build step and no runtime dependencies besides vendored pdf.js, Mermaid and Readability |
| Local host | Node.js native messaging: reads and writes the data folder, runs Git, clones and opens projects in VS Code |
| Desktop app | Chrome app window, installed by PowerShell scripts (shortcuts, icon, native messaging registration) |
| Android | Kotlin, Jetpack Compose, direct sync with GitHub |
| Tests | About 200 tests with Node's built-in runner (`npm test`) and Kotlin unit tests |

About 45k lines of JavaScript, 13k of CSS and 10k of Kotlin, third-party libraries not counted.

**Try it in two minutes, without any account or data repository**

1. Download this repository (Code → Download ZIP) or clone it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension` folder.
3. Generate the sample data (30 made-up studies, 3 projects, notes and a study streak, with dates relative to today): `node scripts/demo-data.mjs`. A copy generated at publication time is in `demo/sinapse-demo.json`, but fresh dates look better.
4. Click the extension icon and then **Abrir a Sinapse**. The *Conectar* screen shows up on first launch: ignore it, open **Configurações** in the left menu, go to **Backup em arquivo → Importar backup**, pick the sample file and choose **Substituir tudo**.

Nothing here is real data: titles point to well-known public material, and notes, progress and projects are invented.

## Português

**O que é.** Uma extensão do Chrome (Manifest V3), um host local, um app de mesa para Windows e um app Android que dividem a mesma biblioteca de estudos. Você salva vídeos, cursos, artigos, documentação, repositórios, papers e PDFs de livros; a Sinapse classifica cada item em uma de 16 áreas, acompanha o progresso, agenda as revisões espaçadas e guarda tudo em arquivos JSON simples, sincronizados por um repositório Git que é seu.

**Para ver funcionando sem ter conta nem repositório de dados:** carregue a pasta `extension` em `chrome://extensions` (Modo do desenvolvedor → Carregar sem compactação), rode `node scripts/demo-data.mjs`, clique no ícone da extensão e em **Abrir a Sinapse**. A tela *Conectar* aparece na primeira vez: ignore-a, abra **Configurações** no menu da esquerda e importe `demo/sinapse-demo.json` em **Backup em arquivo → Importar backup → Substituir tudo**.

**Sobre os dados.** O repositório de dados do autor (`sinapse-dados`) é privado, porque guarda a biblioteca pessoal e PDFs de livros. Quem usar a Sinapse cria o seu: o formato está descrito abaixo, e a extensão e o app Android conectam com o link do repositório e um token.

## Screenshots

| | |
|---|---|
| ![Biblioteca](docs/screenshots/biblioteca.png) **Biblioteca**: busca, filtros, prioridade e progresso | ![Estudo](docs/screenshots/estudo.png) **Estudo**: leitura limpa ao lado das anotações em Markdown |
| ![Grafo](docs/screenshots/grafo.png) **Grafo**: áreas, estudos, projetos e as ligações entre eles | ![Projetos](docs/screenshots/projetos.png) **Projetos**: tarefas, estudos ligados e a nota do código |
| ![Painel claro](docs/screenshots/painel-claro.png) **Tema claro** | ![Revisão da semana](docs/screenshots/semana.png) **Revisão da semana**: foco por dia, concluídos e prioridades |

*Prints tirados com os dados de demonstração (`scripts/demo-screenshots.py` refaz todos).*

## Repositórios relacionados

- `sinapse-dados` (privado): a biblioteca, as aulas e o roadmap do autor.
- `widgets` (privado): widgets de área de trabalho do Windows 11 que mostram a sequência de dias e a próxima aula.
- `fluir` (privado): curso de inglês C1 feito com a mesma base.

---

## Documentação completa (português)

Extensão do Chrome para organizar estudos de computação (antes chamada Estudoteca): salva vídeos, cursos, artigos, documentação, repositórios, papers e PDFs de livros, anota tópicos para pesquisar depois, sugere a área de conhecimento e as subcategorias, e deixa você estudar, anotar e revisar tudo numa tela só. Tem TL;DR com Claude ou ChatGPT, materiais de estudo do Gemini Notebook (flashcards, resumos e vídeos curtos), modo para dias cansados, grafo de conexões, timer de foco, revisões espaçadas, [anotações por voz](#-anotações-por-voz) com um atalho que funciona em qualquer programa ou com a frase [“oi jorge”](#oi-jorge-a-anotação-pela-voz-sem-tecla), nota de prioridade da IA (0 a 10) para cada conteúdo novo, projetos para o GitHub e o [Roadmap Dev Sênior](#-roadmap-dev-sênior), um plano de estudo em grafo. Os dados podem morar no workspace e ir para o Git por um botão: veja [Dados no workspace e Git](#-dados-no-workspace-e-git).

A extensão não tem build nem dependências: é carregar a pasta e usar. Só a ligação com o workspace pede um passo a mais, o host local.

**Código e dados em repositórios separados.** Este repositório (`sinapse`) tem só o código: a extensão, o host local, o app de mesa, o app Android, os scripts, os testes e as skills do Claude Code (`.claude/skills`). Os dados (a biblioteca, as anotações, os projetos, as aulas, os roadmaps e os livros em PDF) ficam no repositório `sinapse-dados`, privado, clonado ao lado deste:

```
Automacao-Ferramentas\
├── sinapse\         ← o código (este repositório)
└── sinapse-dados\   ← o workspace: library\, aulas\, roadmaps\, books\ e books.json, na raiz
```

O host local e os scripts acham os dados pelo `host\config.json` (que o instalador grava), pela variável `SINAPSE_DADOS` ou, sem nada disso, em `..\sinapse-dados` (veja `scripts/paths.mjs`). O app Android sincroniza direto com o `sinapse-dados` no GitHub.

## Instalação

### O jeito rápido: o link e um token

Não precisa de Node, de Git nem de clonar o `sinapse-dados`: a extensão e o app Android falam direto com o GitHub.

1. **Baixe este repositório** (no GitHub, **Code → Download ZIP**, e extraia numa pasta que vai ficar) e, em `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `extension`.
2. A tela **Conectar a Sinapse** abre sozinha: cole o link do seu repositório de dados. Clique em **Criar o token no GitHub ↗**: o formulário de lá já vem com o nome e a permissão (*Contents: Read and write*); falta marcar **Only select repositories**, escolher o repositório de dados e clicar em **Generate token**.
3. Cole o token e clique em **Conectar e trazer os estudos**.

No celular é igual: o link, o token e **Conectar** (veja o [app Android](android/README.md)). O mesmo token serve nos dois, mas um por aparelho deixa revogar um sem afetar o outro. Para trocar o token ou o repositório depois: **Configurações → Workspace e Git**. Um repositório vazio também serve: o primeiro **Sincronizar** leva os seus estudos para ele.

Só com o link, ficam de fora o que precisa do programa local: criar aulas com o Claude Code, clonar e revisar os projetos, a voz neural e a cor do Windows. Para isso, use o instalador abaixo.

### Completo, com o instalador

Clone os dois repositórios lado a lado (`git clone …/sinapse` e `git clone …/sinapse-dados`) e dê dois cliques em **`Instalar Sinapse.cmd`** (na pasta `sinapse`) ou, no PowerShell: `powershell -ExecutionPolicy Bypass -File install.ps1`. Ele faz tudo, em 7 passos, e pode rodar de novo quando quiser (o que já está pronto só é conferido):

1. **Dependências:** confere o Chrome, o Node.js (18 ou mais novo) e o Git; o que faltar ele instala pelo winget, perguntando antes.
2. **Workspace:** pergunta a pasta (numa janela de escolher pasta; padrão: o `sinapse-dados` ao lado desta pasta, ou `Documentos\Sinapse`), cria a pasta se não existir e a transforma num repositório Git (`git init`) se ainda não for. Lá ficam os dados (na raiz) e os livros (`books`); os clones dos projetos ficam em `-ReposDir` (relativo ao workspace ou um caminho absoluto; padrão: `Projetos`). Avisa se o Git não tem nome e e-mail para os commits do Sincronizar.
3. **App:** um clone deste repositório (ou uma pasta dentro do workspace) fica onde está; senão, é copiada para `%LOCALAPPDATA%\Programs\Sinapse` (assim apagar a pasta baixada não quebra nada).
4. **Host local:** roda o `host\install.ps1` e confere se ele responde como no navegador.
5. **Extensão no Chrome:** o Chrome só aceita extensão sem compactação pela tela dele. O instalador abre `chrome://extensions`, copia o caminho da pasta `extension` e espera você ligar o **Modo do desenvolvedor** e clicar em **Carregar sem compactação** (colando o caminho); ele percebe sozinho quando a extensão aparece.
6. **App na Área de Trabalho:** roda o `desktop\install.ps1` (atalhos e ícone).
7. **Voz neural** das respostas (opcional, uns 100 MB, precisa do Python 3): veja [Voz das respostas](#voz-das-respostas-neural-no-computador).

Opções: `-Workspace D:\Estudos` (sem perguntar a pasta), `-AppDir` (onde instalar o app), `-DataDir` e `-BooksDir`, `-Yes` (sem perguntas, com os padrões), `-Voice` ou `-NoVoice`, `-SkipChrome` (só workspace e host) e `-ChromeProfile`. Para trazer os dados de outra máquina, use o [Backup geral](#backup-em-arquivo) (**Configurações → Backup → Importar**) ou o **Sincronizar**, se o workspace já os tem pelo Git. Para desinstalar: `tools\estudoteca\uninstall.ps1` (tira o app e o host; os dados do workspace ficam).

### Passo a passo, à mão

1. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `tools\estudoteca\extension`.
3. Fixe o ícone da Sinapse na barra (ícone de quebra-cabeça → alfinete).

4. Para os dados virem do workspace (roadmap, livros e sincronização com o Git), instale o host local uma vez, no PowerShell, na raiz do workspace: `powershell -ExecutionPolicy Bypass -File tools\estudoteca\host\install.ps1`. Precisa do Node.js e do Git. O host também passa a cor de destaque do Windows para o tema (veja [Aparência](#aparência-opendyslexic-fundo-translúcido-e-a-cor-do-windows)) e clona, atualiza e abre no VS Code os repositórios dos projetos (veja [Clonar, atualizar e abrir no VS Code](#-clonar-atualizar-e-abrir-no-vs-code)).
5. Para ter a Sinapse como app do Windows, numa janela própria: `powershell -ExecutionPolicy Bypass -File tools\estudoteca\desktop\install.ps1` (veja [App na área de trabalho](#app-na-área-de-trabalho)).

Na primeira instalação a tela principal abre sozinha. Depois de mudar o código, clique em recarregar na extensão em `chrome://extensions` e recarregue a aba da Sinapse.

O Chrome mostra o aviso "Ler e alterar todos os dados nos sites" porque a extensão precisa ler as páginas que você salva e baixar o texto de links salvos sem abrir. Veja [Permissões e privacidade](#permissões-e-privacidade).

## Uso

### Salvar

| Como | O que acontece |
|---|---|
| Ícone da extensão (painel lateral) | Abre o painel à direita, como o Gemini no Chrome, e ele acompanha a aba ativa: ao trocar de aba ou de página, ele se refaz. Mostra a página num cartão (miniatura, site, tipo e título editável), a área sugerida e as subcategorias, o status, **★ Importante**, o tempo estimado e uma nota rápida. **Salvar na biblioteca** (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) deixa o painel aberto, já com a página "na biblioteca": status, importante e a **🎯 nota da IA**, que aparece ali mesmo quando chega. Embaixo ficam **✨ Resumir com Claude/ChatGPT**, **Salvar todas as abas** e os **Salvos recentemente** |
| Ícone da extensão num **PDF aberto no Chrome** (do computador ou da web) | **📥 Salvar e abrir na Sinapse** guarda uma cópia do arquivo e abre o estudo (título, autor e páginas vêm do PDF). Também vale para vídeos e áudios do computador. Num PDF da web, **Salvar só o link** não guarda o arquivo; dá para guardá-lo depois pelo mesmo painel |
| **Salvar todas** (no painel) | Salva todas as abas com conteúdo da janela, sem duplicar. Marque **Fechar as abas salvas** para limpar a janela; a Sinapse fica aberta no lugar. **Ver na biblioteca** mostra o que acabou de entrar, dos mais recentes para os mais antigos |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Salva a aba atual direto; o ícone mostra ✓ (salvo), = (já existia) ou ✕ (página não suportada). Num PDF, vídeo ou áudio do computador, abre a Sinapse e salva o arquivo |
| Botão direito | **Salvar página**, **Salvar link** (sem abrir), **Salvar seleção como destaque** e **Anotar "texto" como tópico para estudar**. Também dentro do [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias): ali, vale o site aberto nele, e a Sinapse avisa o que salvou |
| ☆ no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias) | Salva o site aberto nele, com o texto; o ▾ salva a página ligada ao estudo aberto ou leva um trecho selecionado às notas |
| **＋ Adicionar** (tela principal) | Três abas: **Links** (vários, um por linha), **Arquivos** (PDFs, vídeos, áudios e documentos `.md` do computador) e **Tópico para pesquisar** |
| Arrastar arquivos | Solte PDFs, vídeos ou áudios em qualquer lugar da tela principal |
| Campo 💡 no pé do painel | Anota um tópico rápido; se a página aberta já estiver salva, o tópico fica ligado a ela |

Ao salvar, a extensão guarda o texto principal do artigo (modo leitura, com o Mozilla Readability) ou, para vídeos do YouTube, a transcrição. Blocos de código são lidos da página com as quebras de linha e a linguagem (`rust`, `python`…), sem os botões de copiar. Vídeos de playlist podem ser salvos como **curso** (opção no painel). Os tipos são detectados pela URL: vídeo, artigo, curso (Udemy, Coursera, Alura, Rocketseat, DIO, freeCodeCamp, playlists…), documentação, repositório, paper/PDF, podcast/áudio e livro. Arquivos e tópicos têm tipo próprio: PDFs com 50 páginas ou mais viram **livro**, os menores viram **paper**.

Conversas do **ChatGPT**, **Claude** e **Gemini** (abas de IA) não passam pelo Readability: a Sinapse lê todos os turnos, e a 📖 Leitura mostra cada prompt (🧑 Você, em destaque) seguido da resposta, com os blocos de código formatados. Em conversas salvas antes desta versão, ou salvas só pelo link, use **↻ Atualizar** na Leitura: a extensão mostra por alguns segundos a aba da conversa (uma já aberta ou uma nova, com o seu login), rola do início ao fim para ler os turnos que o site só desenha quando aparecem na tela (o Claude faz isso) e volta para a Sinapse.

### Tópicos para pesquisar (sem fonte)

Para o "devo estudar X" que aparece numa conversa, palestra ou leitura, antes de você ter uma fonte. O tópico entra já classificado (área e subcategorias), aparece no painel em **💡 Tópicos para pesquisar** e na Biblioteca, em **⚙ Filtros → 💡 Tópico para pesquisar**. Ao abrir:

- **✨ Explicar e sugerir fontes**: a IA explica o essencial e propõe pré-requisitos, roteiro, fontes, termos de busca e um mini-projeto.
- **📓 Descobrir fontes no Gemini Notebook** e buscas prontas no Google, YouTube, GitHub, Google Acadêmico e MDN.
- **Fontes encontradas**: cole os links que achou; eles viram estudos normais (com transcrição e leitura) ligados ao tópico no grafo. **Ligar estudo já salvo** faz o mesmo com o que já está na biblioteca.

### 🎙 Anotações por voz

<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>9</kbd>, de qualquer programa do Windows, abre uma janela pequena da Sinapse que já começa a ouvir. O que você fala aparece transcrito ao vivo, com pontuação automática, e vai sendo salvo enquanto você fala; dá para corrigir ou digitar no mesmo campo. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> ou <kbd>Esc</kbd> fecha com tudo salvo, **Descartar** apaga, o botão do microfone (ou <kbd>Ctrl</kbd>+<kbd>Espaço</kbd>) pausa e retoma, e o idioma do ditado fica ao lado. Depois de um tempo em silêncio, a escuta pausa sozinha.

- **Onde ficam:** na aba **Anotações**, transcritas e separadas pelas mesmas áreas da biblioteca (Banco de Dados, Arquitetura, Carreira…), sugeridas pelo texto como nos estudos. Lá dá para buscar, filtrar por área, editar o texto, trocar a área (a escolha fica fixa), copiar e excluir (com **Desfazer**). As áreas são as de **Configurações → Categorias e subcategorias**: crie uma "Pessoal", por exemplo, com as palavras-chave que quiser.
- **✨ Perguntar à IA:** cada anotação tem esse botão, que manda a anotação ao Claude ou ao ChatGPT. A resposta volta como uma resposta da anotação, em Markdown (títulos, listas, tabelas e blocos de código como a IA escreveu).
  - O diálogo aceita uma pergunta opcional ("me dê um exemplo em C#"). Em branco, a IA responde à anotação: tira a dúvida, explica os conceitos e sugere os próximos passos.
  - Escolha **Claude** ou **ChatGPT**. A IA padrão (**Configurações → IA**) fica em destaque, e <kbd>Ctrl</kbd>+<kbd>Enter</kbd> pergunta a ela.
  - A IA abre no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), à direita, numa conversa nova com a anotação, a área e as últimas respostas (até 3). A Sinapse escreve o pedido, envia, acompanha a resposta na tela e, quando a IA termina, guarda o texto embaixo da anotação. A conversa fica no navegador, para continuar lá se quiser.
  - Enquanto isso, a anotação (e uma faixa no topo do navegador) mostra a etapa: abrindo, entre na conta, respondendo, copiando. Se a IA pedir login ou uma verificação, resolva ali mesmo: a Sinapse continua sozinha. Uma pergunta por vez; as outras esperam na fila.
  - **✓ Usar a resposta** guarda na hora o que a IA já escreveu na tela, sem esperar ela terminar. **📋 Colar** aceita uma resposta copiada à mão. **Cancelar** para de esperar e deixa a conversa no navegador. Fechar o navegador cancela as perguntas em andamento.
  - Respostas longas aparecem cortadas, com **Mostrar a resposta inteira**. Cada resposta tem 📋 copiar e 🗑 excluir (com **Desfazer**), e a busca da aba também procura nelas.
- **Outros caminhos:** **🎙 Nova anotação** na aba e **Nova anotação por voz** no menu do botão direito do ícone da extensão.
- **Atalho:** funciona com o Chrome aberto, mesmo minimizado ou só com o [app](#app-na-área-de-trabalho) aberto. Para trocar, use `chrome://extensions/shortcuts` e mantenha o escopo **Global** (no manifest, o Chrome só aceita <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>0</kbd> a <kbd>9</kbd> para atalhos globais; ali, aceita outros). Se outro programa já usar a mesma combinação, ela só vale dentro do Chrome: escolha outra.
- **Microfone:** na primeira vez, o Chrome pergunta se a Sinapse pode usar o microfone. Se ele ficou bloqueado, a janela mostra **Abrir as permissões**.
- **Reconhecimento:** roda no computador, sem internet, com o idioma baixado no Chrome. O download é feito uma vez só, com um clique: cerca de 100 MB para o português (o motor de voz e o idioma). Use **⬇ Baixar o idioma** na própria janela (o microfone também serve) ou **Configurações → Anotação por voz → Idiomas no computador**. Sem o idioma baixado, a janela não ouve: dá para digitar até o download terminar. O serviço de voz do Google, pela internet, só entra se você ligar **Sem o idioma baixado, usar o serviço de voz do Google** nas configurações. A janela mostra qual está em uso; veja [Permissões e privacidade](#permissões-e-privacidade).
- **Sincronização e backup:** as anotações, com as respostas da IA, vão para o workspace (`library/notes/`) e para os backups. Se a mesma anotação for editada em duas máquinas antes de sincronizar, fica a edição mais recente.

#### “Oi, Jorge”: a anotação pela voz, sem tecla

Com a escuta ligada, dizer **“oi jorge”** abre a janela de anotação, de qualquer programa, como o atalho. O que você disser logo depois ("oi jorge, estudar Kafka amanhã") já entra na anotação, e um som curto avisa que a frase foi ouvida.

- **Ligar:** **Configurações → Anotação por voz → Ouvir a frase neste computador**. Cada computador liga separado: a escolha não vai para o workspace nem para o backup. Na primeira vez, o Chrome pede o microfone. A escuta reconhece no computador, com o idioma da frase baixado em **Idiomas no computador** (o mesmo da janela de anotação). Sem ele, ela só funciona com o serviço de voz do Google ligado.
- **Configurar:**
  - a frase: duas palavras ou mais; para aceitar várias, separe com ponto e vírgula (`oi jorge; ei jorge`);
  - a sensibilidade: **Exata**, **Normal** (aceita pequenas diferenças) ou **Tolerante** (aceita variações e outro cumprimento, como "olá jorge", e pode abrir à toa);
  - o idioma, quando ouvir (**Com o Chrome aberto** ou **Só com a Sinapse aberta**) e o som.
  - **🎚 Testar** mostra por 30 s o volume do microfone e o que a escuta entende, sem abrir anotação.
- **Leve:** em silêncio, só um detector de fala roda: um AudioWorklet que mede o volume a cada 32 ms, quase sem processador. O reconhecimento de voz liga quando alguém fala e desliga 1,5 s depois do fim da fala. Ele ouve o áudio com 0,6 s de atraso, para pegar a frase desde o começo.
- **Pausa sozinha:**
  - com a tela bloqueada ou no protetor de tela;
  - enquanto a janela de anotação está aberta (o Chrome só deixa um reconhecimento de voz por vez);
  - no modo **Só com a Sinapse aberta**, sem o app aberto.

  Pausada, a escuta solta o microfone.
- **Na barra lateral:** o botão **Ouvindo “oi jorge”**, no pé, mostra o estado: ponto verde ouvindo, microfone riscado quando pausada e ponto amarelo quando precisa de algo (baixar o idioma, liberar o microfone). Um clique pausa ou retoma; com um aviso, leva às configurações. A busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd>) tem **Escuta “oi jorge”: pausar ou retomar**.
- **Janela na frente:** aberta pela voz, sem tecla, o Windows não deixa o Chrome trazer a janela para a frente sozinho, então o [host local](#instalação) faz isso. Sem o host, a anotação abre e começa a ouvir, mas pode ficar atrás da janela em uso.

#### “Jorge, fiz commit hoje?”: a sequência do GitHub pela voz

Na mesma escuta, pergunte **“jorge, fiz commit hoje?”** (ou **“jorge, commitei hoje?”**, **“jorge, já commitei?”**; também depois da frase: **“oi jorge, fiz commit hoje?”**, que aí não abre anotação). A Sinapse consulta as suas contribuições de hoje no GitHub na hora e responde numa notificação e em voz alta, com a [voz escolhida](#voz-das-respostas-neural-no-computador):

- **Com commit:** “Sim! Hoje você já tem 4 contribuições. Sequência de 1.372 dias.” (a notificação diz também quanto falta para a próxima marca);
- **Sem commit:** “Ainda não. Nenhuma contribuição hoje. A sequência de 1.371 dias termina à meia-noite: faltam 5 horas e 4 minutos.” O GitHub pode levar alguns minutos para contar um push.

Usa o mesmo usuário e a mesma fonte do [quadro de contribuições do Painel](#painel-foco-e-revisões) (com a sessão do GitHub, contando as privadas). Em **Configurações → Anotação por voz → Comando: “fiz commit hoje?”**: ligar ou desligar o comando, as frases (separadas por ponto e vírgula; valem a sensibilidade e o idioma da frase de ativação), **Falar a resposta em voz alta**, a **Voz da resposta** e **Perguntar agora**. A mesma pergunta está na busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd> → **Fiz commit hoje?**), que responde também num aviso na tela. **🎚 Testar** mostra quando o que você disse é o comando, sem responder.

#### Voz das respostas: neural, no computador

A resposta sai, por padrão, com uma voz neural do [Piper](https://github.com/OHF-Voice/piper1-gpl), bem mais natural que as do Windows e que roda no computador, sem internet e sem serviço do Google ou da Microsoft. Em **Voz da resposta** há as quatro vozes do Piper em português do Brasil (**Faber**, a padrão, **Cadu**, **Jeff** e **Edresson**; todas masculinas, uns 60 MB cada) e as do Windows (**Maria**, **Daniel** ou a padrão). **▶ Ouvir** fala uma frase de exemplo com a voz escolhida.

- **Baixar:** escolher uma voz do Piper ainda não baixada já a baixa (ou **⬇ Baixar a voz**). Na primeira vez, o [host local](#instalação) cria um ambiente Python só da Sinapse em `%LOCALAPPDATA%\Estudoteca\tts` e instala nele o pacote `piper-tts` (1 a 2 min); as vozes ficam em `tts\voices`. Precisa do Python 3 instalado (python.org ou `winget install Python.Python.3.13`). O Piper roda pelo Python, assinado, porque um `.exe` baixado não roda com o Smart App Control do Windows ligado.
- **Sem a voz:** sem o host, sem o Python ou com uma voz escolhida em outra máquina e ainda não baixada nesta, a resposta sai com a voz do Windows (e **▶ Ouvir** avisa).
- **Para remover:** apague a pasta `%LOCALAPPDATA%\Estudoteca\tts`.

### PDFs de livros e artigos

Abra o PDF no Chrome (do computador ou da web) e clique no ícone da Sinapse → **📥 Salvar e abrir na Sinapse**, ou adicione pelo **＋ Adicionar → Arquivos** (ou arrastando). O título vem dos metadados do PDF, da 1ª página ou do nome do arquivo; o mesmo arquivo não entra duas vezes (se o estudo veio de um backup .json sem o arquivo, soltar o mesmo PDF devolve o arquivo a ele). O texto de todas as páginas é extraído em segundo plano (pdf.js), e com ele vêm o tempo de leitura e a classificação.

- **📕 PDF**: o visualizador do Chrome dentro da Sinapse. **Ir** abre uma página; **📌 Parei aqui** guarda onde você parou (o visualizador não informa a página atual) e atualiza o progresso.
- **📖 Texto do PDF**: o texto em blocos de 10 páginas, com parágrafos reconstruídos, fonte ajustável e destaques que lembram a página (**Ir ao trecho** volta ao bloco certo).
- **📖 Estudar** (a [aba Estudar](#-aba-estudar-leitura-sem-distrações)): as **páginas de verdade**, com figuras, tabelas e fórmulas como no arquivo, duas lado a lado como um livro aberto, com o sumário dos marcadores do PDF, destaques e notas. No menu **Aa**, **Texto** troca para só o texto extraído.
- **TL;DR, flashcards e resumo** de livros: quando o texto passa do limite do prompt, a Sinapse pergunta o intervalo de páginas (um capítulo, por exemplo) e mostra quantos caracteres ele tem.
- **📚 Resumir páginas** (na barra do modo PDF e na aba Materiais): escolha "de x a y" e pronto. A IA (Claude ou ChatGPT, conforme Configurações) recebe essas páginas com as marcas `[p. N]` e escreve um resumo de leitura: visão geral, seção por seção com a página citada, conceitos-chave, exemplos e perguntas para revisar. A Sinapse lê o resumo na aba da IA quando ela termina de escrever, salva como material **📝 Resumo · p. 40–62**, fecha a aba e volta para cá. Resumir o mesmo intervalo de novo substitui o resumo anterior. Se a leitura falhar, a aba fica aberta e o aviso oferece **📋 Colar a resposta**.
- **📥 Guardar o PDF** (na página original de um paper salvo por link: links diretos para PDF e páginas de artigo do arXiv e do OpenReview): baixa o PDF para ler offline, extrair o texto e mandar ao Gemini Notebook.
- PDF escaneado (sem texto selecionável): leia no modo PDF ou nas páginas da aba Estudar, e use o Gemini Notebook, que faz OCR.

### Documentos Markdown (.md)

Pelo **＋ Adicionar → Arquivos** (ou arrastando), um `.md` vira um artigo com o texto na aba **📖 Leitura**: títulos, tabelas, listas e blocos de código formatados, com destaques, notas, TL;DR e flashcards como em qualquer artigo. O título vem do `title:` do frontmatter ou do `# Título` que abre o documento (senão, do nome do arquivo); links relativos a outros arquivos aparecem só como texto. O arquivo não é guardado, só o texto. Importar de novo um documento com o mesmo título atualiza o texto do estudo que já existe, sem duplicar. Comentários HTML (como as marcas `<!-- pagina N/total -->` dos livros convertidos pelo `tools/pdf-to-md`) não aparecem na leitura nem no 🔊 Ouvir. Para ler sem distrações, use a aba **[📖 Estudar](#-aba-estudar-leitura-sem-distrações)**.

- **Imagens** (`![](./image-1.png)`, como as que o VS Code cola ao lado do `.md`): escolha o `.md` **junto com as imagens** (seleção múltipla) ou **arraste a pasta** inteira; cada imagem é achada pelo caminho a partir da pasta do `.md` ou, sem pastas, pelo nome. Elas ficam dentro do texto do estudo (aparecem sem o arquivo original e vão no backup). Imagem que não veio aparece como **🖼 nome**, um aviso no lugar dela; importar de novo com ela atualiza o estudo. Imagens da web (`https://`) aparecem direto. Ao arrastar uma pasta, as ocultas e as de dependências e build (`node_modules`, `bin`, `obj`, `dist`, `build`) ficam de fora.
- **Diagramas Mermaid** (blocos ` ```mermaid `: fluxogramas, sequência, estados, classes, ER…) viram o desenho, nas cores do tema. Um diagrama com erro continua como código (passe o mouse para ver o erro).
- **Figuras ampliadas:** clique numa imagem ou diagrama para vê-lo do tamanho da janela (clique ou <kbd>Esc</kbd> fecha). No livro, um diagrama largo fica do tamanho de uma coluna; ampliado, fica legível.

### 🧭 Aulas interativas em trilhas (aba Estudar)

A aba **Estudar** abre em **🧭 Aulas**: um cartão por área (Arquitetura, Banco de Dados, IA…), com quantas aulas há, quantas você concluiu e quantos estudos com texto ainda não viraram aula. O cartão **Continuar** leva à aula em andamento. Clicar numa área abre a **trilha** dela: as aulas agrupadas por assunto (a subcategoria), cada uma com o tempo, o nível e até onde você chegou, e embaixo **Estudos sem aula**.

Cada aula é uma sequência de passos, e cada passo tem:

- **o capítulo**, numa etiqueta colorida: Contexto, Problema, Técnica, Solução, Trade-off, Insight ou Resumo. A faixa de passos no topo mostra as cores, então dá para ver a forma da aula (problema → técnica → solução…) e pular para qualquer passo;
- **o texto**, curto, com um quadro de destaque (**Para guardar**, **Dica**, **Cuidado**) e a lista **O que mudou** (+ entrou, ~ mudou, − saiu);
- **o diagrama**: servidores, bancos, filas e caches ligados por setas, com os pedidos andando como pontinhos. Ao trocar de passo, os nós deslizam para o novo lugar, os novos aparecem e os que saem somem: dá para ver o que a técnica mudou. A barra embaixo de cada nó é a carga dele; um nó que caiu fica tracejado em vermelho;
- **os números** do sistema (tempo de resposta, CPU, erros…), com uma seta verde ou vermelha quando melhoram ou pioram em relação ao passo anterior.

Alguns passos trazem um **aprofundamento** (um exemplo com números, o código completo, uma tabela) e um **Teste rápido**. O primeiro passo lista os objetivos (cada um leva ao passo que o explica); o último resume a aula, traz um **Teste rápido** e o botão para a próxima. No fim ficam os **Erros comuns**, as perguntas para **Responder sem olhar** e o **Vocabulário** da aula. <kbd>←</kbd> e <kbd>→</kbd> trocam de passo (<kbd>Home</kbd> e <kbd>End</kbd>, primeiro e último). Com movimento reduzido no Windows ou no modo de desempenho leve, os pontinhos viram setas.

O progresso de cada aula (o passo em que parou e se terminou) vai para o workspace e para os backups, e a sincronização junta o de duas máquinas sem desfazer uma aula concluída. A busca da aba também acha as aulas.

#### Criar uma aula com o Claude Code

Em **Estudos sem aula**, **🧭 Criar aula** chama o Claude Code pelo host local: ele lê o texto do estudo (artigo, transcrição ou PDF), escreve a aula no padrão acima e confere o arquivo. Dá para dizer um **foco** (por exemplo, “só a parte de particionamento”). Enquanto roda, a trilha e a tela inicial mostram a etapa (lendo, escrevendo, conferindo); leva de 2 a 5 minutos e conta no uso da sua conta do Claude. No menu **⋯** de uma aula, **Refazer com o Claude Code…** escreve de novo e **Excluir esta aula** apaga o arquivo.

- O estudo precisa estar no workspace: se ainda não foi sincronizado, o aviso oferece **Sincronizar e criar**.
- Sem o host ou sem o Claude Code, **Copiar comando** copia `/criar-aula <id>` para colar no Claude Code aberto no workspace (a skill fica em `.claude/skills/criar-aula/`).
- O host acha o `claude` no PATH, em `~/.local/bin`, em `~/.claude/local` ou na extensão do VS Code (também Insiders, Cursor e Windsurf). Se estiver em outro lugar, ponha o caminho em `claudeExe` no `config.json` do host.
- As aulas ficam em `aulas/<área>/<id>.json`, no repositório de dados, e vão para o Git pelo **Sincronizar**, como o resto dos dados. Uma aula do workspace com o mesmo `id` de uma aula embutida a substitui.

Pelo terminal, na raiz do workspace:

| Comando | O que faz |
|---|---|
| `node scripts/criar-aulas.mjs <id…>` | Cria as aulas desses estudos (`--todas`: todos sem aula; `--paralelo 3`; `--foco "…"`; `--refazer`) |
| `node scripts/aula-conteudo.mjs <id>` | Prepara o texto do estudo para o Claude ler (`--lista`: estudos com ✓ e sem aula) |
| `node scripts/check-aulas.mjs` | Confere todas as aulas do repositório de dados (formato, área, pasta, nome do arquivo, id repetido, estudo de origem) |

**Aulas embutidas:** as 6 primeiras (escala, cache, filas, resiliência, índices e réplicas) estão em `extension/app/course/lessons/` e entram nas trilhas por `extension/app/course/index.js`. `npm test` confere capítulos, nós, ligações, fluxos, métricas e perguntas, e se os nós cabem no palco (760 × 400).

### 📖 Aba Estudar (leitura sem distrações)

Na outra aba do **Estudar**, **📄 Seus textos**, fica o que dá para ler: **Continuar** (o que você leu por último), **Em andamento**, **Documentos .md** e **Para ler**, com busca. **📄 Abrir arquivo .md…** lê um `.md` do computador sem importar (escolha junto as imagens dele para as figuras aparecerem); **Salvar na biblioteca** o importa depois. Na página de um estudo, **📖 Estudar** abre o mesmo texto nessa leitura; na busca rápida, <kbd>Shift</kbd>+<kbd>Enter</kbd>.

A leitura esconde a barra lateral e deixa só o texto, numa largura confortável medida em letras por linha (igual em qualquer fonte). Ela vale para artigos, documentos `.md` (com imagens e diagramas), PDFs e transcrições de vídeos.

**PDFs abrem nas páginas de verdade**, desenhadas pelo pdf.js: figuras, tabelas, fórmulas e diagramas como no arquivo, mesmo em PDF escaneado. Cada página do arquivo é uma página do livro, do tamanho que cabe na altura da tela (na rolagem, da largura escolhida em **Aa**). O texto das páginas é selecionável por cima do desenho, então destacar, mandar para as notas (com a página), **✨ Explicar** e **🔎 Pesquisar** funcionam como num artigo; o sumário vem dos marcadores do PDF e o rodapé mostra **Páginas 12–13 de 600**. Só as páginas perto da vista ficam desenhadas, então livros de centenas de páginas abrem rápido. No menu **Aa** (ou <kbd>P</kbd>), **PDF: Texto** troca para só o texto extraído (com a letra e a largura do leitor) e **Páginas** volta, na mesma página. Sem o arquivo neste computador (um estudo que veio de um backup `.json`), fica só o texto.

Em tela larga, o texto vem **como um livro aberto: duas páginas lado a lado**, no centro da tela, com margens livres dos dois lados (o sumário fica na da esquerda). A leitura anda para o lado, uma virada por vez, com uma animação suave.
- **Virar a página:** <kbd>→</kbd>/<kbd>←</kbd> (ou <kbd>↓</kbd>/<kbd>↑</kbd>), <kbd>PgDn</kbd>/<kbd>PgUp</kbd>, espaço (<kbd>Shift</kbd>+espaço volta), a roda do mouse (uma virada por movimento: dentes seguidos da roda ou a inércia do touchpad não pulam páginas) ou os botões ‹ › nas bordas. No touchpad, arrastar para o lado também vira e pousa na página mais perto. <kbd>Home</kbd> e <kbd>End</kbd> vão ao começo e ao fim; saltos longos (sumário, <kbd>Home</kbd>, <kbd>End</kbd>) vão direto, sem deslizar.
- **Onde você está:** o rodapé mostra **Página X de N** (num PDF, os números das páginas do arquivo, também na rolagem). Passando o mouse no título da barra, aparecem o quanto já foi lido e o tempo que falta.
- **Rolagem:** no menu **Aa** (ou <kbd>C</kbd>), **Rolagem** troca para o texto de cima para baixo, no mesmo ponto, e **Livro** volta; a escolha fica lembrada.

Em janela estreita, onde não cabem duas páginas, a leitura rola de cima para baixo (escolhendo **Livro**, fica uma página por vez). Na rolagem, a barra do topo some ao rolar para baixo e volta ao rolar para cima ou ao levar o mouse ao topo; uma linha fina mostra o quanto já foi lido.

A barra do topo tem só o essencial, com ícones discretos que acendem com o mouse: voltar, o título, foco, sumário, notas, navegador, **Aa**, ✓ estudado e **⋯** (página do estudo e resumir com minhas palavras).

- **Sumário:** os títulos do texto (num PDF, os marcadores do arquivo) viram um sumário à esquerda, que marca a seção atual e leva a ela com um clique (no livro, à página onde ela começa).
- **🎯 Foco no parágrafo:** no menu **Aa** (**Foco: Parágrafo**) ou <kbd>R</kbd>. O resto do texto fica apagado e só o parágrafo (ou item, ou bloco de código) que você está lendo fica nítido, com uma marca na margem; os títulos continuam nítidos. Ele acompanha a leitura: na rolagem, o bloco na linha de leitura (um terço da tela); no livro, o primeiro da página. <kbd>J</kbd> e <kbd>K</kbd> passam para o próximo e o anterior (o texto anda ou vira a página até ele), e um clique escolhe outro. A escolha fica lembrada. Combina com a largura **Média** (cerca de 70 letras por linha), a mais confortável para textos longos.
- **Notas ao lado:** à direita, gravadas sozinhas no estudo (as mesmas da página dele). **Resumir com minhas palavras**, no fim do texto ou no **⋯**, abre um tópico nelas.
- **Destaques:** selecionar um trecho mostra **Destacar**, **Para as notas**, **✨ Explicar**, **🔎 Pesquisar** e **Copiar**. Explicar e Pesquisar abrem no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias).
- **Figuras:** clique numa imagem ou diagrama para ampliar do tamanho da janela; clique ou <kbd>Esc</kbd> fecha (sem sair da leitura).
- **Navegador:** o 🌐 da barra (ou <kbd>B</kbd>) abre o [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), à direita do texto, que se refaz na área que sobra: pesquisar e usar IAs sem sair da leitura.
- **Ajustes (Aa):** o tamanho da letra, a largura das páginas (estreita, média, larga ou toda) e livro ou rolagem; num PDF, também páginas ou texto (nas páginas, só aparece o que muda alguma coisa). O menu fica aberto enquanto você ajusta, e tudo fica lembrado entre aberturas.
- **Foco:** o ⏱ da barra começa um foco e passa a mostrar o tempo.
- **Posição:** fica salva, e o estudo volta de onde parou (num PDF, na página).
- **Teclado:** <kbd>T</kbd> sumário, <kbd>N</kbd> notas, <kbd>W</kbd> largura, <kbd>C</kbd> livro ou rolagem, <kbd>P</kbd> páginas ou texto (PDF), <kbd>B</kbd> navegador, <kbd>−</kbd>/<kbd>+</kbd> letra, <kbd>F</kbd> foco, <kbd>[</kbd>/<kbd>]</kbd> seção anterior ou próxima, <kbd>J</kbd>/<kbd>K</kbd> rolar, <kbd>Esc</kbd> sair para onde você estava.

Em tela larga, sumário e notas ficam nas margens, com o texto no meio. Em janela estreita, viram gavetas por cima do texto, que só abrem quando pedidas.

### 🔊 Ouvir um estudo (leitura em voz alta)

Num estudo com texto salvo (artigo, .md, texto do PDF ou transcrição), **🔊 Ouvir**, na página do estudo ou no ícone do alto-falante da barra da aba Estudar, abre um player simples no pé da tela e lê o texto com a [voz neural](#voz-das-respostas-neural-no-computador) (Piper), no computador e sem internet:

- **⏸ Pausar** e **▶ Continuar**, **↺ 10** (voltar 10 s) e **10 ↻** (avançar 10 s), o trecho que está sendo lido, o tempo (o total é estimado até o fim ser gerado) e **×** para fechar.
- Lê o título e depois o texto, parágrafo por parágrafo; blocos de código e tabelas viram só um aviso ("Bloco de código.", "Tabela."), e links e marcações de Markdown são pulados.
- Começa em menos de 1 s: o texto vira trechos curtos, e o host gera a voz de cada um sempre uns 45 s à frente do que está tocando (com a voz carregada uma vez só). Os saltos de 10 s atravessam os trechos.
- O player continua ao trocar de tela; abrir outro estudo troca a leitura.
- Usa a voz neural escolhida em **Configurações → Voz da resposta** (se lá estiver uma do Windows, a primeira neural baixada). Sem nenhuma baixada, ou sem o host local, avisa onde baixar.

### 🎧 Som de fundo

**Som de fundo**, no pé da barra lateral (também no ícone de nota musical da barra da aba Estudar e na busca rápida), abre um menu com cinco sons para estudar: **🔥 Fogueira**, **🌊 Mar**, **🌿 Natureza**, **🌧 Chuva** e **🎵 Lofi**.

- Os sons são gerados no próprio app (Web Audio), sem arquivos e sem internet, e não se repetem em laço: a chuva tem gotas soltas, o mar sobe e desce em ondas com espuma, a fogueira estala, a natureza tem vento e pássaros, e o lofi é uma batida calma de 72 BPM com acordes, baixo e chiado de vinil.
- Volume próprio, com os cinco sons equilibrados no mesmo nível. **🔇 Desligado** para o som.
- **Só durante o foco**: liga sozinho quando um foco começa e para quando ele termina ou pausa.
- O som escolhido, o volume e a opção ficam lembrados neste computador.

### ❓ Não entendi: explicar com a IA

Selecione um trecho que você não entendeu, em qualquer página do Chrome ou dentro da Sinapse (no leitor da aba Estudar, por exemplo), clique com o botão direito e escolha **❓ Não entendi: explicar com a IA**:

- o trecho vira uma anotação em **Anotações** ("❓ Não entendi:", o trecho citado e de onde veio, com o título e o link; dentro da Sinapse, o estudo aberto);
- a IA escolhida em Configurações explica no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), de forma simples e com um exemplo, e a resposta fica guardada embaixo da anotação, como em [✨ Perguntar à IA](#-anotações-por-voz).

Com a Sinapse fechada, ela abre na aba Anotações e trata a dúvida.

### 🌐 Navegador ao lado (pesquisar e usar IAs)

Um navegador à direita da tela principal, em qualquer tela: abre pelo **🌐 Navegador** da barra lateral, pelo 🌐 da barra da leitura (ou <kbd>B</kbd>) e pela busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd> → **Abrir ou fechar o navegador ao lado**). É um só para o app: ao trocar de tela, ele continua aberto na mesma página, e a tela se refaz na área que sobra.
- **Largura:** arraste o divisor para mudar; duplo clique volta ao padrão. A largura, o último endereço e se ele estava aberto ficam lembrados.
- **Barra de endereço:** escreva e tecle <kbd>Enter</kbd> para pesquisar no Google, ou cole um endereço.
- **Botões:** ←, → e ↻ funcionam como num navegador. ⌂ volta ao início, com sugestões sobre o estudo aberto. ↗ abre a página atual numa aba do Chrome.
- **Sites:** Google, ChatGPT, Claude, Gemini, Gemini Notebook (o antigo NotebookLM), Perplexity, YouTube e Wikipédia. Com algo escrito na barra, o site clicado pesquisa aquilo; numa IA, vira a pergunta. No ChatGPT e no Perplexity, a pergunta vai pelo endereço; no Claude e no Gemini, a Sinapse a escreve no campo e envia. O Gemini Notebook não recebe pesquisa pelo endereço: o que estiver escrito é copiado, para colar lá como fonte ou pergunta.
- **Do texto para o navegador:** selecione um trecho e use **🔎 Pesquisar** (Google) ou **✨ Explicar** (a IA padrão, com o título do estudo como contexto).
- **Salvar (☆):** salva o site aberto na biblioteca, com o texto para ler e estudar depois (vídeo do YouTube com a transcrição, PDF com o arquivo, conversa de IA turno a turno). A estrela fica cheia (★) quando a página já está na biblioteca, e salvar de novo não duplica. O **▾** ao lado tem **Salvar ligada a "estudo aberto"** (na página de um estudo ou na leitura: a página entra ligada a ele, no grafo e nos estudos ligados), **Trecho selecionado → notas do estudo** (como citação, com o link da fonte) e **Trecho selecionado → nova anotação**.
- **Botão direito:** dentro do navegador, **Salvar página**, **Salvar link**, **Salvar seleção como destaque** e **Anotar como tópico** valem para o site aberto nele, e um aviso na Sinapse diz o que foi salvo, com **Abrir**.
- **IAs da Sinapse:** o [✨ Perguntar à IA](#-anotações-por-voz) das anotações e o [✨ TL;DR](#tldr-com-claude-ou-chatgpt) dos estudos abrem o Claude ou o ChatGPT aqui. Uma faixa no topo mostra o que a Sinapse está fazendo, com **✓ Usar a resposta** e **Cancelar**; quando a IA termina, a resposta vai sozinha para a anotação ou para o Resumo IA. Fechar o navegador cancela as perguntas em andamento.
- **Links:** links clicados dentro dele continuam nele.
- **Voz:** o microfone dos sites dos botões funciona ali: a voz e o ditado do ChatGPT, do Claude, do Gemini, do Gemini Notebook e do Perplexity, e a pesquisa por voz do Google e do YouTube. Eles usam a permissão de microfone da Sinapse (a mesma da [anotação por voz](#-anotações-por-voz)), então o Chrome não pergunta de novo a cada site. Os outros sites abertos ali não recebem o microfone, a câmera nem a tela: para usar a voz deles, ↗ abre a página numa aba. Tela cheia, os botões de copiar e a reprodução automática funcionam em qualquer site.
- **Contas:** os sites abrem com a sua conta do Chrome. Se algum pedir login, entre ali mesmo; se não abrir, ↗ abre a página numa aba.

### Organizar

- **Área principal e subcategorias.** São 16 áreas de computação (Algoritmos, Linguagens, Web, Mobile, Engenharia de Software, Arquitetura & System Design, Banco de Dados, IA & ML, Dados & Analytics, DevOps & Cloud, Sistemas & Redes, Segurança, Ferramentas, Carreira, Games, Outros), cada uma com subcategorias e palavras-chave. O título pesa mais que a URL, a descrição e o texto. Ao corrigir a área de um item, a fonte (canal do YouTube, autor ou site) passa a puxar aquela área nos próximos salvamentos.
- **Status.** A estudar, Estudando, Estudado ou Descartável, mais a marca **★ Importante**. Clicar de novo em **✓ Estudado** volta para A estudar; no topo do estudo, **Marcar como descartável** e **Tirar dos descartáveis** ficam no menu **⋯**. Descartáveis somem das listas, mas continuam salvos.
- **↺ Reiniciar progresso.** No menu **⋯** do topo do item (aparece quando há progresso) ou em lote na Biblioteca. Zera a posição do vídeo ou áudio, a página do PDF, a rolagem da leitura, o percentual e as aulas marcadas, volta o status para A estudar e cancela as revisões. Notas, destaques, resumos, materiais e flashcards continuam. O aviso tem **Desfazer**.
- **Biblioteca.** Busca em títulos, notas, destaques, resumos, subcategorias, autores e nomes de arquivo (atalho <kbd>/</kbd>) e status em botões com a contagem de cada um (Ativos, A estudar, Estudando, Estudados, Descartáveis, Todos). **⚙ Filtros** abre tipo, área, subcategoria e os filtros especiais (importantes, revisões, dias cansados, rápidos, com materiais, arquivos locais e esquecidos); cada filtro ativo vira um chip com ×, e **Limpar tudo** volta ao começo. Ordenação por prioridade ou por nota da IA e ações em lote (inclusive **⚡ Dias cansados** e **↺ Reiniciar progresso**).
- **🪄 Organizar** (na Biblioteca; em Projetos, **🪄 Ligar aos estudos**; e na busca rápida). Arruma o que já está salvo, com uma prévia de tudo antes de aplicar (cada mudança tem uma caixa para desmarcar):
  - **Descrições**: tira propaganda e patrocínio (comuns em vídeos do YouTube), textos genéricos do site e descrições iguais ao título; quando falta descrição, usa a sua nota, o resumo ou o começo do texto salvo.
  - **Subcategorias**: completa as de quem não tem nenhuma do assunto, pelas palavras do título e do texto (até 3).
  - **Área**: só tira de **Outros** os que têm uma área clara. A área que você escolheu à mão nunca muda.
  - **Projetos ↔ estudos**: liga cada projeto do GitHub aos estudos do mesmo assunto (as linguagens e a stack da análise do código, o nome e a descrição do repositório), até 5 novos por projeto. Os estudos ligados aparecem no projeto e no Grafo.
  - O que as regras não resolvem pode ir para a IA (**✨ Aplicar e revisar com IA**): em lotes de 20, ela sugere área, subcategorias e uma descrição curta, e as sugestões passam por outra prévia antes de valer.
  - Rodar de novo não refaz nada: quando está tudo em ordem, ela avisa.
- **Barra de título.** No jeito da do VS Code, de ponta a ponta no topo da tela principal:
  - à esquerda, o ícone e os menus **Arquivo** (adicionar, anotação por voz, sincronizar, backup, configurações), **Exibir** (barra lateral, navegador ao lado, tema, fonte para dislexia e fundo translúcido), **Ir** (voltar, avançar e as telas) e **Ajuda** (atalhos do teclado). Um clique abre um menu; com ele aberto, passar o mouse sobre outro troca. Pelo teclado, <kbd>↑</kbd>/<kbd>↓</kbd> escolhem, <kbd>←</kbd>/<kbd>→</kbd> trocam de menu, <kbd>Enter</kbd> escolhe e <kbd>Esc</kbd> fecha;
  - no meio, voltar, avançar e a busca, que abre a **Busca rápida** logo abaixo dela, como a central de comandos do VS Code;
  - à direita, os botões que mostram e escondem a barra lateral e o navegador ao lado (cheios quando abertos) e, no app maximizado, minimizar, restaurar e fechar (veja [App na área de trabalho](#app-na-área-de-trabalho)).

  Na leitura da aba Estudar, ela some. Numa janela estreita, os menus saem: tudo continua na busca.
- **Barra lateral.** Como a do Notion:
  - Navegação principal: Painel, Estudar, Biblioteca, Anotações, Dias cansados, Grafo, Roadmap, Semana e Projetos, com os contadores (na **Semana**, um ponto enquanto a [revisão semanal](#-revisão-semanal) está para fazer).
  - No rodapé, fixos: o foco em andamento, o [**Som de fundo**](#-som-de-fundo), o **Navegador**, **🔄 Sincronizar** e as **Configurações**.
  - Arrastar a borda muda a largura (duplo clique volta ao padrão).
  - O botão dela na barra de título, **Exibir → Barra lateral** ou <kbd>Ctrl</kbd>+<kbd>\</kbd> recolhe a barra. Recolhida, ela aparece por cima ao encostar o mouse na borda esquerda.
  - Importantes, estudando, revisões, tópicos e áreas ficam nos filtros da **Biblioteca**.
- **Busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd>).** Telas, ações (adicionar, anotação por voz, sincronizar, barra lateral), estudos e projetos numa lista só. Sem nada digitado, mostra os estudos abertos por último. <kbd>↑</kbd>/<kbd>↓</kbd> escolhem; <kbd>Enter</kbd> abre; <kbd>Shift</kbd>+<kbd>Enter</kbd> abre o estudo direto na aba Estudar.

### Estudar na tela principal

Cada item abre com o conteúdo à esquerda e o painel de estudo à direita. No topo ficam **✓ Estudado**, **★** (importante), **⚡** (dias cansados), **✨ TL;DR** e **⏱ Foco**; o menu **⋯** guarda o resto: TL;DR com a outra IA, abrir o original em outra aba, reiniciar o progresso e marcar como descartável.

| Modo | Para quê |
|---|---|
| 🎬 Vídeo + transcrição | Player embutido que retoma de onde você parou. A transcrição acompanha o vídeo, aceita busca e pula para o trecho clicado. Sem legenda no YouTube: **Ler da página do YouTube** ou **Colar manualmente** |
| 📖 Leitura | Texto limpo do artigo, com tamanho de fonte ajustável e progresso de leitura salvo |
| 📕 PDF e 📖 Texto do PDF | PDFs guardados na Sinapse (veja acima) |
| 🎬 Vídeo / 🎧 Áudio | Arquivos do computador, com velocidade, ±10 s, posição salva e ⏱ para marcar o tempo nas notas |
| 💡 Tópico | Pesquisa e fontes de um tópico sem fonte |
| 🌐 Página original | O site, ou o PDF no visualizador do Chrome, dentro da Sinapse: para docs, papers e páginas que o modo leitura não pega |
| 🎓 Curso | Aulas e módulos com checklist (cole o sumário do curso), progresso e **Continuar no site** |
| ✨ TL;DR | A resposta da IA no **Resumo IA**, em tela cheia, com a seção TL;DR em destaque. Só aparece quando o Resumo IA tem texto (veja [Aba TL;DR](#aba-tldr)) |

No painel lateral:

- **Notas** em Markdown, com prévia. ⏱ insere o tempo atual do vídeo como `[12:34]`, que vira um botão que pula o vídeo; `[[ ]]` liga a outro estudo e aparece no grafo.
- **Resumo IA**: **✨ Claude** ou **✨ ChatGPT** pedem o TL;DR no navegador ao lado, e a resposta entra aqui sozinha quando a IA termina (veja [TL;DR com Claude ou ChatGPT](#tldr-com-claude-ou-chatgpt)); dá para colar ou escrever também. Marque **⚡ Usar este resumo nos dias cansados** para ele aparecer lá. O Resumo IA também vira a aba **✨ TL;DR** do conteúdo, ao lado da Leitura (veja [Aba TL;DR](#aba-tldr)).
- **Materiais**: flashcards, resumos, vídeos e áudios curtos do item (veja [Gemini Notebook e materiais](#gemini-notebook-e-materiais)).
- **Destaques**: selecione um trecho do texto ou da transcrição para **Destacar**, **Citar nas notas** (com o tempo do vídeo ou a página do PDF) ou **Explicar com IA**.
- **Detalhes**: no topo, o título (edite ali mesmo; <kbd>Enter</kbd> grava) e o status num clique, com a cor de cada um. Embaixo, as propriedades, como as de uma página do Notion: endereço (abre o original numa aba; ⧉ copia), tipo, tempo estimado, categoria (↻ sugere de novo pelo conteúdo), subcategorias e o interruptor de importante. Depois vêm os cartões **Conexões**, **Projetos**, **Revisão**, **Prioridade da IA** (a nota numa barra, apagada quando foi dada para outro objetivo) e **Informações**, e **Excluir este estudo** no fim. A aba acompanha a largura do painel: o status fica em 2×2 quando os quatro não cabem numa linha, e com o painel largo (embaixo do conteúdo, na janela estreita) as propriedades e os cartões ficam lado a lado.

### TL;DR com Claude ou ChatGPT

O botão **✨ TL;DR** (no topo do estudo, com a IA escolhida em **Configurações**; a outra fica no menu **⋯**, e as duas no **Resumo IA**) monta um prompt com o título, a fonte, a área e o conteúdo (transcrição ou texto do artigo; se faltar, a extensão busca na hora). O Claude ou o ChatGPT abre no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), numa conversa nova, e a Sinapse escreve o pedido e envia. Quando a IA termina, a resposta vai sozinha para o **Resumo IA** do estudo, em Markdown (e abre na aba **✨ TL;DR**). O prompt pede: TL;DR, conceitos-chave, como funciona, exemplo, armadilhas, perguntas de fixação e uma ideia de mini-projeto para o GitHub. O modelo é editável em **Configurações**.

- **Acompanhar:** o Resumo IA fica à vista com a etapa (abrindo, entre na conta, respondendo, copiando). **✓ Usar a resposta** guarda na hora o que a IA já escreveu; **Cancelar** para de esperar e deixa a conversa no navegador. Pedir em vários estudos seguidos forma uma fila, e o TL;DR de cada um vai para o seu Resumo IA.
- **Resumo anterior:** um TL;DR novo substitui o que estava no Resumo IA; o aviso tem **Desfazer**, que volta o anterior.
- **Se o campo da IA não aceitar o texto:** a Sinapse copia o pedido (cole com <kbd>Ctrl</kbd>+<kbd>V</kbd> e envie) e lê a resposta do mesmo jeito. **📋 Copiar o prompt**, no Resumo IA, serve para usar outra IA.
- **Trecho selecionado:** **Explicar com IA** abre o trecho no navegador ao lado, para ler a explicação lá (ela não vai para o Resumo IA).

Num tópico sem fonte, o TL;DR vira um pedido de orientação (o que é, roteiro de estudo e por onde começar). Em livros, a Sinapse pergunta antes o intervalo de páginas.

#### Aba TL;DR

Quando o **Resumo IA** tem texto (o TL;DR que a IA mandou ou o que você colou), o conteúdo ganha a aba **✨ TL;DR**, ao lado de **📖 Leitura**, **🌐 Página original** e dos outros modos. Ela mostra a resposta inteira em tela cheia, com a mesma fonte e a mesma largura da leitura (**A−**/**A+** valem para as duas). A seção **TL;DR** (`## 1. TL;DR`, `**1. TL;DR**`, `TL;DR: …` e variações) fica em destaque, no lugar onde a IA a escreveu.

- O conteúdo continua abrindo no modo de sempre (leitura, vídeo, PDF…); a aba TL;DR é uma tela a mais.
- Ela acompanha o que você edita no Resumo IA, sem perder a rolagem, e some se o Resumo IA ficar vazio. Um resumo sem seção "TL;DR" (texto livre) também abre na aba, só que sem destaque.
- Os tempos `[12:34]` viram botões que levam ao vídeo naquele momento. **📋 Copiar** copia a resposta em Markdown, e **✎ Editar** abre o Resumo IA no painel lateral.

### 🎯 Priorizar com IA

O botão **🎯 Priorizar com IA** (no Painel e na Biblioteca) envia a lista de todos os conteúdos, exceto os descartáveis, para o Claude ou o ChatGPT. A IA dá a cada um uma nota de **0 a 10** segundo o seu **objetivo principal**, com um motivo curto.

1. Escreva ou confirme o objetivo (fica salvo e também pode ser editado em **Configurações → IA**).
2. A IA escolhida abre no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), numa conversa nova, e recebe a lista: título, tipo, duração, área, subcategorias, status e um trecho da descrição de cada conteúdo. Notas completas, textos salvos e arquivos não são enviados. Cada conteúdo vai como um número (1, 2, 3…), e o id interno não sai da extensão.
3. A Sinapse lê a resposta sozinha no navegador ao lado e aplica as notas quando a IA termina de escrever (se a IA pedir para entrar na conta, entre lá e a Sinapse continua). Se a leitura falhar (site mudou, navegador fechado, tempo esgotado), use **📋 Colar a resposta** no aviso e cole o bloco JSON.

A nota aparece como **🎯 8** nos cartões e no topo do estudo (passe o mouse para ver o motivo), na aba **Detalhes** e na ordenação **🎯 Nota da IA** da Biblioteca. Ela também pesa na prioridade de **Próximos passos**: 5 é neutro, 10 soma tanto quanto um estudo em andamento e 0 tira o mesmo tanto. Ao mudar o objetivo, as notas antigas ficam apagadas e deixam de pesar até você priorizar de novo. No backup, cada item fica com a nota mais recente.

**Nota ao adicionar.** Com **🎯 Nota da IA ao adicionar** ligada (padrão, em **Configurações → IA**) e um objetivo principal definido, o conteúdo novo ganha a nota sozinho, por qualquer caminho (painel lateral, menu do botão direito, atalho, **＋ Adicionar**, **Salvar todas**). Uns segundos depois do salvamento, a Sinapse abre a IA padrão numa aba em segundo plano, manda o mesmo pedido do Priorizar com IA só com os conteúdos das últimas 24 horas que ainda não têm nota, lê a resposta e fecha a aba. O que você salva junto vai num pedido só, e cada pedido abre uma conversa nova na sua conta da IA. A nota não conta como edição na sincronização. Se a IA não responder (sem login, sem internet, aba fechada, site mudou), aparece um aviso do sistema e a nota automática pausa por 10 minutos; depois, volta no próximo salvamento. Os conteúdos com mais de 24 horas ficam para o **🎯 Priorizar com IA**.

**Conhecimentos do roadmap.** Cada conhecimento do [Roadmap Dev Sênior](#-roadmap-dev-sênior) tem uma nota de importância de 0 a 10, com o motivo. Quando ele vai para a biblioteca, leva essa nota como 🎯 (passe o mouse no selo: ele diz que a nota veio do roadmap). Ela vale para qualquer objetivo até o **🎯 Priorizar com IA** dar a dele, e a nota dada pela IA nunca é trocada pela do roadmap, nem na sincronização entre máquinas.

Com muitos conteúdos (algumas centenas), a resposta pode ser cortada pela IA: o aviso final diz quantos receberam nota, e os demais mantêm a nota anterior.

### Gemini Notebook e materiais

O Gemini Notebook (antigo NotebookLM, em `notebook.google.com`) lê PDFs (até 200 MB), links e vídeos do YouTube e gera, no **Estúdio**, flashcards, resumos em vídeo (inclusive no formato curto), resumos em áudio e relatórios. A Sinapse não acessa a sua conta Google: ela leva a fonte até lá e traz os materiais de volta para o item.

1. Na aba **Materiais**, clique em **📓 Enviar ao Gemini Notebook**. O guia abre o Gemini Notebook, entrega a fonte (o PDF — com **Baixar uma cópia** se ele não estiver à mão —, o link ou o texto do tópico) e copia instruções prontas para o campo de personalizar de cada recurso do Estúdio, para tudo vir em português e no tamanho de um dia cansado.
2. Gere o que quiser e baixe: flashcards em CSV, o vídeo curto, o áudio, ou copie o texto do relatório.
3. **📥 Importar materiais**: num diálogo só, escolha o CSV (ou cole os cartões), cole o resumo, anexe vídeos e áudios e, se quiser, o link do caderno (o botão **Abrir o caderno** passa a ir direto para ele). **⚡ Usar nos dias cansados** já vem marcado.

Também dá para gerar materiais com o Claude ou o ChatGPT: **🃏 Flashcards** e **📝 Resumo de 5 min** abrem a IA com o conteúdo e um pedido no formato certo; depois é só **📋 Colar flashcards** ou importar o resumo. Em PDFs, **📚 Resumir páginas** faz tudo sozinho (veja [PDFs de livros e artigos](#pdfs-de-livros-e-artigos)). **📎 Anexar vídeo ou áudio curto** serve para qualquer vídeo pequeno seu.

Formatos de flashcards aceitos: CSV com vírgula, ponto e vírgula ou tabulação (com ou sem cabeçalho, como o do Gemini Notebook e o TSV do Anki), `P:`/`R:` (ou `Q:`/`A:`), `pergunta :: resposta`, tabela Markdown e JSON (`[{ "q": "...", "a": "..." }]`). Cada material tem ⚡, editar, baixar e remover; os cartões de um baralho podem ser vistos, removidos e acrescentados à mão.

### ⚡ Para dias cansados

A página **⚡ Dias cansados** junta o que dá para fazer em até 15 minutos:

- **🃏 Flashcards** vencidos dos baralhos marcados com ⚡, com revisão espaçada (Leitner): <kbd>Espaço</kbd> mostra a resposta; <kbd>1</kbd> **Errei** (volta em 10 min, e de novo no fim da sessão), <kbd>2</kbd> **Difícil** (amanhã), <kbd>3</kbd> **Acertei** (1, 3, 7, 14, 30 e 60 dias). A sessão tem até 20 cartões, e os que você já revisou vêm antes dos novos. O tempo da sessão conta como estudo.
- **🎬 Vídeos e áudios curtos** e **📝 Resumos rápidos** marcados com ⚡, os não vistos primeiro.
- **🧭 Do roadmap**: o resumo de 5 minutos e os flashcards de cada conhecimento do [Roadmap Dev Sênior](#-roadmap-dev-sênior) entram nas listas acima mesmo antes de o conhecimento ir para a biblioteca, depois do que já está nela e na ordem de estudo. Ler o resumo ou revisar um cartão leva o conhecimento para a biblioteca, como **A estudar**: é lá que o "visto" e o progresso dos cartões ficam guardados. Conhecimento descartado sai daqui.
- **⚡ Conteúdos rápidos**: o que você associou e os itens de até 15 minutos ainda não estudados.
- **🎲 Escolher por mim**, para quando nem decidir dá.

Para associar algo: ⚡ nos cartões da biblioteca, no topo de um estudo, na ação em lote da biblioteca, em cada material e no Resumo IA. Cada lista mostra as 6 primeiras linhas e recolhe o resto em **Mais N**. O contador da barra lateral mostra os cartões vencidos dos baralhos que já estão na biblioteca; os cartões novos do roadmap ficam fora dele.

### Painel, foco e revisões

- **Painel**: feito para começar rápido, com pouca coisa na tela. No topo fica o próximo passo em destaque (o estudo em andamento aberto por último ou, sem nada em andamento, a melhor sugestão), com **▶ Continuar** e **⏱ Foco** num clique. Logo abaixo, o **🟩 quadro de contribuições do GitHub**, para manter o ritmo:
  - os quadradinhos de cada dia, no período escolhido: 3 meses, 6 meses, 1, 2, 3 ou 5 anos, só a **sequência atual** ou **desde o começo** (com mais de um ano, uma linha por ano, a mais recente em cima). Passe o mouse num dia para ver quantas contribuições ele teve;
  - **🔥 Sequência atual** de dias seguidos (que continua viva até a meia-noite e avisa quando falta a contribuição de hoje), a **🎯 próxima marca** (1.400, 1.500… dias, com a data), a **🏆 maior sequência**, o total e os dias ativos do período, a média por dia ativo com o melhor dia, e o total desde o começo;
  - a cor dos quadrados é a de destaque do app; o seletor de cor ao lado do período troca, e **Cor do app** volta. **@** troca o usuário (vazio usa o da sessão do GitHub).

  Com a sessão do GitHub ([Importar do GitHub](#-importar-projetos-do-github)), os dados vêm da API GraphQL e incluem as contribuições privadas, como no seu perfil; sem ela, da página pública do perfil (só as públicas). Os anos fechados ficam guardados neste computador e só o ano atual é lido de novo, a cada 30 minutos ou no **↻**.

  Abaixo vem **Para hoje**: até 5 itens numa lista só (revisões vencidas, o que já está em andamento, com aviso dos parados há 7 dias, e as melhores sugestões); a linha inteira abre o estudo. Depois, uma linha de pendências leva à tela que resolve cada uma (revisões, estudos demais em paralelo, flashcards, tópicos e esquecidos). **🎯 Prioridades** (objetivo principal, **🎯 Priorizar com IA** e Foco do momento, em que até 3 áreas sobem na prioridade) e **📊 Mapa por área** ficam recolhidos, com um resumo no título, e lembram se você os abriu.
- **⏱ Foco**: sessões de 25 min (configurável) com pausa; o tempo focado vai para o item e para o histórico da semana.
- **Revisões espaçadas**: ao marcar como estudado, a revisão é agendada para 3, 7, 21 e 60 dias (configurável).

### 📅 Revisão semanal

**Semana**, na barra lateral (ou **Revisão da semana** na busca rápida), fecha a semana em 5 minutos. As semanas vão de segunda a domingo; **‹** e **›** navegam entre elas.

- **Os números**: o tempo de foco (e quanto a mais ou a menos que a semana anterior), os dias com foco, os estudos concluídos e salvos, as anotações, os cartões revisados e os commits (do [quadro do GitHub](#painel-foco-e-revisões), sem ir à internet).
- **Foco por dia**: uma barra por dia, com um ponto verde nos dias com commit; abaixo, os estudos concluídos e os projetos que andaram.
- **Reflexão**: *O que foi bem?*, *O que travou?* e *O que muda na próxima semana?*. O texto se salva sozinho.
- **🎯 Prioridades da próxima semana**: até 3 estudos (menos prioridades, mais foco).
- **✓ Concluir a revisão** marca a semana. As prioridades passam a aparecer no Painel, no cartão **📅 Semana**, durante a semana seguinte (riscadas quando estudadas).
- **O lembrete**: de sexta a segunda, enquanto a semana não foi revisada, o Painel mostra **Feche a semana de…** e a **Semana** da barra lateral ganha um ponto.
- **Revisões anteriores** ficam numa lista no pé da tela. As revisões vão junto na sincronização com o workspace e no backup.

### Grafo e projetos

- **Grafo**: áreas, subcategorias, estudos e projetos, com as ligações entre estudos. Arraste, use a roda do mouse (ou **＋**, **−** e **⤢** no canto) para zoom, clique para ver detalhes e dê duplo clique para abrir. A busca destaca o que combina e <kbd>Enter</kbd> vai de um resultado ao próximo; **👁 Exibir** escolhe se aparecem estudos, subcategorias, projetos e descartáveis. Teclas: <kbd>+</kbd> e <kbd>−</kbd> (zoom), <kbd>0</kbd> (enquadrar) e <kbd>Esc</kbd> (fechar os detalhes). O layout fica salvo neste navegador: ao voltar, o mapa reaparece onde estava, sem recalcular tudo. Bibliotecas com milhares de estudos continuam fluidas (simulação Barnes–Hut com tempo limitado por quadro, só o que está na tela é desenhado, rótulos sem sobreposição).
- **Projetos**: junte estudos de referência, tarefas e notas; **Planejar com IA** pede escopo de MVP, stack, estrutura e marcos; **Baixar README.md** gera o README com objetivo, tecnologias, roadmap e referências; **Criar repositório** abre o GitHub com nome e descrição preenchidos. Cada projeto do GitHub também tem **Clonar…**, **Atualizar** e **Abrir no VS Code** (veja [Clonar, atualizar e abrir no VS Code](#-clonar-atualizar-e-abrir-no-vs-code)) e o painel [🧪 Análise do código](#-análise-do-código-de-cada-projeto). No topo da tela fica a sua [📈 evolução técnica](#-evolução-técnica-a-nota-do-seu-código).

### 📈 Evolução técnica: a nota do seu código

No topo de **Projetos**, a IA dá uma nota de 0 a 100 ao **código** dos projetos que você escolhe, para a pergunta que você fizer, e o painel mostra a sua evolução avaliação após avaliação, como num painel de dados. README, licença, CI e outras configurações do repositório não contam: o que pesa é o código. Todo projeto escolhido vale igual: um repositório de estudo, exercício, laboratório ou prova de conceito conta tanto quanto um projeto "real", e não existe projeto concluído ou em andamento: vale o código como ele está.

- **Os projetos:** **🗂 Escolher os projetos…** abre a lista dos seus projetos, com busca, filtros (com repositório, código analisado, escolhidos), a linguagem principal, o período do último commit (3 meses, 6 meses, 1 ano ou 2 anos), a ordem (**Mais recentes**, pelo último commit, nota do código ou nome), **Marcar os da lista** e **Limpar**. Escolha os que mostram o que você sabe fazer hoje: de 5 a 15 costuma dar a avaliação mais precisa (com mais, o pedido resume cada um para caber). A escolha vai junto na sincronização. Sem nenhum escolhido, **Avaliar** abre a lista primeiro.
- **A pergunta:** fica no painel e dá para mudar a qualquer hora (por exemplo, "Como eu me saio de 0 a 100 como dev backend?" ou "…para tech lead?"). As perguntas já feitas aparecem como sugestão no campo.
- **Avaliar:** **✨ Avaliar com Claude** (ou **ChatGPT**, ou <kbd>Enter</kbd> no campo da pergunta; na busca rápida, <kbd>Ctrl</kbd>+<kbd>K</kbd>, **Avaliar o meu código com IA**). Antes de perguntar, a Sinapse [analisa o código](#-análise-do-código-de-cada-projeto) dos escolhidos que ainda não têm a análise e lê no GitHub os trechos que ela apontou (as funções mais longas e mais complexas); o painel mostra a etapa, com **Cancelar**. Depois abre a IA no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), numa conversa nova, e envia o pedido:
  - a pergunta e o seu objetivo principal;
  - cada projeto escolhido: a nota e as dimensões da análise do código, os achados (com arquivo e linha), a revisão da IA do código (se houver), os trechos de código, a descrição e os estudos ligados (sem status de concluído ou em andamento, nem as tarefas);
  - o que você já estudou, em poucas linhas (os estudos pesam menos que o código);
  - a avaliação anterior da mesma pergunta, com as notas por projeto e os projetos que entraram ou saíram desde ela.

  Todos os escolhidos entram; os de mais evidência ganham mais detalhe (os trechos de código) até o limite de caracteres. A IA responde com um bloco JSON, e a Sinapse lê dele a nota, de 5 a 8 dimensões escolhidas para a pergunta (para dev backend: arquitetura e design, qualidade do código, complexidade, tratamento de erros, dados e persistência, testes e segurança no código; a sigla que a IA dá a cada uma só liga a dimensão entre as avaliações e não aparece na tela), a nota de cada projeto, o resumo, os pontos fortes, o que falta e os próximos passos. Com a resposta na tela, **✓ Usar a resposta** não espera a IA terminar.
- **O painel:** os filtros (**Pergunta**, **Período**: 30 dias, 90 dias, 12 meses ou tudo, e **IA**) valem para tudo embaixo e ficam guardados neste computador.
  - **Indicadores:** a nota (com a variação desde a anterior da mesma pergunta), a **tendência** em pontos por mês (a reta dos mínimos quadrados, com o R²; com menos de 14 dias entre a primeira e a última, só a variação), média ± desvio-padrão (com mínimo, máximo e mediana), a dimensão mais forte, a que mais precisa melhorar (com o nome por extenso) e a média da análise automática do código dos projetos avaliados.
  - **Evolução:** o gráfico no tempo, com a nota geral, a análise do código (tracejada) e cada dimensão (ligue e desligue em **Exibir**, com os nomes por extenso; a escolha, até tudo desmarcado, fica guardada), a reta da tendência e o cursor com os valores de cada série.
  - **Dimensões:** a barra de cada uma, a marca da avaliação comparada (**comparar com**: a anterior, a primeira do filtro ou qualquer outra), a diferença e a linha dela no tempo.
  - **Projetos avaliados:** a nota da análise do código na hora, a nota da IA, a diferença e o comentário de cada projeto, e os que entraram ou saíram.
  - **Mapa de calor:** as dimensões nas linhas e as avaliações nas colunas, na intensidade da cor de destaque.
  - **Análise da IA:** numa faixa da largura toda, logo abaixo do gráfico: o resumo e a evolução numa linha de leitura confortável e, lado a lado, os pontos fortes, o que falta e os próximos passos (um embaixo do outro no estreito).
  - **Histórico:** ordene por data ou nota, clique numa linha para ver aquela avaliação em tudo (também no gráfico e no mapa), e o × exclui. A avaliação mostrada também sai com **🗑 Excluir**, no cartão da análise, ou **⋯ → Excluir a avaliação mostrada**. **⬇ CSV** exporta as avaliações do filtro (uma por linha, as dimensões em colunas, separado por `;`), para abrir no Excel ou numa planilha.
  - **▾** recolhe o painel até só os indicadores.
- **O prompt:** em **⋯ → ✎ Editar o prompt** (ou **Configurações → 📈 Avaliação técnica**) fica o modelo inteiro, com as variáveis `{{pergunta}}`, `{{data}}`, `{{objetivo}}`, `{{anterior}}`, `{{qtd_projetos}}`, `{{projetos}}` e `{{estudos}}`, e **Restaurar o modelo padrão**. Mude o tom, a escala ou as dimensões, mas mantenha o pedido do bloco JSON com `"overall"` e as `"dimensoes"`: é dele que a Sinapse tira a nota. Quem nunca editou um modelo padrão de antes (o da carta do FIFA ou o que dava menos peso a projetos de estudo) passa a usar o novo sozinho. **⧉ Copiar o prompt** (com os trechos de código) serve para perguntar em outra IA, e **📋 Colar a resposta da IA** guarda a resposta trazida de lá.
- **Onde fica:** o histórico (até 200 avaliações, com os projetos avaliados e a nota de cada um) vai junto no backup e na [sincronização do workspace](#-dados-no-workspace-e-git). Uma avaliação excluída também some das outras máquinas. As avaliações de antes continuam no histórico e nos gráficos.

### 🧭 Roadmap Dev Sênior

Em **Roadmap** fica um plano de estudo com 42 conhecimentos em 8 trilhas e 7 etapas e cerca de 420 subtópicos, montado a partir das tasks de `docs/tasks` e do que o mercado cobra de um dev sênior que escreve código à mão e decide arquitetura sem depender de IA. **⋯ → Sobre este roadmap** mostra de onde a lista vem. O conteúdo vem da pasta de dados do workspace (precisa do host local na primeira abertura; depois a última leitura fica guardada).

- **🕸️ Grafo**: os conhecimentos da esquerda para a direita, na ordem de estudo. O tamanho do nó é a importância (★★★ essencial, com anel; ★★ importante; ★ diferencial), a cor é a trilha, a seta sai do que se estuda antes e a linha discreta liga assuntos relacionados. Clicar num nó destaca de onde ele vem e o que ele libera e mostra um cartão com o resumo; **📖 Abrir para estudar**, <kbd>Enter</kbd> ou duplo clique no nó abre a tela de estudo. Dá para arrastar os nós (o desenho fica salvo neste navegador) e **↻** volta ao layout original. Quando o roadmap ganha ou perde conhecimentos, ou um pré-requisito muda, o grafo recomeça do desenho em camadas, para os nós novos não caírem fora do lugar.
- **📋 Trilha**: a mesma ordem em lista, etapa por etapa, com o que ainda está travado por pré-requisito (🔒) e quantos subtópicos de cada conhecimento já foram estudados. Clicar num conhecimento abre a tela de estudo dele.
- **🎯 Nota de importância**: cada conhecimento tem uma nota de 0 a 10, com o motivo, dentro da faixa do seu nível (★★★ de 8 a 10, ★★ de 5 a 7, ★ de 2 a 4). Ela aparece como **🎯 9** na trilha, no cartão do grafo e no topo da tela de estudo, e desempata a ordem de estudo dentro da mesma etapa e do mesmo nível. **⋯ → Sobre este roadmap** explica como as notas foram dadas.
- **Tela de estudo**: cada conhecimento abre em tela inteira, com endereço próprio (`#/roadmap/<conhecimento>`). No topo ficam o status, o conhecimento anterior e o próximo na ordem de estudo e o aviso do que convém estudar antes. **📝 Anotações** abre as suas notas ao lado do conteúdo, em qualquer aba; elas são as notas do tópico na biblioteca. <kbd>Esc</kbd> volta ao roadmap, no ponto de onde você saiu. O conteúdo fica em cinco abas:
  - **🧭 Visão geral**: o plano de estudo (ler o artigo, praticar os subtópicos, revisar e aprofundar), o briefing, as conexões com outros conhecimentos e onde o assunto aparece nas suas tasks.
  - **📝 Artigo**: um artigo próprio (de 10 a 12 minutos de leitura nos essenciais e de 6 a 8 nos demais), escrito por IA a partir de trechos dos livros de `books/`, em coluna de leitura e com o índice das seções ao lado. Cada citação abre o PDF na página citada, para conferir na fonte, e a seção "O que os livros do workspace não cobrem" diz o que precisa vir de outras referências.
  - **☑ Subtópicos**: cerca de 10 por conhecimento, em três níveis (intermediário, avançado e especialista). Cada um diz o que estudar, traz uma **prova de domínio** (um exercício feito à mão) e aponta os capítulos dos livros que tratam do assunto. Marcar a caixa registra o progresso. **🕸️ Ver no grafo** desenha os subtópicos, uma coluna por nível: clique num nó para ir ao subtópico e dê duplo clique para marcá-lo.
  - **⚡ Revisão**: o resumo de 5 minutos e de 12 a 16 flashcards. **🃏 Revisar** abre a revisão espaçada só deste conhecimento, e o **autoteste** lista as perguntas para responder de cabeça e conferir. O resumo e os flashcards de todos os conhecimentos aparecem em **Dias cansados** (veja [Para dias cansados](#-para-dias-cansados)). Quando o arquivo do estudo muda depois que o conhecimento foi para a biblioteca, a aba mostra **↻ Atualizar dias cansados**, e a atualização mantém o progresso dos cartões.
  - **📚 Livros e referências**: os PDFs da pasta `books/` do workspace com os capítulos relevantes (clicar num capítulo abre o PDF no Chrome, na página do capítulo; **📥 Biblioteca** copia o PDF para a Sinapse, para ler com destaques, notas, progresso e texto pesquisável, já ligado ao conhecimento), os livros de referência que não estão no workspace, pelo menos 4 artigos, cursos em inglês e em português e as fontes primárias (documentação oficial, especificação ou palestra de referência). **＋ Biblioteca** salva o material como estudo ligado ao conhecimento.
- **Progresso**: escolher **A estudar**, **Estudando** ou **Estudado**, ou marcar um subtópico, leva o conhecimento para a biblioteca como tópico (id fixo, igual em todas as máquinas), com os subtópicos como aulas e as conexões, referências e livros nas notas. É nesse tópico que ficam as suas anotações, fontes e flashcards; o roadmap só lê o status e as aulas dele. O tópico nasce com a nota de importância do conhecimento (os que já estavam na biblioteca recebem a nota ao abrir o Roadmap, sem contar como edição). O percentual pesa a importância e **Próximos passos** mostra o que está em andamento e o que já foi liberado pelos pré-requisitos.
- **⋯**: **Recarregar do workspace** relê os arquivos do roadmap (depois de editar à mão, sem precisar de commit), **Levar tudo para a biblioteca** cria os tópicos que faltam e **Baixar em Markdown** gera o mesmo arquivo de [`docs/learning-roadmaps/2026-11-23-roadmap-dev-senior.md`](../../docs/learning-roadmaps/2026-11-23-roadmap-dev-senior.md).

O roadmap é dado, não código: fica no repositório `sinapse-dados` e pode ser editado à mão (o README de lá descreve cada arquivo). O `.md` de estudo é gerado, não editado.

```powershell
cd tools\estudoteca
npm test             # contrato do conteúdo, grafo, progresso, sincronização, host, repositórios dos projetos e se o .md está em dia
npm run roadmap:md   # valida o roadmap e regrava o .md em docs\learning-roadmaps
npm run books        # cria no catálogo (docs\estudoteca\books.json) as entradas dos PDFs novos de books\
```

Os comandos usam só o Node (sem instalar pacotes). A validação recusa ligação com nó inexistente, ciclo de pré-requisitos, link repetido, conhecimento com menos de 2 artigos, sem curso em inglês e em português, sem fonte primária, sem livro ou com menos de 8 subtópicos, capítulo que não existe no catálogo e briefing com menos de 50 linhas. No estudo escrito por IA, recusa conhecimento sem estudo, artigo com menos de 2.000 palavras nos essenciais ou 1.000 nos demais, resumo com menos de 100 palavras, menos de 10 flashcards, menos de 2 citações de livro e citação de livro fora do catálogo ou de página que o PDF não tem. Ela não confere se a frase citada está mesmo na página: ao editar uma citação, abra o PDF e confira. `npm run books` lê o sumário de cada PDF novo (capítulo e página); confira o resultado e ajuste id, título e capítulos à mão.

### 🗂 Dados no workspace e Git

Há dois jeitos de sincronizar: pelo **link do repositório e um token**, direto pela API do GitHub (`extension/lib/github-workspace.js`), ou pelo **host local**, com o Git e um clone nesta máquina. Com o link, ele é quem vale. As regras de mesclagem são as mesmas; as diferenças do link: cada sincronização é um commit por cima da versão do GitHub (se outro aparelho enviar um no meio, ela puxa e mescla de novo), os livros são baixados quando você os abre, e o token fica só no navegador (fora dos backups e do repositório).

Com o host local instalado, os dados da Sinapse moram no workspace (o repositório `sinapse-dados`, com os dados na raiz; num workspace com outras coisas, numa pasta como `docs/estudoteca`), em arquivos que o Git versiona bem: um JSON por estudo, por projeto, por anotação e por texto capturado, além do roadmap e do catálogo de livros.

**🔄 Sincronizar** (na barra lateral e em **Configurações → Workspace e Git**) faz, em ordem:

1. `git pull` na branch atual do workspace.
2. Mescla na biblioteca o que mudou na pasta, com as mesmas regras do backup: vale a edição mais recente, notas diferentes são juntadas e nada se perde.
3. Grava na pasta o que mudou aqui.
4. `git commit` só da pasta de dados. O que mais estiver alterado ou preparado no workspace fica como está.
5. `git push`.

**⬇ Só puxar** faz os passos 1 e 2; **⬆ Só enviar** faz do 2 ao 5. Nada roda sozinho: só quando você clica.

| Situação | O que acontece |
|---|---|
| O mesmo estudo foi editado em duas máquinas | A mesclagem é feita pela extensão, não pelo Git. Se o `git pull` acusar conflito num arquivo da biblioteca, o host fica com a versão de fora e a extensão mescla com a daqui, que continua na base dela |
| Conflito fora da biblioteca (outro arquivo do workspace) | O merge é cancelado e a mensagem lista os arquivos. Resolva no Git e sincronize de novo |
| Estudo excluído numa máquina | O arquivo vira uma marca de exclusão, e a outra máquina exclui também. Se o estudo foi editado lá depois da exclusão, ele volta |
| A branch tem outros commits ainda não enviados | O push envia todos, como qualquer `git push`. O painel avisa quantos são |
| Roadmap editado à mão no VS Code | Entra no commit da próxima sincronização, e **Roadmap → ⋯ → Recarregar do workspace** mostra a mudança na hora |
| Sem remoto ou sem rede | O commit fica local; o push dá erro com a mensagem do Git, e a próxima sincronização envia |

O que vai para o Git: estudos, notas, destaques, flashcards, projetos, anotações por voz, categorias, progresso e, se a opção estiver ligada, os textos capturados (artigos, transcrições e texto dos PDFs). O que não vai: PDFs, vídeos e áudios guardados na extensão (use o backup .zip), o token e o link do GitHub e as opções do host.

Em **Configurações → Workspace e Git** dá para mudar a pasta de dados, a pasta dos livros, a pasta dos repositórios (onde os projetos são clonados), a mensagem do commit, travar a sincronização numa branch e desligar os textos capturados. As opções ficam nesta máquina, em `host/config.json`. O caminho do workspace só muda rodando o `install.ps1` de novo (`-Workspace`, `-DataDir`, `-BooksDir`); `host\uninstall.ps1` remove o registro.

O host é um programa Node que o Chrome inicia quando a extensão pede (native messaging). Ele só lê e grava dentro do workspace configurado, só aceita gravação de JSON em `<dados>/library`, só lê PDFs da pasta dos livros, só clona, atualiza e abre no VS Code repositórios que estão dentro do workspace e só responde à extensão cujo ID está no registro. O ID de uma extensão carregada sem compactação vem do caminho da pasta: o `install.ps1` calcula o de `tools\estudoteca\extension`; se a extensão foi carregada de outro lugar, a tela mostra o comando com `-ExtensionId`. Fora do workspace, o host só lê, para o tema, a cor de destaque do Windows no registro do usuário e o papel de parede: o caminho vem do registro e o arquivo só é entregue se for uma imagem. Para a [voz das respostas](#voz-das-respostas-neural-no-computador), ele instala o Piper e as vozes em `%LOCALAPPDATA%\Estudoteca\tts` (só vozes com nome no formato do Piper) e fala até 600 caracteres por vez; para o [player de leitura](#-ouvir-um-estudo-leitura-em-voz-alta), mantém um processo do Piper aberto enquanto ele é usado (fecha depois de 3 min parado) e devolve o áudio de cada trecho à extensão.

### 📱 No celular (Android)

O [app Android](android/README.md) usa a mesma pasta de dados pelo GitHub, sem clone: biblioteca (com o texto capturado), anotações por voz, revisão de flashcards e aulas. O que você muda no celular vai num commit para a branch do workspace; o **🔄 Sincronizar** daqui traz e mescla com as mesmas regras de duas máquinas.

### Aparência: OpenDyslexic, fundo translúcido e a cor do Windows

A interface segue o macOS em versão minimalista, com um pouco do Notion:
- neutros sem matiz e uma cor só de destaque;
- controles discretos: botões sem moldura, abas e filtros em pílula, controle segmentado, menus e avisos translúcidos;
- ícones monocromáticos que herdam a cor do texto.

Títulos ficam em negrito; o resto, não. Nada fica em caixa-alta, porque palavras inteiras em maiúsculas perdem o contorno e ficam mais difíceis de ler com dislexia.

- **Barra de título:** a do VS Code (veja [Organizar](#organizar)), com as cores e os glifos do Windows 11: da cor da barra lateral, com a busca do meio numa caixa discreta e os menus com a marca de escolhido e o atalho à direita.
- **Barra lateral:** no estilo da navegação do Windows 11:
  - o botão **Adicionar** na cor de destaque;
  - os ícones do Segoe Fluent Icons;
  - o item atual com fundo sutil e uma pílula da cor de destaque à esquerda.
- **Fundo translúcido:** como o Mica do Windows 11. O papel de parede, que o host local lê e a extensão reduz e desfoca numa imagem de uns 5 KB, fica atrás das janelas do app e da anotação, alinhado com o lugar em que ele está na tela. Por cima vai uma camada da cor do tema. A barra de título e a barra lateral ficam direto sobre esse fundo; o conteúdo, numa camada um pouco mais clara, com o canto de cima arredondado. Barras fixas desfocam o que passa por baixo, e diálogos, menus e avisos continuam quase opacos. O papel de parede é conferido ao abrir e ao voltar para a janela (no máximo a cada 5 min). Sem o host, o fundo é um degradê da cor de destaque. **Configurações → Aparência e abas → Fundo → Sólido** volta ao fundo liso. O painel lateral, dentro do Chrome, fica sempre sólido.
- **Fonte:** [OpenDyslexic](https://opendyslexic.org) por padrão, em toda a interface, no leitor e nos rótulos do grafo (SIL Open Font License 1.1, licença em `extension/fonts/opendyslexic/OFL.txt`). Ela é bem mais larga que as fontes comuns: os tamanhos do CSS são calibrados pela altura das letras minúsculas (`font-size-adjust`), e o tamanho do leitor continua no **A−/A+** e em **Configurações → Estudo, foco e revisões**. Se ela pesar demais, **Configurações → Aparência e abas → Fonte → Normal** troca pela fonte do Windows (Segoe UI Variable no Windows 11, Segoe UI no 10), no tamanho natural, na tela principal, no painel lateral e na janela de anotação; nesse modo a OpenDyslexic nem é carregada.
- **Telas largas (ultrawide):** as telas se ajustam à largura da área de conteúdo (não da janela: recolher a barra lateral também conta).
  - Biblioteca e Projetos ganham colunas.
  - O Painel vira duas colunas: "Para hoje" à esquerda; pendências, prioridades e mapa por área à direita.
  - As Configurações viram duas a quatro colunas.
  - Na página de um estudo, o painel de notas fica mais largo.
  - Na aba Estudar, o texto vira um livro aberto (duas páginas lado a lado, no centro), com sumário e notas nas margens.
- **Cor:** a cor de destaque, usada no item selecionado da barra lateral, nos botões principais, nos links, no anel de foco, nos menus, e no quadro de contribuições. Por padrão é a do Windows (**Configurações → Personalização → Cores → Cor de ênfase**): o host local lê a cor e a paleta no registro, relidas ao abrir e ao voltar para a janela (no máximo a cada 30 s); sem o host, fica o azul padrão do Windows. Em **Configurações → Aparência e abas → Cor de destaque** dá para escolher outra: uma das cores do macOS (azul, roxo, rosa, vermelho, laranja, amarelo, verde e grafite) ou qualquer uma em **Outra…**; **Windows** volta a seguir o sistema. A cor escolhida é sincronizada com as outras máquinas, vira uma paleta de 7 tons e muda na hora no app, no painel lateral e na janela de anotação. Em cada tema, a extensão escolhe o tom que se lê com contraste de 4,5:1 sobre o fundo e o texto (branco ou preto) que fica legível sobre a cor.
- **Tema:** escuro, claro ou o do sistema, em **Configurações → Aparência e abas**. O último tema, a última fonte, o último fundo e a última cor ficam guardados para a tela abrir já com eles, sem piscar.
- **Ícone:** um S que liga dois pontos, como uma sinapse liga dois neurônios, em degradê néon (do ciano ao rosa) sobre um quadrado arredondado escuro. O desenho fica em `extension/icons/icon.svg`, com uma versão simplificada para 16 e 32 px em `icon-small.svg` (sem o brilho, com o traço mais grosso). Os PNGs da extensão e o `.ico` do app de desktop saem deles. Na barra de tarefas, o ícone e o nome vêm do atalho do app (veja [App na área de trabalho](#app-na-área-de-trabalho)).

### ⚡ Desempenho: PC forte, mediano ou fraco

Em **Configurações → ⚡ Desempenho** (também no menu **Exibir** e na busca rápida), um perfil para a Sinapse rodar bem em qualquer computador. Ele é deste computador: não vai na sincronização nem no backup. **Automático**, o padrão, escolhe pelo hardware que o Chrome informa: até 4 núcleos ou 4 GB de memória, **PC fraco**; menos de 8 núcleos ou de 8 GB, **PC mediano**; senão, **PC forte**. A troca vale na hora, em todas as janelas abertas.

| | PC forte | PC mediano | PC fraco |
| --- | --- | --- | --- |
| Desfoque (vidro) | em tudo | só em menus, avisos e diálogos; as barras fixas ficam quase opacas | nenhum |
| Fundo translúcido (papel de parede) | sim | sim | não: sempre sólido, sem pedir o papel de parede ao host |
| Animações e transições | sim | sim | não (o indicador de carregando continua) |
| Listas longas (estudos, projetos, anotações) | desenhadas de uma vez | só o que está perto da vista | só o que está perto da vista |
| Grafo | até 2x de resolução, 10 passos por quadro, 250 rótulos | 1,5x, 6 passos, 150 rótulos, assenta mais rápido | 1x, 3 passos, 80 rótulos, assenta bem mais rápido |
| PDF em páginas | 2 páginas à frente, 6 guardadas, resolução da tela | 1 e 4, até 1,5x | 1 e 2, 1x |
| Ouvir um estudo | 45 s de voz gerados à frente | 30 s | 15 s |
| Ler o código / atualizar clonados | 2 e 4 por vez | 2 e 3 | 1 e 2 |
| Nota automática da IA ao salvar | sim | sim | não (abre uma aba da IA em segundo plano; o **Priorizar com IA** continua) |

O que mais pesa, medido com a CPU 4x mais lenta (simulando um PC fraco), 400 projetos e 400 estudos: abrir **Projetos** caiu de uns 290 ms (forte) para 175 ms (mediano) e 157 ms (fraco), e a CPU do **Grafo** nos primeiros 4 s, de 1.255 ms para 855 ms e 590 ms. O desfoque das barras fixas pesa na placa de vídeo a cada quadro de rolagem e não entra nessa medição. A escuta do "oi jorge" e a voz neural (uns 200 MB enquanto você ouve um estudo) continuam opcionais em qualquer perfil: num PC fraco, ligue só se precisar.

### App na área de trabalho

No PowerShell, na raiz do workspace: `powershell -ExecutionPolicy Bypass -File tools\estudoteca\desktop\install.ps1`. O script cria o atalho **Sinapse** na Área de Trabalho e no Menu Iniciar, com o ícone da extensão (e apaga os atalhos com o nome antigo, **Estudoteca**). O atalho abre a tela principal numa janela própria do Chrome (`--app`), sem abas nem barra de endereço, no perfil em que a extensão está carregada. O script calcula o ID da extensão pela pasta e acha o perfil sozinho; se ela foi carregada de outro lugar, rode com `-ExtensionId` (e, se preciso, `-ChromeProfile`). Para fixar na barra de tarefas, abra o app e clique com o botão direito no ícone dele na barra → **Fixar**. Se mover a pasta da extensão, rode de novo; `desktop\uninstall.ps1` remove os atalhos.

**Ícone e nome na barra de tarefas:** o Windows agrupa as janelas pelo AppUserModelID, e o Chrome dá um à janela do app. O script grava o mesmo ID nos atalhos (Área de Trabalho, Menu Iniciar e o fixado na barra de tarefas, se houver), e assim a barra de tarefas mostra o ícone e o nome da Sinapse. O ícone fica em `desktop\Sinapse-<código>.ico`. O código muda quando o desenho muda, porque o Windows guarda os ícones pelo caminho do arquivo e só assim troca o antigo. Depois de rodar o script, feche e reabra o app.

A barra de estudo das versões antigas saiu: o script tira o atalho dela, o **Abrir com o Windows** e a configuração.

O app é a própria extensão numa janela: os dados, o painel lateral e a sincronização são os mesmos. Abrir a Sinapse pelo painel ou pelo atalho de teclado com o app aberto leva a essa janela, em vez de abrir uma aba nova.

**Barra de título compacta:** a barra de título do Chrome não pode ser trocada por uma extensão. Por isso, em qualquer monitor (desde que não haja outro logo acima dele), a Sinapse faz assim:
- transforma a janela maximizada numa janela comum do tamanho exato da área de trabalho, com a barra de título do Chrome logo acima dela. A barra fica escondida atrás da barra de tarefas, se ela estiver no topo. Sem nada no topo, ela fica acima da borda da tela, onde não aparece;
- restaurada, a janela fica mais estreita (70% da largura, no centro, até você mudá-la), mas com a altura toda e ainda sem a barra do Chrome. As janelas que o Windows encaixa numa metade ou num terço da tela (<kbd>Win</kbd>+<kbd>←</kbd>, os layouts de encaixe) também perdem a barra do Chrome;
- fica só a [barra de título da Sinapse](#organizar), no jeito da do VS Code, que ganha no fim os botões do Windows 11 (minimizar, maximizar ou restaurar, e fechar, com 46 px de largura, os mesmos glifos e o fechar vermelho ao passar o mouse). Na leitura, eles ficam na ponta direita da barra do leitor, ou na do navegador, quando ele está aberto;
- com o [host local](#instalação), a janela encaixada perde a borda colorida de 1 px e os cantos arredondados do Windows 11, como uma maximizada (senão a borda aparece como uma linha no monitor ao lado). Num monitor tão alto quanto todos os monitores juntos (o do notebook ao lado de um ultrawide mais baixo), o Windows não deixa uma janela comum passar dessa altura com a barra do Chrome acima da tela, e o host estica a janela até a borda de baixo. Sem o host, sobra uma faixa embaixo nesse monitor;
- em escalas como 200%, a barra do Chrome não tem um número inteiro de pixels lógicos: a Sinapse mede a altura dela pelo movimento do mouse e acerta o encaixe sozinha, por escala.

A barra da Sinapse funciona como a barra de título do Windows. Arrastar (fora dos menus, dos botões e da busca) leva a janela junto: encaixada, ela corre na horizontal (maximizada, ela antes fica mais estreita, com o mouse no mesmo ponto da largura); puxada mais de 48 px para baixo, ela se solta do topo e fica livre, só aí com a barra de título do Chrome; e soltar no topo da tela maximiza de novo. O clique duplo maximiza ou restaura. Com outro monitor logo acima (onde a barra de título apareceria), o app fica maximizado normal, com as duas barras. Desligue em **Configurações → Aparência e abas → Barra de título compacta no app**.

### 🐙 Importar projetos do GitHub

Em **Projetos → 🐙 Importar do GitHub**, os seus repositórios (inclusive privados e de organizações) viram projetos com a análise do código de cada um.

1. **Entre** de um destes jeitos:
   - **🔑 Token pessoal (PAT)**, o mais simples: crie um token e cole na tela (**Entrar com o token**). O recomendado é o [fine-grained](https://github.com/settings/personal-access-tokens/new), que pode ser só de leitura: em **Repository access**, **All repositories**; em **Permissions → Contents**, **Read-only**. O [clássico](https://github.com/settings/tokens/new?scopes=repo,read:user&description=Sinapse) abre com os escopos `repo` e `read:user` já marcados (sem `repo`, os privados não aparecem). A Sinapse confere o token no GitHub e mostra até quando ele vale; quando ele expira, é só colar um novo.
   - **🐙 Login pelo navegador** (Device Flow): **uma vez**, crie um OAuth App em [github.com/settings/applications/new](https://github.com/settings/applications/new): nome `Sinapse`, Homepage URL e Authorization callback URL `https://github.com`. Depois de registrar, marque **Enable Device Flow**, salve e cole o **Client ID** em **Configurar o OAuth App…** (não precisa de client secret). Depois, em **Entrar com GitHub**, a extensão mostra um código de 8 letras (já copiado) e abre `github.com/login/device`; cole o código e autorize.
2. Filtre, marque os repositórios e clique em **🔎 Importar e analisar**.

Até 12 estudos da biblioteca que compartilham subcategorias com a stack (ex.: Rust, APIs) são vinculados ao projeto. Um projeto criado à mão também pode ser analisado: basta preencher a URL do repositório.

#### 🧪 Análise do código de cada projeto

A **análise automática** (sem IA, de 1 a 3 s por repositório) lê as linguagens, a árvore de arquivos, os manifestos de dependências, os últimos 100 commits e o **código** de até 40 arquivos (os maiores, um de cada pasta e alguns testes e arquivos de configuração; dependências, código gerado, migrações e builds ficam de fora). Ela mede o código em si, em oito dimensões de 0 a 100:

- **Organização e arquitetura:** pastas e camadas (controller, service, repository, domínio…), arquivos que concentram o código e pastas lotadas;
- **Funções e arquivos enxutos:** o tamanho das funções (os 90% menores e as acima de 60 linhas), arquivos com mais de 400 linhas e funções com muitos parâmetros;
- **Complexidade:** os caminhos de cada função (complexidade ciclomática) e o aninhamento;
- **Duplicação:** trechos de 6 ou mais linhas repetidos (mesmo com nomes e textos diferentes);
- **Tratamento de erros:** erros engolidos (catch vazio, `except: pass`), capturas genéricas, `unwrap()` fora dos testes e erros descartados;
- **Segurança no código:** senhas e chaves no código ou na configuração (`appsettings.json`, `application.properties`, `.env`…), SQL montado concatenando valores, `eval`, comandos pelo shell, TLS desligado e hash fraco;
- **Legibilidade:** linhas longas, código comentado, TODO/FIXME e indentação misturada;
- **Testes:** o tamanho dos testes perto do código (medido pela árvore inteira).

A nota do código é a média ponderada das dimensões medidas (sem nota quando há pouco código). O painel **🧪 Análise do código** do projeto mostra a nota e a evolução dela nas análises, as linguagens e a stack, as barras das dimensões (com o detalhe de cada uma) e os **achados**, do mais grave ao menos, com o link para a linha no GitHub e **＋ Tarefa**, que cria a tarefa da correção no projeto (nada vira tarefa sozinho). As tarefas que a análise antiga criava sozinha (README, licença, tópicos, CI, lint…) e que ainda não estavam feitas saem dos projetos; as feitas ficam. A análise antiga de cada projeto pede **↻ Reanalisar** (ou é refeita sozinha quando o projeto entra numa [avaliação técnica](#-evolução-técnica-a-nota-do-seu-código)).

**🔎 Ler todos**, na barra de **Projetos** (ao lado da busca), lê o código de todos os projetos da lista com repositório no GitHub de uma vez: respeita a busca e o filtro, pergunta se é para ler só os que ainda não têm a leitura atual ou reler todos, lê dois por vez com o progresso num aviso (**Parar** encerra e o que já foi lido fica salvo) e termina com a nota média e os que falharam, com o motivo. Precisa do login no GitHub.

**✨ Revisar com Claude/ChatGPT** lê o código de novo e manda à IA, no [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), as medidas, os achados, a estrutura e os trechos de código (numerados, com o arquivo e as linhas). A IA responde com um bloco JSON (a nota, a nota de cada dimensão e os achados) e a revisão em Markdown (visão geral, pontos fortes, problemas, refatorações e próximos passos), que volta sozinha para o projeto: a nota da IA aparece como uma marca em cada barra, e os achados dela também têm **＋ Tarefa**. O bloco JSON é lido com ou sem as cercas de código (a página da IA pode entregá-lo só com o rótulo "json") e some do texto mostrado: ele vira a nota, as marcas e os achados, nunca texto cru na tela. **📋 Colar a revisão** guarda uma resposta trazida de outra IA.

O token fica só neste navegador (`chrome.storage.local`, fora dos backups) e a extensão só lê: a API REST (GET) e consultas de leitura da API GraphQL, que traz o texto dos arquivos de código em poucos pedidos. O GitHub não tem escopo só de leitura para OAuth Apps nem para o token clássico: para ler repositórios privados, eles pedem o escopo `repo` (o token fine-grained pode ser só de leitura). **Sair** apaga o token deste navegador; para revogar o acesso, remova o app em [github.com/settings/applications](https://github.com/settings/applications) ou apague o token em [github.com/settings/tokens](https://github.com/settings/tokens).

### 💻 Clonar, atualizar e abrir no VS Code

Com o host local instalado, cada projeto com repositório no GitHub mostra onde está o clone neste computador e três ações: **Clonar…**, **Atualizar** e **Abrir no VS Code**. Elas ficam no rodapé de cada cartão em **Projetos** e no painel **💻 No computador** da página do projeto, que mostra também a branch, os arquivos alterados, os commits a enviar e a receber (contados pelo último fetch) e o último commit. No topo da página do projeto, o botão principal é **⬇ Clonar projeto** enquanto o repositório não está no workspace e **💻 Abrir no VS Code** quando já está (com o repositório já no GitHub, **🐙 Criar repositório** sai do topo).

- **Onde está o clone:** ao abrir **Projetos**, o host procura os repositórios Git no workspace inteiro (sem entrar em `node_modules`, `bin`, `obj`, `dist` e outras pastas geradas) e liga cada projeto ao clone pelo remoto do GitHub (`dono/nome`, em qualquer remoto, https ou ssh), como a skill `workspace-clone-github-projects`. O projeto que é o próprio workspace abre no VS Code, mas é atualizado pelo **🔄 Sincronizar**. **↻ Procurar de novo** refaz a busca depois de clonar por fora.
- **Clonar…** pergunta a pasta de categoria dentro da pasta dos repositórios (padrão `Projetos`; dá para criar uma nova, e pastas que já são repositórios não entram na lista) e roda `git clone https://github.com/<dono>/<nome>.git`. Pasta de destino que já existe nunca é sobrescrita, repositório já clonado em outro lugar não é clonado de novo, e no fim o host confere se o `origin` do clone é o repositório pedido.
- **Atualizar** segue a skill `workspace-update-projects`: `git fetch --prune` e avanço da `main` (ou `master`) só por fast-forward. Se ela for a branch atual, por `git merge --ff-only`, que recusa sobrescrever alterações locais; se não for, a branch avança sem trocar a branch atual nem mexer nos arquivos. Commits locais não enviados, histórico divergente, rebase em andamento ou remoto sem `main` e `master` deixam tudo como está. O resultado fica no cartão: **Atualizado**, **Em dia**, **À frente**, **Divergente**, **Ignorado** ou **Falha**.
- **⤓ Atualizar todos**, no topo da lista, faz o mesmo em todos os projetos clonados que a busca e o filtro mostram, quatro por vez, com **Parar**. No celular, o ↻ da aba Projetos pede o mesmo ao PC, que o faz com a Sinapse aberta. Os dois também leem do GitHub a data do último push de cada projeto. Os que pedem atenção ficam no filtro **Com aviso**.
- A primeira tela do app mostra a **🔥 sequência** de dias seguidos com commit (a do Painel). O celular a lê do GitHub e junta com o que o PC envia, que inclui os repositórios privados; tocar no cartão lê de novo.
- **Abrir no VS Code** abre a pasta do clone numa janela do VS Code (o `Code.exe` ao lado do comando `code` do PATH ou o da instalação padrão).

O Git roda sem perguntar nada: se um repositório privado pedir login, a ação falha com a mensagem do Git em vez de abrir uma janela. Clonar e atualizar usam a credencial do GitHub que o Git desta máquina já tem (Git Credential Manager ou `gh auth setup-git`).

## Backup em arquivo

Para manter duas máquinas iguais no dia a dia, use [Dados no workspace e Git](#-dados-no-workspace-e-git). O backup em arquivo serve para levar tudo de uma vez, inclusive PDFs, vídeos e áudios, que não vão para o Git. Em **Configurações → Backup em arquivo**:

- **💾 Backup geral (salvar tudo)**, também no menu **Arquivo** e na busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd>): um clique baixa `sinapse-backup-geral-AAAA-MM-DD.zip` com tudo: estudos, textos salvos (artigos, transcrições e texto dos PDFs), PDFs, vídeos e áudios, anotações, projetos, avaliações, configurações (tema, cor, voz, prompts…) e, em `sinapse-extra.json`, as preferências das telas (painéis do Painel, posições do grafo, largura da barra lateral, filtros da evolução), a escuta da voz e as exclusões que a sincronização respeita. Não vão: a sessão do GitHub (o token, por segurança: entre de novo depois de restaurar), os caches (contribuições, roadmap) e o que é deste monitor (posição da janela, papel de parede). Ele volta pelo **Importar backup**: **Substituir tudo** deixa a máquina igual ao backup; **Mesclar** junta os dados e traz só as preferências que ainda não existem aqui.
- **Exportar com opções → Completo (.zip)** baixa `sinapse-backup-AAAA-MM-DD.zip` com os dados (`estudoteca.json`) e os arquivos (PDFs, vídeos e áudios, em `files/`). **Só dados (.json)** é bem menor, mas os arquivos ficam só na máquina de origem. Com **Incluir textos salvos**, vão também artigos, transcrições e o texto dos PDFs.
- **Importar backup → Mesclar** (aceita .zip e .json) junta com a base atual sem apagar nada: itens iguais (mesmo id, mesma URL ou, para arquivos sem link, o mesmo PDF) ficam com a versão editada por último (só abrir um estudo, ver um material ou revisar cartões não conta como edição), notas e resumos diferentes são concatenados, destaques, subcategorias, ligações e materiais são unidos, cada material fica com a sua edição mais recente (um resumo editado nas duas máquinas guarda as duas versões) e cada flashcard fica com a revisão mais recente. Importar o mesmo arquivo de novo não muda nada.
- **Importar backup → Substituir tudo** apaga a base da máquina e deixa igual ao arquivo (as configurações do arquivo, como a cor e o objetivo, valem na hora).

Se você importar um .json, os itens com arquivo mostram **📎 Anexar o arquivo** ao abrir: escolha o mesmo PDF e tudo (notas, destaques, materiais) continua valendo.

## Automação futura (Gemini Notebook)

Hoje o caminho é manual porque o Gemini Notebook de contas pessoais não tem API pública. Para automatizar depois:

- **API do Gemini Notebook Enterprise** (Google Cloud, em pré-visualização e com licença): cria cadernos e adiciona fontes por chamadas HTTP; confira na documentação quais recursos do Estúdio ela já gera.
- **Automação de navegador** (por exemplo, Playwright com o seu perfil logado) dirigindo a interface do Gemini Notebook, que pode mudar sem aviso.

Nos dois casos, a Sinapse já tem a "costura": cada envio grava `item.notebook = { url, requestedAt }` (a fila do que você pediu) e os resultados entram como **pacote de materiais**, importado em **Configurações → Importar backup** (.json, ou .zip com os vídeos e áudios em qualquer pasta e o JSON como `estudoteca.json`):

```json
{
  "app": "estudoteca",
  "kind": "materials",
  "items": [
    {
      "match": { "sha256": "<impressão digital do PDF>", "url": "https://...", "id": "itm_..." },
      "notebookUrl": "https://notebook.google.com/notebook/...",
      "materials": [
        { "id": "nb-cap3-cards", "kind": "flashcards", "title": "Cap. 3", "cards": "P: ...\nR: ..." },
        { "kind": "summary", "title": "Resumo", "text": "## Em uma frase\n..." },
        { "kind": "video", "title": "Vídeo curto", "file": "videos/cap3.mp4", "mime": "video/mp4", "durationSec": 62 }
      ]
    }
  ]
}
```

O item é encontrado por `id`, `url` ou `sha256` (basta um; o `sha256` e o `id` aparecem no backup). `cards` aceita a lista `[{ "q", "a" }]` ou texto em qualquer formato de flashcards aceito. `origin` padrão é `notebook` e `tired` padrão é `true`. Repetir o `id` de um material substitui o anterior (o vídeo ou áudio antigo é apagado); nos flashcards, cartões com a mesma pergunta mantêm o progresso da revisão. Itens não encontrados são listados ao fim da importação.

## Atalhos

| Atalho | Ação |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Abrir o painel lateral |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Salvar a aba atual |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> | Abrir a tela principal |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>9</kbd> | Anotação por voz, de qualquer programa do Windows (atalho global; veja [Anotações por voz](#-anotações-por-voz)) |
| “oi jorge” (falado) | O mesmo, sem tecla, com a escuta ligada (veja [“Oi, Jorge”](#oi-jorge-a-anotação-pela-voz-sem-tecla)) |
| <kbd>/</kbd> | Buscar (na Biblioteca, nas Anotações, no Grafo e no Roadmap, vai para a busca da própria tela) |
| <kbd>Ctrl</kbd>+<kbd>K</kbd> | Busca rápida: telas, ações, estudos e projetos (na tela principal) |
| <kbd>Ctrl</kbd>+<kbd>\</kbd> | Recolher ou mostrar a barra lateral |
| <kbd>Ctrl</kbd>+<kbd>,</kbd> | Configurações |
| <kbd>Alt</kbd>+<kbd>←</kbd> <kbd>Alt</kbd>+<kbd>→</kbd> | Voltar e avançar entre as telas (também nas setas da barra de título) |
| <kbd>←</kbd> <kbd>→</kbd> <kbd>Home</kbd> <kbd>End</kbd> | Numa aula do curso: passo anterior, próximo, primeiro e último |
| <kbd>T</kbd> <kbd>N</kbd> <kbd>W</kbd> <kbd>C</kbd> <kbd>P</kbd> <kbd>B</kbd> <kbd>−</kbd> <kbd>+</kbd> <kbd>F</kbd> <kbd>R</kbd> <kbd>[</kbd> <kbd>]</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>Esc</kbd> | Na leitura da aba Estudar: sumário, notas, largura, livro ou rolagem, páginas ou texto (PDF), navegador ao lado, letra, foco, foco no parágrafo, seção anterior e próxima, rolar (com o foco no parágrafo, o próximo e o anterior) e sair |
| <kbd>→</kbd> <kbd>←</kbd> <kbd>PgDn</kbd> <kbd>PgUp</kbd> espaço <kbd>Home</kbd> <kbd>End</kbd> | Na leitura como livro: próxima página, página anterior, começo e fim |

Para trocar, use `chrome://extensions/shortcuts` (há um botão em **Configurações**).

## Permissões e privacidade

Tudo fica na máquina: dados e textos no `chrome.storage.local` (as imagens de um `.md` importado ficam dentro do texto dele), arquivos (PDFs, vídeos e áudios) no IndexedDB da extensão. Nada é enviado a servidores próprios; a rede é usada só para buscar as páginas e as transcrições que você salva, para ler os seus repositórios na API do GitHub quando você importa, reanalisa, revisa ou avalia um projeto, para o Git clonar e atualizar os repositórios dos projetos quando você pede e para abrir o Claude, o ChatGPT ou o Gemini Notebook quando você pede. A exceção é a **🎯 Nota da IA ao adicionar** (ligada por padrão; desligue em **Configurações → IA**): ao salvar, a IA padrão recebe título, tipo, área, status e um trecho da descrição dos conteúdos novos, nunca os textos salvos nem os arquivos. A **📈 avaliação técnica** e a **🧪 revisão do código** só perguntam quando você pede, e mandam à IA a análise do código e trechos dele (dos projetos escolhidos ou do projeto revisado), com os nomes, as descrições, as tarefas e os títulos dos estudos; nunca os textos salvos nem os arquivos.

Na **anotação por voz**, o áudio é reconhecido no computador, com o idioma baixado no Chrome (o download, de cerca de 100 MB para o português, vem dos servidores do Google uma vez só e não leva nada seu). O microfone é usado com a janela de anotação aberta e, com a [escuta da frase “oi jorge”](#oi-jorge-a-anotação-pela-voz-sem-tecla) ligada, por ela. Em silêncio, a escuta só mede o volume. Nenhum áudio sai do computador, a não ser que você ligue **Sem o idioma baixado, usar o serviço de voz do Google**: aí, sem o idioma, a fala vai para o serviço de voz do Google, como em qualquer ditado do Chrome, e a janela avisa. O Chrome pede a permissão do microfone na primeira vez. Nenhum áudio é guardado: só o texto. No [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias), a mesma permissão vale para os sites dos botões quando você usa a voz deles; os outros sites abertos ali não recebem o microfone.

| Permissão | Por quê |
|---|---|
| `<all_urls>`, `scripting`, `tabs` | Ler a página ao salvar, salvar todas as abas, baixar o texto ou os metadados de links salvos sem abrir e guardar PDFs de links. Arquivos do computador (`file://`) só são lidos quando você pede para salvar o PDF, vídeo ou áudio aberto na aba |
| `storage`, `unlimitedStorage` | Guardar itens, textos, transcrições e arquivos sem o limite de 10 MB |
| `declarativeNetRequestWithHostAccess` | Três regras, só para requisições feitas pela própria extensão: usar o Origin do YouTube ao buscar transcrições (a API recusa o da extensão), mandar um Referer ao player embutido (sem ele o YouTube mostra "Erro 153") e remover `X-Frame-Options`/CSP dos iframes da tela principal, para abrir a página original ali. Com o [navegador ao lado](#-navegador-ao-lado-pesquisar-e-usar-ias) aberto, uma regra de sessão, só para a aba da Sinapse, remove esses cabeçalhos dos sites abertos nele, para os links clicados lá dentro também abrirem; ela some quando a aba fecha. A navegação normal não é afetada |
| `webNavigation` | Acompanhar o navegador ao lado: o endereço da página aberta, voltar e avançar, e o aviso quando um site não abre ali |
| `nativeMessaging` | Falar com o host local (`host`), que lê e grava a pasta de dados do workspace, entrega os livros, roda o Git, clona, atualiza e abre no VS Code os repositórios dos projetos, lê a cor de destaque do Windows para o tema e traz para a frente a janela de anotação aberta pela voz. Sem o host instalado, nada disso é usado |
| `offscreen` | A escuta da frase “oi jorge”: um documento sem janela que usa o microfone enquanto a escuta está ligada e não está pausada |
| `idle` | Pausar a escuta com a tela bloqueada |
| `tts` | Falar a resposta do comando de voz “fiz commit hoje?” com uma voz do Windows (escolhida, ou quando a voz neural do host não está disponível) |
| `system.display` | Barra de título compacta: saber em que monitor a janela está e se há outro logo acima dele, onde a barra de título escondida apareceria |
| `contextMenus`, `notifications`, `clipboardWrite`, `favicon` | Menu do botão direito, aviso do fim do foco e a resposta de “fiz commit hoje?”, prompt na área de transferência e ícone dos sites |
| `sidePanel` | O painel à direita, aberto pelo ícone da extensão ou por <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> |

O HTML dos artigos passa por um sanitizador antes de aparecer, e a CSP da extensão impede scripts das páginas (só os da própria extensão rodam; ela permite ainda compilar WebAssembly, que os decodificadores de imagem do pdf.js usam, sem liberar `eval`). A página original embutida roda num iframe com `sandbox`, que impede o site de navegar a Sinapse; a exceção são os PDFs, porque o Chrome não abre o visualizador de PDF em iframe com `sandbox`. O navegador ao lado também é um iframe com `sandbox`: o site roda os scripts dele, mas não navega a Sinapse.

## Como funciona

| Arquivo | Papel |
|---|---|
| `extension/manifest.json` | Manifest V3 |
| `extension/background.js` | Service worker: menus, atalhos, salvar abas, tópicos, transcrições, metadados de links, injeção do prompt na aba da IA e a nota da IA dos conteúdos novos |
| `extension/panel/` | Painel lateral (`chrome.sidePanel`), aberto pelo ícone: acompanha a aba ativa para salvar, anotar tópico e salvar todas as abas |
| `extension/note/`, `extension/lib/notes.js`, `speech.js` | Janela de anotação por voz (aberta pelo atalho global ou pela frase “oi jorge”): reconhecimento de voz no computador, transcrição ao vivo e gravação contínua; as regras das anotações (normalização, respostas da IA, área sugerida, busca e grupos); e o reconhecimento no computador comum à janela, à escuta e às configurações (`speech.js`: conferir e baixar o idioma, na mesma qualidade ao conferir, baixar e ouvir) |
| `extension/listen/`, `extension/lib/wake.js`, `vad.js` | A escuta da frase “oi jorge” e do comando “fiz commit hoje?”. O documento offscreen que ouve (`listen.js`): microfone, detector de fala num AudioWorklet (`vad-worklet.js`) e reconhecimento só durante a fala, com 0,6 s de atraso (os comandos de voz antes da frase da anotação). O controle no service worker (`control.js`): quando roda, pausas e estado para as telas. E as regras sem DOM: a comparação da frase com o que foi entendido (`wake.js`) e o detector de fala (`vad.js`) |
| `extension/app/wake.js` | O botão da escuta no pé da barra lateral e o que as configurações usam: ligar, pedir o microfone, baixar o idioma e testar |
| `extension/app/note-ai.js` | ✨ Perguntar à IA nas anotações: monta o pedido, pergunta no navegador ao lado (`ai-browser.js`) e guarda a resposta na anotação; e o 📋 Colar a resposta |
| `extension/app/` | Tela principal: roteador (`app.js`), estado sincronizado com o storage (`store.js`), ações (`actions.js`), diálogo de adicionar (`add.js`), materiais e Gemini Notebook (`materials.js`), player de arquivos (`media.js`), componentes, player do YouTube via `postMessage`, destaques (CSS Custom Highlight API), foco e motor do grafo em canvas; a barra de título no jeito da do VS Code (`titlebar.js`: menus, voltar e avançar, a busca e os botões de layout), a barra lateral recolhível e redimensionável (`shell.js`) e a busca rápida Ctrl+K (`palette.js`) |
| `extension/app/views/` | Painel, Biblioteca, Anotações (`notes.js`), Estudo (`item.js` e os modos de tópico, PDF e mídia em `item-extra.js`), Dias cansados, Flashcards, Grafo, Roadmap (`roadmap.js`) e a tela de estudo de cada conhecimento (`roadmap-topic.js`), Projetos, importação do GitHub (`github.js`), Configurações, a aba Estudar (`study.js`: leitura sem distrações como um livro aberto, com duas páginas que viram para o lado, ou em rolagem, com sumário, notas e progresso) e o salvamento do arquivo aberto numa aba (`import.js`) |
| `extension/app/course/` e `extension/app/views/course.js` | As aulas da aba Estudar: as embutidas (`lessons/`, uma por arquivo, com os passos e as cenas), o catálogo que junta essas às do workspace e agrupa por área e assunto (`catalog.js`), a criação pelo Claude Code e o andamento dela (`jobs.js`), as peças das cenas (`kit.js`), o palco em SVG que anima os nós e os pedidos entre os passos (`scene.js`), as figuras do palco além dos nós, linha do tempo, gráfico, células e áreas (`figures.js`), e as telas de trilha e de aula. O progresso e a conferência das aulas ficam em `extension/lib/course.js` |
| `extension/app/pdf-pages.js` | PDF nas páginas de verdade na aba Estudar: cada página num canvas do pdf.js com a camada de texto por cima (seleção, destaques), desenhadas só perto da vista e liberadas longe dela; o tamanho vem do CSS, e o sumário, dos marcadores do PDF |
| `extension/app/diagrams.js`, `figure-zoom.js` | Os blocos ` ```mermaid ` dos `.md` viram diagramas (o mermaid carrega só quando há diagrama); clicar numa imagem ou diagrama amplia do tamanho da janela |
| `extension/app/web-panel.js`, `web-dock.js` | O navegador ao lado: iframe, barra de endereço, histórico próprio (pelo `webNavigation`, com o quadro reconhecido por uma página-marca), sites e IAs, a pergunta pelo endereço ou escrita no campo, o ☆ e o menu de salvar, a faixa de andamento e a regra de sessão que deixa os sites abrirem ali; e a doca que o põe à direita de todas as telas, com o que cada tela tem aberto |
| `extension/app/ai-browser.js`, `tldr-ai.js`, `web-save.js` | As perguntas às IAs no navegador ao lado (fila, abrir a conversa, esperar o login, escrever, enviar, acompanhar e ler a resposta em Markdown), o ✨ TL;DR que vai para o Resumo IA e o salvar pelo navegador (página, página ligada ao estudo e trechos) |
| `extension/lib/rating.js`, `evolution.js`, `extension/app/rating-ai.js`, `rating-panel.js`, `project-picker.js`, `charts.js` | A 📈 avaliação técnica: o pedido com o modelo editável (só os projetos escolhidos, com a análise e os trechos do código), a leitura do JSON da nota e a migração do modelo antigo (`rating.js`, sem DOM); os filtros, a tendência (mínimos quadrados e R²), a estatística, a comparação entre avaliações e o CSV (`evolution.js`, sem DOM); o preparo (analisar o que falta e ler os trechos) e o pedido à IA no navegador ao lado, colar, copiar e excluir (`rating-ai.js`); o painel de Projetos com os indicadores, o gráfico, as dimensões, o mapa de calor, os projetos e o histórico (`rating-panel.js`); a escolha dos projetos (`project-picker.js`); e a linha pequena da evolução em SVG (`charts.js`) |
| `extension/app/window-frame.js` | A barra de título compacta do app: encaixa a janela (maximizada na área de trabalho inteira, restaurada numa parte da largura, sempre com a altura toda) com a barra de título do Chrome atrás da barra de tarefas no topo ou acima da borda da tela, em qualquer monitor; mede a barra do Chrome pelo mouse; pede ao host para esticar a janela até a borda de baixo e tirar a borda e os cantos do Windows 11; os botões da janela no estilo do Windows 11, no fim da barra da Sinapse; e o arrastar e o clique duplo nela |
| `extension/lib/roadmap.js`, `roadmap-markdown.js` | Regras do roadmap, sem DOM: montagem a partir dos arquivos do workspace, validação, etapas, ordem de estudo, layout em camadas do grafo, subtópicos, livros, estudo escrito por IA (artigo, resumo e flashcards), progresso, próximos passos e o tópico da biblioteca; e a geração do Markdown |
| `extension/lib/workspace.js` | Biblioteca ↔ arquivos da pasta de dados (um JSON por estudo, projeto, anotação e texto), marcas de exclusão e a regra de quem ganha entre exclusão e edição |
| `extension/app/sync.js`, `workspace-panel.js` | Conversa com o host local, a sincronização (pull, mesclar, gravar, commit e push), a leitura do roadmap e dos livros, o botão **Sincronizar** e o painel das configurações |
| `install.ps1`, `Instalar Sinapse.cmd`, `uninstall.ps1` | O instalador do zero (dependências, workspace, app, host, extensão no Chrome, app na Área de Trabalho e voz) e o desinstalador |
| `host/` | Host local de native messaging: `host.js` (protocolo), `workspace.js` (arquivos da pasta de dados, livros em blocos e Git), `repos.js` (clones dos projetos: busca no workspace, clonar, atualizar por fast-forward e abrir no VS Code), `system.js` (cor de destaque e papel de parede do Windows), `tts.js` e `tts.py` (as vozes neurais do Piper: instalar num ambiente Python próprio e falar), `lessons.js` (cria uma aula chamando o Claude Code sem janela e avisa a etapa; apaga uma aula), `window.js` e `window.ps1` (janelas da Sinapse pelo Windows: trazer para a frente a anotação aberta pela voz, esticar a janela do app até a borda de baixo e tirar dela a borda e os cantos do Windows 11; só janelas da Sinapse) e `install.ps1` / `uninstall.ps1` |
| `desktop/` | `install.ps1` / `uninstall.ps1` do app na área de trabalho (atalhos que abrem a tela principal com `--app`, ligados à janela do app pelo AppUserModelID, e o ícone gerado dos PNGs) |
| `extension/styles/base.css`, `extension/fonts/opendyslexic/` | Tema (neutros do macOS, cores de sistema, controles) e a fonte OpenDyslexic com a licença |
| `extension/lib/accent.js`, `theme-boot.js`, `backdrop.js` | Cor de destaque (a do Windows ou a escolhida) → variáveis CSS de cada tema, com contraste garantido; o fundo translúcido (papel de parede reduzido, desfocado e alinhado com a tela); e o script que aplica o último tema, fonte, fundo e cor antes do primeiro desenho |
| `extension/lib/organize.js`, `extension/app/organize.js` | 🪄 Organizar: as regras sem DOM (limpar descrições, completar subcategorias, tirar de Outros, ligar projetos e estudos, o pedido e a leitura da resposta da IA) e a prévia que aplica |
| `extension/app/ambient.js` | 🎧 Som de fundo: os cinco sons gerados no Web Audio, o volume, o "só durante o foco" e o menu |
| `extension/app/doubt.js` | ❓ Não entendi: recebe o trecho do menu do botão direito (pelo `chrome.storage.session`), cria a anotação e pede a explicação à IA |
| `extension/lib/weekly.js`, `extension/app/views/weekly.js` | 📅 Revisão semanal: as semanas, os números, a mesclagem das revisões e o lembrete (funções puras) e a tela |
| `extension/lib/performance.js` | Os perfis de desempenho (forte, mediano e fraco), a escolha automática pelo hardware e o perfil marcado no `<html>` (data-perf) para o CSS |
| `extension/lib/read-aloud.js`, `extension/app/read-aloud.js` | Ouvir um estudo: o texto em trechos curtos e os saltos no tempo (funções puras) e o player (pausar, continuar e ±10 s, pela Web Audio) |
| `extension/lib/tts.js` | A voz das respostas faladas: as vozes do Piper oferecidas, a padrão e a leitura da configuração (neural pelo host ou do Windows) |
| `scripts/`, `test/`, `package.json` | Gerador do `.md` do roadmap (`build-roadmap-md.mjs`), catálogo dos livros (`build-books.mjs`), o cálculo do ID da extensão para os instaladores (`extension-id.ps1`) e testes (`node --test`); não fazem parte da extensão carregada no Chrome |
| `sinapse-dados` (outro repositório) | Os dados: roadmap, catálogo de livros, aulas e a biblioteca sincronizada |
| `extension/app/repos.js` | Importação e análise de repositórios como projetos: a análise do código, a evolução da nota, os achados que viram tarefas (＋ Tarefa), estudos relacionados, a revisão do código pela IA no navegador ao lado e o preparo da avaliação técnica |
| `extension/app/local-repos.js` | Os clones dos projetos neste computador, pelo host: busca, clonar, atualizar (um ou vários) e abrir no VS Code |
| `extension/lib/contributions.js`, `contribution-cache.js`, `extension/app/github-board.js`, `commit-check.js` | O quadro de contribuições do Painel e “fiz commit hoje?”: a leitura da página pública do perfil, as sequências, o período, as semanas, os níveis de cor, as estatísticas e a resposta do comando (`contributions.js`, sem DOM); o cache por ano e a busca pela GraphQL ou pela página pública, também usados pelo service worker (`contribution-cache.js`); o cartão (`github-board.js`); e a pergunta pela tela principal (`commit-check.js`) |
| `extension/lib/github.js`, `repo-analysis.js`, `code-analysis.js`, `code-review.js` | Login por Device Flow ou token pessoal (PAT), a API REST do GitHub (repositórios, árvore, README, commits e manifestos) e consultas GraphQL de leitura (o texto dos arquivos de código e o calendário de contribuições); a análise do repositório (linguagens, stack e a nota do código, `repo-analysis.js`); o motor da análise do código, sem compilador (a escolha dos arquivos, a leitura sem comentários e strings, as funções, a complexidade, a duplicação, os erros, a segurança, as oito dimensões, os achados e os trechos, `code-analysis.js`); e o pedido e a leitura da revisão do código pela IA (`code-review.js`) |
| `extension/content/extract.js` | Injetado sob demanda: metadados, JSON-LD, artigo (Readability), conversas de IA turno a turno (ChatGPT, Claude, Gemini), blocos de código, dados do YouTube e leitura do painel de transcrição |
| `extension/lib/db.js` | Modelo de dados (itens, arquivos, materiais), armazenamento (`meta`, `item:<id>`, `content:<id>`, `project:<id>`), exportação e importação com mesclagem |
| `extension/lib/files.js`, `zip.js`, `backup.js` | Arquivos no IndexedDB (com impressão digital SHA-256), ZIP sem dependências e backup .zip/.json com pacote de materiais |
| `extension/lib/pdf.js`, `flashcards.js` | PDF (metadados, título, texto por página, abrir para desenhar as páginas e o sumário dos marcadores) e flashcards (formatos de importação e revisão Leitner) |
| `extension/lib/classifier.js`, `taxonomy.js` | Áreas, subcategorias, palavras-chave, classificação por n-gramas e detecção de tipo |
| `extension/lib/youtube.js` | Metadados e transcrição pela API interna do YouTube (cliente Android) e parser das legendas |
| `extension/lib/capture.js`, `reader.js` | Captura da aba, item a partir de link, arquivo ou tópico, metadados e modo leitura |
| `extension/lib/prompt.js`, `ai.js` | Prompts (TL;DR, tópico, flashcards, resumo curto, instruções do Gemini Notebook, priorização com IA, análise de repositório, perguntas sobre as anotações e leitura das notas) e injeção no Claude ou no ChatGPT, além da leitura da resposta na página da IA (convertida para Markdown: títulos, listas, código, tabelas e fórmulas, sem os botões do site) |
| `extension/lib/markdown.js`, `sanitize.js` | Markdown das notas e dos `.md` importados (com as imagens locais achadas entre os arquivos que vieram junto) e sanitização do HTML dos artigos |
| `extension/lib/vendor/readability/` | Mozilla Readability 0.6.0 (Apache-2.0, licença na pasta) |
| `extension/lib/vendor/pdfjs/` | pdf.js 6.5.438 da Mozilla (Apache-2.0, licença na pasta), usado só na tela principal, com os decodificadores de imagem JPEG 2000 e JBIG2 e o de cor (`wasm/`, licenças na pasta), o perfil CMYK (`iccs/`) e as fontes padrão (`standard_fonts/`, Foxit e Liberation, licenças na pasta) |
| `extension/lib/vendor/mermaid/` | Mermaid 12.3.0 (MIT, licença na pasta), para os diagramas dos `.md`; só carrega quando um texto tem diagrama |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "O host local da Sinapse não está instalado nesta máquina" | Rode `tools\estudoteca\host\install.ps1` (o comando completo aparece em **Configurações → Workspace e Git**). Não precisa reiniciar o navegador |
| "O host local está instalado, mas não aceita esta extensão" | A extensão foi carregada de outra pasta, então tem outro ID. Rode o comando mostrado na tela, que leva `-ExtensionId` |
| A barra não mostra o foco nem os tópicos de agora | Ela recebe os dados da Sinapse aberta pelo host local: instale o host (veja [Instalação](#instalação)) e recarregue a extensão. Com o app fechado, ela mostra os últimos tópicos, mais apagados |
| O fundo translúcido não mostra o papel de parede | O papel de parede vem do host local: instale-o (veja [Instalação](#instalação)). Sem ele, o fundo é um degradê da cor de destaque. Papel de parede trocado aparece em até 5 min, ou ao voltar para a janela |
| "O remoto tem commits que ainda não estão aqui" | Alguém enviou entre o seu pull e o seu push: clique em **Sincronizar** de novo |
| "O pull encontrou conflito fora da biblioteca e foi cancelado" | O conflito é em outro arquivo do workspace: resolva com o Git (pull, corrigir, commit) e sincronize de novo |
| "O git pull falhou: ... would be overwritten by merge" | Há um arquivo alterado à mão que também mudou no remoto. Faça commit ou descarte a alteração e sincronize de novo |
| Clonar ou Atualizar: "could not read Username" ou "Authentication failed" | O Git desta máquina não tem credencial do GitHub para esse repositório privado. Rode um `git fetch` (ou `git clone`) dele uma vez no terminal, para o Git Credential Manager guardar o login, ou `gh auth setup-git` |
| Atualizar: "Falha: Fast-forward recusado ... local changes" | Há alteração local num arquivo que também mudou no remoto. Faça commit ou descarte a alteração e atualize de novo |
| "Não achei o VS Code neste computador" | Instale o VS Code ou deixe o comando `code` no PATH (opção do instalador) |
| O capítulo do livro não abre | O PDF precisa estar na pasta dos livros do workspace, com o nome do catálogo (`books.json`, no repositório de dados). Confira a pasta em **Configurações → Workspace e Git** |
| "Sem transcrição por aqui" | O vídeo pode não ter legendas. Tente **Ler da página do YouTube** ou **Colar manualmente** (copie de "Mostrar transcrição" no YouTube) |
| "O YouTube não deixou tocar o vídeo aqui" | O dono do vídeo bloqueou a incorporação; use **Abrir no YouTube**. Transcrição, notas e TL;DR continuam funcionando |
| "Não deu para montar a leitura" | Páginas que dependem de login ou de JavaScript: salve com a página aberta (o texto vem da aba), use **Página original** ou **Colar o texto manualmente** |
| A Leitura de uma conversa de IA mostra só parte dos prompts | Abra a conversa e use **↻ Atualizar** na Leitura. Se ela foi salva antes desta versão, o texto antigo veio do Readability, que guarda só um trecho. No Gemini, conversas muito longas carregam os turnos antigos ao rolar: deixe a aba aberta e role até o início antes de atualizar |
| O prompt não apareceu no Claude ou no ChatGPT | Faça login (nas perguntas das anotações e no TL;DR, no próprio navegador ao lado), clique no campo de mensagem e cole com <kbd>Ctrl</kbd>+<kbd>V</kbd>: o prompt já está na área de transferência |
| A resposta da IA não voltou para a anotação ou para o Resumo IA | A anotação (e o Resumo IA) mostra a etapa. **Entre no Claude…**: entre na conta no navegador ao lado, e a Sinapse continua sozinha; **pediu uma verificação**: resolva lá; **Envie o pedido**: tecle <kbd>Enter</kbd> no campo da IA. Com a resposta já na tela, **✓ Usar a resposta** guarda na hora. Se o Claude pôs a resposta num artefato (painel ao lado da conversa), copie de lá e use **📋 Colar** (na anotação) ou cole no Resumo IA |
| A nota da 📈 avaliação técnica não chegou ou "Não achei a nota" | A Sinapse lê a nota do bloco JSON da resposta. Se a IA respondeu sem ele, peça ali mesmo, na conversa do navegador ao lado ("responda com o bloco JSON da nota"): enquanto o painel mostra a etapa, a Sinapse continua lendo e pega a nota sozinha. Se a resposta veio num artefato ao lado da conversa, ou o pedido já terminou, copie a resposta e use **⋯ → 📋 Colar a resposta da IA**. Se você editou o modelo do prompt, mantenha o pedido do bloco JSON com `"overall"` ou use **Restaurar o modelo padrão** em **Configurações → 📈 Avaliação técnica** |
| O projeto aparece como "a analisar" ou "antiga" na escolha, ou sem a nota do código | A análise do código precisa do login no GitHub (**Projetos → 🐙 Importar do GitHub**). Com ele, **↻ Reanalisar** no projeto refaz a análise, e a avaliação técnica analisa sozinha os escolhidos que faltam. Sem nota (—) quer dizer pouco código para medir: o repositório está vazio ou não tem arquivos de código reconhecidos |
| A pergunta à IA foi cancelada sozinha | O navegador ao lado foi fechado no meio dela (sem ele, não há onde ler a resposta), ou outra conversa foi aberta nele antes de a IA terminar. Pergunte de novo |
| O botão direito dentro do navegador ao lado não salvou | Depois de atualizar a extensão, recarregue-a em `chrome://extensions` (o menu é do service worker). O aviso na Sinapse diz o que foi salvo ou o erro; o ☆ da barra do navegador faz o mesmo |
| As notas do 🎯 Priorizar com IA não chegaram | Deixe a aba da IA aberta até a resposta terminar. Se mesmo assim não vier, copie o bloco JSON da resposta e use **📋 Colar a resposta** no aviso |
| O conteúdo novo ficou sem 🎯 | Confira se **🎯 Nota da IA ao adicionar** está ligada, se há objetivo principal e se você está logado na IA padrão neste navegador. Depois de uma falha, a nota automática espera 10 minutos; para dar a nota na hora, use **🎯 Priorizar com IA** |
| O 📚 Resumir páginas não voltou sozinho | O Claude às vezes põe textos longos num artefato (painel ao lado) em vez de um bloco no chat. Copie o resumo e use **📋 Colar a resposta** no aviso; a aba fica aberta quando a leitura falha |
| Página original em branco | O site exige login ou bloqueia iframes mesmo sem os cabeçalhos; use **↗ Original** |
| Um site não abre no navegador ao lado | Alguns sites se recusam a abrir dentro de outra página mesmo sem os cabeçalhos, ou pedem login numa janela própria: use ↗ para abrir numa aba. Se o navegador nem acompanha o endereço, recarregue a extensão em `chrome://extensions`: ele precisa da permissão `webNavigation` |
| A voz de uma IA não funciona no navegador ao lado (“o acesso ao microfone não foi concedido”) | Depois de atualizar a extensão, feche e reabra a Sinapse (ou tecle <kbd>F5</kbd> nela). O microfone vale para os sites dos botões do navegador; em outro site, use ↗ para abrir numa aba. Se continuar, o microfone pode estar bloqueado para a Sinapse: em `chrome://settings/content/microphone`, deixe a Sinapse em **Permitido** |
| A barra de título do Chrome continua aparecendo no app maximizado | Ligue **Barra de título compacta no app** em **Configurações → Aparência e abas**. Depois de atualizar a extensão, recarregue-a em `chrome://extensions` (ela pede a permissão nova `system.display`) e reabra o app. Vale em qualquer monitor sem outro logo acima dele; solta (puxada para baixo pela barra), a janela volta a ter a barra do Chrome |
| Sobra uma faixa vazia embaixo do app maximizado no monitor do notebook | O Windows não deixa uma janela comum mais alta que todos os monitores juntos; quem estica a janela até a borda de baixo é o [host local](#instalação). Instale-o (ou confira se ele responde, por exemplo pela cor de destaque do tema) |
| O ícone do app na barra de tarefas continua o antigo | Rode `tools\estudoteca\desktop\install.ps1` e feche e reabra o app: o Chrome guarda o ícone da janela até ela reabrir. Se o ícone fixado na barra de tarefas continuar o antigo, desafixe-o e fixe de novo com o app aberto |
| “oi jorge” não abre a anotação | Veja o botão da escuta no pé da barra lateral. **Baixe o idioma**: **Configurações → Anotação por voz → Idiomas no computador → ⬇ Baixar**. **Microfone bloqueado**: use **🎙 Liberar o microfone**. **🎚 Testar** mostra se o som do microfone chega (a barra mexe) e o que a escuta entende; se ela entende outra coisa, troque a frase ou use a sensibilidade **Tolerante**. Se um site estiver usando o reconhecimento de voz, a escuta espera 20 s e tenta de novo |
| O idioma não baixa ou aparece “Este Chrome não reconhece este idioma no computador” | O download precisa de internet e de uns 100 MB livres em disco; deixe a tela aberta até aparecer **✓ Baixado**. Se o idioma não existe para o Chrome no computador, use outro idioma ou ligue **Sem o idioma baixado, usar o serviço de voz do Google**. O Chrome guarda os pacotes de voz em `%LOCALAPPDATA%\Google\Chrome\User Data\SODALanguagePacks` |
| A anotação aberta pela voz ficou atrás das outras janelas | Instale o host local (veja [Instalação](#instalação)): é ele que traz a janela para a frente |
| A escuta abre a anotação à toa | Use a sensibilidade **Exata** ou uma frase mais longa e menos comum. Para parar um tempo, um clique no botão da escuta, no pé da barra lateral, pausa até você retomar |
| O app fixado na barra de tarefas ainda se chama Estudoteca | O atalho fixado é uma cópia do antigo. Desafixe-o, abra o app pelo atalho **Sinapse** (Área de Trabalho ou Menu Iniciar) e fixe de novo |
| O Gemini Notebook pede login no navegador da leitura | Use **Sign in in a New Tab**, que o próprio site mostra, e recarregue com ↻; ou abra numa aba com ↗ |
| "Esta página não pode ser salva" | Páginas internas do Chrome e da Chrome Web Store não podem ser lidas por extensões. Do computador, a Sinapse salva PDFs, vídeos e áudios abertos no Chrome; outros arquivos, não |
| "Falta uma permissão do Chrome" ao salvar um arquivo do computador | Em `chrome://extensions`, abra **Detalhes** da Sinapse e ligue **Permitir acesso aos URLs de arquivo** (vem ligado em extensões carregadas sem compactação). Sem mudar nada: **Escolher o arquivo no computador** já copia o caminho; cole com <kbd>Ctrl</kbd>+<kbd>V</kbd> na janela de escolher arquivo |
| "O arquivo não está nesta máquina" | O item veio de um backup .json (que não leva arquivos). Use **📎 Anexar o arquivo** com o mesmo PDF, vídeo ou áudio, ou importe o backup .zip |
| "Este PDF não tem texto selecionável" | PDF escaneado: leia no modo **📕 PDF** e gere resumos e flashcards no Gemini Notebook, que faz OCR |
| O PDF abre na aba Estudar só com o texto, sem as figuras | No menu **Aa**, escolha **PDF: Páginas** (ou tecle <kbd>P</kbd>). Se a opção não aparece, o arquivo não está neste computador: use **📎 Anexar o arquivo** na página do estudo |
| A imagem de um `.md` aparece como **🖼 nome** | A imagem não veio com o `.md`. Importe de novo escolhendo o `.md` junto com as imagens, ou arraste a pasta inteira: o estudo é atualizado com elas |
| Um diagrama Mermaid continua como código | O diagrama tem um erro de sintaxe: passe o mouse sobre o bloco para ver a mensagem do Mermaid e corrija no `.md` |
| "Não deu para ler o PDF" | Arquivo corrompido ou protegido por senha: abra no leitor de PDF, salve uma cópia sem senha e adicione de novo |
| "Nenhum cartão reconhecido" | Confira o formato: uma pergunta e uma resposta por linha no CSV, ou blocos `P:`/`R:` separados por linha em branco |
| O livro inteiro não coube no prompt | Escolha um capítulo no diálogo de páginas ou aumente o limite em **Configurações → IA** (prompts muito longos podem passar do limite do Claude ou do ChatGPT) |

## Licença

[MIT](LICENSE). As bibliotecas e fontes de terceiros mantêm as próprias licenças, listadas em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
