# Estudoteca

Extensão do Chrome para organizar estudos de computação: salva vídeos, cursos, artigos, documentação, repositórios, papers e PDFs de livros, anota tópicos para pesquisar depois, sugere a área de conhecimento e as subcategorias, e deixa você estudar, anotar e revisar tudo numa tela só. Tem TL;DR com Claude ou ChatGPT, materiais de estudo do Gemini Notebook (flashcards, resumos e vídeos curtos), modo para dias cansados, grafo de conexões, timer de foco, revisões espaçadas, nota de prioridade da IA (0 a 10) para cada conteúdo novo, projetos para o GitHub e o [Roadmap Dev Sênior](#-roadmap-dev-sênior), um plano de estudo em grafo. Os dados podem morar no workspace e ir para o Git por um botão: veja [Dados no workspace e Git](#-dados-no-workspace-e-git).

A extensão não tem build nem dependências: é carregar a pasta e usar. Só a ligação com o workspace pede um passo a mais, o host local.

## Instalação

1. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `tools\estudoteca\extension`.
3. Fixe o ícone da Estudoteca na barra (ícone de quebra-cabeça → alfinete).

4. Para os dados virem do workspace (roadmap, livros e sincronização com o Git), instale o host local uma vez, no PowerShell, na raiz do workspace: `powershell -ExecutionPolicy Bypass -File tools\estudoteca\host\install.ps1`. Precisa do Node.js e do Git.

Na primeira instalação a tela principal abre sozinha. Depois de mudar o código, clique em recarregar na extensão em `chrome://extensions` e recarregue a aba da Estudoteca.

O Chrome mostra o aviso "Ler e alterar todos os dados nos sites" porque a extensão precisa ler as páginas que você salva e baixar o texto de links salvos sem abrir. Veja [Permissões e privacidade](#permissões-e-privacidade).

## Uso

### Salvar

| Como | O que acontece |
|---|---|
| Ícone da extensão (painel lateral) | Abre o painel à direita, como o Gemini no Chrome, e ele acompanha a aba ativa: ao trocar de aba ou de página, ele se refaz. Mostra a página num cartão (miniatura, site, tipo e título editável), a área sugerida e as subcategorias, o status, **★ Importante**, o tempo estimado e uma nota rápida. **Salvar na biblioteca** (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) deixa o painel aberto, já com a página "na biblioteca": status, importante e a **🎯 nota da IA**, que aparece ali mesmo quando chega. Embaixo ficam **✨ Resumir com Claude/ChatGPT**, **Salvar todas as abas** e os **Salvos recentemente** |
| Ícone da extensão num **PDF aberto no Chrome** (do computador ou da web) | **📥 Salvar e abrir na Estudoteca** guarda uma cópia do arquivo e abre o estudo (título, autor e páginas vêm do PDF). Também vale para vídeos e áudios do computador. Num PDF da web, **Salvar só o link** não guarda o arquivo; dá para guardá-lo depois pelo mesmo painel |
| **Salvar todas** (no painel) | Salva todas as abas com conteúdo da janela, sem duplicar. Marque **Fechar as abas salvas** para limpar a janela; a Estudoteca fica aberta no lugar. **Ver na biblioteca** mostra o que acabou de entrar, dos mais recentes para os mais antigos |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Salva a aba atual direto; o ícone mostra ✓ (salvo), = (já existia) ou ✕ (página não suportada). Num PDF, vídeo ou áudio do computador, abre a Estudoteca e salva o arquivo |
| Botão direito | **Salvar página**, **Salvar link** (sem abrir), **Salvar seleção como destaque** e **Anotar "texto" como tópico para estudar** |
| **＋ Adicionar** (tela principal) | Três abas: **Links** (vários, um por linha), **Arquivos** (PDFs, vídeos, áudios e documentos `.md` do computador) e **Tópico para pesquisar** |
| Arrastar arquivos | Solte PDFs, vídeos ou áudios em qualquer lugar da tela principal |
| Campo 💡 no pé do painel | Anota um tópico rápido; se a página aberta já estiver salva, o tópico fica ligado a ela |

Ao salvar, a extensão guarda o texto principal do artigo (modo leitura, com o Mozilla Readability) ou, para vídeos do YouTube, a transcrição. Blocos de código são lidos da página com as quebras de linha e a linguagem (`rust`, `python`…), sem os botões de copiar. Vídeos de playlist podem ser salvos como **curso** (opção no painel). Os tipos são detectados pela URL: vídeo, artigo, curso (Udemy, Coursera, Alura, Rocketseat, DIO, freeCodeCamp, playlists…), documentação, repositório, paper/PDF, podcast/áudio e livro. Arquivos e tópicos têm tipo próprio: PDFs com 50 páginas ou mais viram **livro**, os menores viram **paper**.

Conversas do **ChatGPT**, **Claude** e **Gemini** (abas de IA) não passam pelo Readability: a Estudoteca lê todos os turnos, e a 📖 Leitura mostra cada prompt (🧑 Você, em destaque) seguido da resposta, com os blocos de código formatados. Em conversas salvas antes desta versão, ou salvas só pelo link, use **↻ Atualizar** na Leitura: a extensão mostra por alguns segundos a aba da conversa (uma já aberta ou uma nova, com o seu login), rola do início ao fim para ler os turnos que o site só desenha quando aparecem na tela (o Claude faz isso) e volta para a Estudoteca.

### Tópicos para pesquisar (sem fonte)

Para o "devo estudar X" que aparece numa conversa, palestra ou leitura, antes de você ter uma fonte. O tópico entra já classificado (área e subcategorias), aparece no painel em **💡 Tópicos para pesquisar** e na Biblioteca, em **⚙ Filtros → 💡 Tópico para pesquisar**. Ao abrir:

- **✨ Explicar e sugerir fontes**: a IA explica o essencial e propõe pré-requisitos, roteiro, fontes, termos de busca e um mini-projeto.
- **📓 Descobrir fontes no Gemini Notebook** e buscas prontas no Google, YouTube, GitHub, Google Acadêmico e MDN.
- **Fontes encontradas**: cole os links que achou; eles viram estudos normais (com transcrição e leitura) ligados ao tópico no grafo. **Ligar estudo já salvo** faz o mesmo com o que já está na biblioteca.

### PDFs de livros e artigos

Abra o PDF no Chrome (do computador ou da web) e clique no ícone da Estudoteca → **📥 Salvar e abrir na Estudoteca**, ou adicione pelo **＋ Adicionar → Arquivos** (ou arrastando). O título vem dos metadados do PDF, da 1ª página ou do nome do arquivo; o mesmo arquivo não entra duas vezes (se o estudo veio de um backup .json sem o arquivo, soltar o mesmo PDF devolve o arquivo a ele). O texto de todas as páginas é extraído em segundo plano (pdf.js), e com ele vêm o tempo de leitura e a classificação.

- **📕 PDF**: o visualizador do Chrome dentro da Estudoteca. **Ir** abre uma página; **📌 Parei aqui** guarda onde você parou (o visualizador não informa a página atual) e atualiza o progresso.
- **📖 Texto do PDF**: o texto em blocos de 10 páginas, com parágrafos reconstruídos, fonte ajustável e destaques que lembram a página (**Ir ao trecho** volta ao bloco certo).
- **TL;DR, flashcards e resumo** de livros: quando o texto passa do limite do prompt, a Estudoteca pergunta o intervalo de páginas (um capítulo, por exemplo) e mostra quantos caracteres ele tem.
- **📚 Resumir páginas** (na barra do modo PDF e na aba Materiais): escolha "de x a y" e pronto. A IA (Claude ou ChatGPT, conforme Configurações) recebe essas páginas com as marcas `[p. N]` e escreve um resumo de leitura: visão geral, seção por seção com a página citada, conceitos-chave, exemplos e perguntas para revisar. A Estudoteca lê o resumo na aba da IA quando ela termina de escrever, salva como material **📝 Resumo · p. 40–62**, fecha a aba e volta para cá. Resumir o mesmo intervalo de novo substitui o resumo anterior. Se a leitura falhar, a aba fica aberta e o aviso oferece **📋 Colar a resposta**.
- **📥 Guardar o PDF** (na página original de um paper salvo por link: links diretos para PDF e páginas de artigo do arXiv e do OpenReview): baixa o PDF para ler offline, extrair o texto e mandar ao Gemini Notebook.
- PDF escaneado (sem texto selecionável): leia no modo PDF e use o Gemini Notebook, que faz OCR.

### Documentos Markdown (.md)

Pelo **＋ Adicionar → Arquivos** (ou arrastando), um `.md` vira um artigo com o texto na aba **📖 Leitura**: títulos, tabelas, listas e blocos de código formatados, com destaques, notas, TL;DR e flashcards como em qualquer artigo. O título vem do `title:` do frontmatter ou do `# Título` que abre o documento (senão, do nome do arquivo); links relativos a outros arquivos aparecem só como texto. O arquivo não é guardado, só o texto. Importar de novo um documento com o mesmo título atualiza o texto do estudo que já existe, sem duplicar.

### Organizar

- **Área principal e subcategorias.** São 16 áreas de computação (Algoritmos, Linguagens, Web, Mobile, Engenharia de Software, Arquitetura & System Design, Banco de Dados, IA & ML, Dados & Analytics, DevOps & Cloud, Sistemas & Redes, Segurança, Ferramentas, Carreira, Games, Outros), cada uma com subcategorias e palavras-chave. O título pesa mais que a URL, a descrição e o texto. Ao corrigir a área de um item, a fonte (canal do YouTube, autor ou site) passa a puxar aquela área nos próximos salvamentos.
- **Status.** A estudar, Estudando, Estudado ou Descartável, mais a marca **★ Importante**. Clicar de novo em **✓ Estudado** volta para A estudar; no topo do estudo, **Marcar como descartável** e **Tirar dos descartáveis** ficam no menu **⋯**. Descartáveis somem das listas, mas continuam salvos.
- **↺ Reiniciar progresso.** No menu **⋯** do topo do item (aparece quando há progresso) ou em lote na Biblioteca. Zera a posição do vídeo ou áudio, a página do PDF, a rolagem da leitura, o percentual e as aulas marcadas, volta o status para A estudar e cancela as revisões. Notas, destaques, resumos, materiais e flashcards continuam. O aviso tem **Desfazer**.
- **Biblioteca.** Busca em títulos, notas, destaques, resumos, subcategorias, autores e nomes de arquivo (atalho <kbd>/</kbd>) e status em botões com a contagem de cada um (Ativos, A estudar, Estudando, Estudados, Descartáveis, Todos). **⚙ Filtros** abre tipo, área, subcategoria e os filtros especiais (importantes, revisões, dias cansados, rápidos, com materiais, arquivos locais e esquecidos); cada filtro ativo vira um chip com ×, e **Limpar tudo** volta ao começo. Ordenação por prioridade ou por nota da IA e ações em lote (inclusive **⚡ Dias cansados** e **↺ Reiniciar progresso**).
- **Barra lateral.** Só a navegação principal (Painel, Biblioteca, Dias cansados, Grafo, Roadmap e Projetos, com os contadores); o foco em andamento, **🔄 Sincronizar** e as **Configurações** ficam fixos no rodapé. Importantes, estudando, revisões, tópicos e áreas ficam nos filtros da **Biblioteca**.

### Estudar na tela principal

Cada item abre com o conteúdo à esquerda e o painel de estudo à direita. No topo ficam **✓ Estudado**, **★** (importante), **⚡** (dias cansados), **✨ TL;DR** e **⏱ Foco**; o menu **⋯** guarda o resto: TL;DR com a outra IA, abrir o original em outra aba, reiniciar o progresso e marcar como descartável.

| Modo | Para quê |
|---|---|
| 🎬 Vídeo + transcrição | Player embutido que retoma de onde você parou. A transcrição acompanha o vídeo, aceita busca e pula para o trecho clicado. Sem legenda no YouTube: **Ler da página do YouTube** ou **Colar manualmente** |
| 📖 Leitura | Texto limpo do artigo, com tamanho de fonte ajustável e progresso de leitura salvo |
| 📕 PDF e 📖 Texto do PDF | PDFs guardados na Estudoteca (veja acima) |
| 🎬 Vídeo / 🎧 Áudio | Arquivos do computador, com velocidade, ±10 s, posição salva e ⏱ para marcar o tempo nas notas |
| 💡 Tópico | Pesquisa e fontes de um tópico sem fonte |
| 🌐 Página original | O site, ou o PDF no visualizador do Chrome, dentro da Estudoteca: para docs, papers e páginas que o modo leitura não pega |
| 🎓 Curso | Aulas e módulos com checklist (cole o sumário do curso), progresso e **Continuar no site** |
| ✨ TL;DR | A resposta da IA colada no **Resumo IA**, em tela cheia, com a seção TL;DR em destaque. Só aparece quando o Resumo IA tem texto (veja [Aba TL;DR](#aba-tldr)) |

No painel lateral:

- **Notas** em Markdown, com prévia. ⏱ insere o tempo atual do vídeo como `[12:34]`, que vira um botão que pula o vídeo; `[[ ]]` liga a outro estudo e aparece no grafo.
- **Resumo IA**: cole aqui a resposta do TL;DR para revisar depois. Marque **⚡ Usar este resumo nos dias cansados** para ele aparecer lá. A resposta colada também vira a aba **✨ TL;DR** do conteúdo, ao lado da Leitura (veja [Aba TL;DR](#aba-tldr)).
- **Materiais**: flashcards, resumos, vídeos e áudios curtos do item (veja [Gemini Notebook e materiais](#gemini-notebook-e-materiais)).
- **Destaques**: selecione um trecho do texto ou da transcrição para **Destacar**, **Citar nas notas** (com o tempo do vídeo ou a página do PDF) ou **Explicar com IA**.
- **Detalhes**: título, tipo, área, subcategorias, tempo estimado, conexões, projetos, revisão e exclusão.

### TL;DR com Claude ou ChatGPT

O botão **✨ TL;DR** (no topo do estudo, com a IA escolhida em **Configurações**; a outra fica no menu **⋯**) monta um prompt com o título, a fonte, a área e o conteúdo (transcrição ou texto do artigo; se faltar, a extensão busca na hora), abre o Claude ou o ChatGPT numa nova aba e insere o prompt, com ou sem envio automático. O prompt pede: TL;DR, conceitos-chave, como funciona, exemplo, armadilhas, perguntas de fixação e uma ideia de mini-projeto para o GitHub. O modelo é editável em **Configurações**.

O prompt também vai para a área de transferência: se o site da IA mudar e a inserção falhar, ou se você não estiver logado, basta colar com <kbd>Ctrl</kbd>+<kbd>V</kbd>.

Num tópico sem fonte, o TL;DR vira um pedido de orientação (o que é, roteiro de estudo e por onde começar). Em livros, a Estudoteca pergunta antes o intervalo de páginas.

#### Aba TL;DR

Ao colar a resposta na aba **Resumo IA**, o conteúdo ganha a aba **✨ TL;DR**, ao lado de **📖 Leitura**, **🌐 Página original** e dos outros modos. Ela mostra a resposta inteira em tela cheia, com a mesma fonte e a mesma largura da leitura (**A−**/**A+** valem para as duas). A seção **TL;DR** (`## 1. TL;DR`, `**1. TL;DR**`, `TL;DR: …` e variações) fica em destaque, no lugar onde a IA a escreveu.

- O conteúdo continua abrindo no modo de sempre (leitura, vídeo, PDF…); a aba TL;DR é uma tela a mais.
- Ela acompanha o que você edita no Resumo IA, sem perder a rolagem, e some se o Resumo IA ficar vazio. Um resumo sem seção "TL;DR" (texto livre) também abre na aba, só que sem destaque.
- Os tempos `[12:34]` viram botões que levam ao vídeo naquele momento. **📋 Copiar** copia a resposta em Markdown, e **✎ Editar** abre o Resumo IA no painel lateral.

### 🎯 Priorizar com IA

O botão **🎯 Priorizar com IA** (no Painel e na Biblioteca) envia a lista de todos os conteúdos, exceto os descartáveis, para o Claude ou o ChatGPT. A IA dá a cada um uma nota de **0 a 10** segundo o seu **objetivo principal**, com um motivo curto.

1. Escreva ou confirme o objetivo (fica salvo e também pode ser editado em **Configurações → IA**).
2. A IA abre numa nova aba com a lista: título, tipo, duração, área, subcategorias, status e um trecho da descrição de cada conteúdo. Notas completas, textos salvos e arquivos não são enviados. Cada conteúdo vai como um número (1, 2, 3…), e o id interno não sai da extensão.
3. A Estudoteca lê a resposta sozinha na aba da IA e aplica as notas quando a IA termina de escrever. Se a leitura falhar (site mudou, aba fechada, mais de 10 minutos), use **📋 Colar a resposta** no aviso e cole o bloco JSON.

A nota aparece como **🎯 8** nos cartões e no topo do estudo (passe o mouse para ver o motivo), na aba **Detalhes** e na ordenação **🎯 Nota da IA** da Biblioteca. Ela também pesa na prioridade de **Próximos passos**: 5 é neutro, 10 soma tanto quanto um estudo em andamento e 0 tira o mesmo tanto. Ao mudar o objetivo, as notas antigas ficam apagadas e deixam de pesar até você priorizar de novo. No backup, cada item fica com a nota mais recente.

**Nota ao adicionar.** Com **🎯 Nota da IA ao adicionar** ligada (padrão, em **Configurações → IA**) e um objetivo principal definido, o conteúdo novo ganha a nota sozinho, por qualquer caminho (painel lateral, menu do botão direito, atalho, **＋ Adicionar**, **Salvar todas**). Uns segundos depois do salvamento, a Estudoteca abre a IA padrão numa aba em segundo plano, manda o mesmo pedido do Priorizar com IA só com os conteúdos das últimas 24 horas que ainda não têm nota, lê a resposta e fecha a aba. O que você salva junto vai num pedido só, e cada pedido abre uma conversa nova na sua conta da IA. A nota não conta como edição na sincronização. Se a IA não responder (sem login, sem internet, aba fechada, site mudou), aparece um aviso do sistema e a nota automática pausa por 10 minutos; depois, volta no próximo salvamento. Os conteúdos com mais de 24 horas ficam para o **🎯 Priorizar com IA**.

**Conhecimentos do roadmap.** Cada conhecimento do [Roadmap Dev Sênior](#-roadmap-dev-sênior) tem uma nota de importância de 0 a 10, com o motivo. Quando ele vai para a biblioteca, leva essa nota como 🎯 (passe o mouse no selo: ele diz que a nota veio do roadmap). Ela vale para qualquer objetivo até o **🎯 Priorizar com IA** dar a dele, e a nota dada pela IA nunca é trocada pela do roadmap, nem na sincronização entre máquinas.

Com muitos conteúdos (algumas centenas), a resposta pode ser cortada pela IA: o aviso final diz quantos receberam nota, e os demais mantêm a nota anterior.

### Gemini Notebook e materiais

O Gemini Notebook (antigo NotebookLM, em `notebook.google.com`) lê PDFs (até 200 MB), links e vídeos do YouTube e gera, no **Estúdio**, flashcards, resumos em vídeo (inclusive no formato curto), resumos em áudio e relatórios. A Estudoteca não acessa a sua conta Google: ela leva a fonte até lá e traz os materiais de volta para o item.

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

- **Painel**: feito para começar rápido, com pouca coisa na tela. No topo fica o próximo passo em destaque (o estudo em andamento aberto por último ou, sem nada em andamento, a melhor sugestão), com **▶ Continuar** e **⏱ Foco** num clique. Abaixo vem **Para hoje**: até 5 itens numa lista só (revisões vencidas, o que já está em andamento, com aviso dos parados há 7 dias, e as melhores sugestões); a linha inteira abre o estudo. Depois, uma linha de pendências leva à tela que resolve cada uma (revisões, estudos demais em paralelo, flashcards, tópicos e esquecidos). **🎯 Prioridades** (objetivo principal, **🎯 Priorizar com IA** e Foco do momento, em que até 3 áreas sobem na prioridade) e **📊 Mapa por área** ficam recolhidos, com um resumo no título, e lembram se você os abriu.
- **⏱ Foco**: sessões de 25 min (configurável) com pausa; o tempo focado vai para o item e para o histórico da semana.
- **Revisões espaçadas**: ao marcar como estudado, a revisão é agendada para 3, 7, 21 e 60 dias (configurável).

### Grafo e projetos

- **Grafo**: áreas, subcategorias, estudos e projetos, com as ligações entre estudos. Arraste, use a roda do mouse (ou **＋**, **−** e **⤢** no canto) para zoom, clique para ver detalhes e dê duplo clique para abrir. A busca destaca o que combina e <kbd>Enter</kbd> vai de um resultado ao próximo; **👁 Exibir** escolhe se aparecem estudos, subcategorias, projetos e descartáveis. Teclas: <kbd>+</kbd> e <kbd>−</kbd> (zoom), <kbd>0</kbd> (enquadrar) e <kbd>Esc</kbd> (fechar os detalhes). O layout fica salvo neste navegador: ao voltar, o mapa reaparece onde estava, sem recalcular tudo. Bibliotecas com milhares de estudos continuam fluidas (simulação Barnes–Hut com tempo limitado por quadro, só o que está na tela é desenhado, rótulos sem sobreposição).
- **Projetos**: junte estudos de referência, tarefas e notas; **Planejar com IA** pede escopo de MVP, stack, estrutura e marcos; **Baixar README.md** gera o README com objetivo, tecnologias, roadmap e referências; **Criar repositório** abre o GitHub com nome e descrição preenchidos.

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
  - **📚 Livros e referências**: os PDFs da pasta `books/` do workspace com os capítulos relevantes (clicar num capítulo abre o PDF no Chrome, na página do capítulo; **📥 Biblioteca** copia o PDF para a Estudoteca, para ler com destaques, notas, progresso e texto pesquisável, já ligado ao conhecimento), os livros de referência que não estão no workspace, pelo menos 4 artigos, cursos em inglês e em português e as fontes primárias (documentação oficial, especificação ou palestra de referência). **＋ Biblioteca** salva o material como estudo ligado ao conhecimento.
- **Progresso**: escolher **A estudar**, **Estudando** ou **Estudado**, ou marcar um subtópico, leva o conhecimento para a biblioteca como tópico (id fixo, igual em todas as máquinas), com os subtópicos como aulas e as conexões, referências e livros nas notas. É nesse tópico que ficam as suas anotações, fontes e flashcards; o roadmap só lê o status e as aulas dele. O tópico nasce com a nota de importância do conhecimento (os que já estavam na biblioteca recebem a nota ao abrir o Roadmap, sem contar como edição). O percentual pesa a importância e **Próximos passos** mostra o que está em andamento e o que já foi liberado pelos pré-requisitos.
- **⋯**: **Recarregar do workspace** relê os arquivos do roadmap (depois de editar à mão, sem precisar de commit), **Levar tudo para a biblioteca** cria os tópicos que faltam e **Baixar em Markdown** gera o mesmo arquivo de [`docs/learning-roadmaps/2026-11-23-roadmap-dev-senior.md`](../../docs/learning-roadmaps/2026-11-23-roadmap-dev-senior.md).

O roadmap é dado, não código: fica em [`docs/estudoteca/`](../../docs/estudoteca) e pode ser editado à mão (o [README da pasta](../../docs/estudoteca/README.md) descreve cada arquivo). O `.md` de estudo é gerado, não editado.

```powershell
cd tools\estudoteca
npm test             # contrato do conteúdo, grafo, progresso, sincronização, host e se o .md está em dia
npm run roadmap:md   # valida o roadmap e regrava o .md em docs\learning-roadmaps
npm run books        # cria no catálogo (docs\estudoteca\books.json) as entradas dos PDFs novos de books\
```

Os comandos usam só o Node (sem instalar pacotes). A validação recusa ligação com nó inexistente, ciclo de pré-requisitos, link repetido, conhecimento com menos de 2 artigos, sem curso em inglês e em português, sem fonte primária, sem livro ou com menos de 8 subtópicos, capítulo que não existe no catálogo e briefing com menos de 50 linhas. No estudo escrito por IA, recusa conhecimento sem estudo, artigo com menos de 2.000 palavras nos essenciais ou 1.000 nos demais, resumo com menos de 100 palavras, menos de 10 flashcards, menos de 2 citações de livro e citação de livro fora do catálogo ou de página que o PDF não tem. Ela não confere se a frase citada está mesmo na página: ao editar uma citação, abra o PDF e confira. `npm run books` lê o sumário de cada PDF novo (capítulo e página); confira o resultado e ajuste id, título e capítulos à mão.

### 🗂 Dados no workspace e Git

Com o host local instalado, os dados da Estudoteca moram numa pasta do workspace (padrão `docs/estudoteca`), em arquivos que o Git versiona bem: um JSON por estudo, por projeto e por texto capturado, além do roadmap e do catálogo de livros.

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

O que vai para o Git: estudos, notas, destaques, flashcards, projetos, categorias, progresso e, se a opção estiver ligada, os textos capturados (artigos, transcrições e texto dos PDFs). O que não vai: PDFs, vídeos e áudios guardados na extensão (use o backup .zip), o token do GitHub e as opções do host.

Em **Configurações → Workspace e Git** dá para mudar a pasta de dados, a pasta dos livros, a mensagem do commit, travar a sincronização numa branch e desligar os textos capturados. As opções ficam nesta máquina, em `host/config.json`. O caminho do workspace só muda rodando o `install.ps1` de novo (`-Workspace`, `-DataDir`, `-BooksDir`); `host\uninstall.ps1` remove o registro.

O host é um programa Node que o Chrome inicia quando a extensão pede (native messaging). Ele só lê e grava dentro do workspace configurado, só aceita gravação de JSON em `<dados>/library`, só lê PDFs da pasta dos livros e só responde à extensão cujo ID está no registro. O ID de uma extensão carregada sem compactação vem do caminho da pasta: o `install.ps1` calcula o de `tools\estudoteca\extension`; se a extensão foi carregada de outro lugar, a tela mostra o comando com `-ExtensionId`.

### 🐙 Importar projetos do GitHub

Em **Projetos → 🐙 Importar do GitHub**, os seus repositórios (inclusive privados e de organizações) viram projetos com uma análise geral de cada um.

1. **Uma vez:** crie um OAuth App em [github.com/settings/applications/new](https://github.com/settings/applications/new): nome `Estudoteca`, Homepage URL e Authorization callback URL `https://github.com`. Depois de registrar, marque **Enable Device Flow**, salve e cole o **Client ID** na tela (não precisa de client secret).
2. **Entrar com GitHub:** a extensão mostra um código de 8 letras (já copiado) e abre `github.com/login/device`; cole o código e autorize.
3. Filtre, marque os repositórios e clique em **🔎 Importar e analisar**.

A **análise automática** (sem IA, cerca de 1 s por repositório) lê metadados, linguagens, árvore de arquivos, README, manifestos de dependências e os últimos 100 commits, e mostra no projeto:

- stack detectada (React, Axum, ASP.NET Core, Django, Spring Boot, Docker, GitHub Actions…);
- checagens de boas práticas: README e instruções de execução, descrição e tópicos, licença, `.gitignore`, testes, CI, lint, pastas geradas e arquivos de segredo versionados, e atividade recente;
- uma nota de 0 a 10, ponderada pelas checagens.

Cada ponto a melhorar vira uma tarefa do projeto; ao **↻ Reanalisar**, as tarefas resolvidas são marcadas como feitas e nada é duplicado. Até 12 estudos da biblioteca que compartilham subcategorias com a stack (ex.: Rust, APIs) são vinculados. **✨ Aprofundar com Claude/ChatGPT** manda estrutura, README, manifestos, commits e o resultado das checagens para a IA, que devolve visão geral, arquitetura, pontos fortes, riscos, próximos passos e o que o projeto mostra no portfólio; a resposta volta sozinha para o projeto. Um projeto criado à mão também pode ser analisado: basta preencher a URL do repositório.

O token fica só neste navegador (`chrome.storage.local`, fora dos backups) e a extensão só faz leituras (GET). O GitHub não tem escopo só de leitura para OAuth Apps: para ler repositórios privados, o login pede o escopo `repo`. **Sair** apaga o token; para revogar o acesso, remova o app em [github.com/settings/applications](https://github.com/settings/applications).

## Backup em arquivo

Para manter duas máquinas iguais no dia a dia, use [Dados no workspace e Git](#-dados-no-workspace-e-git). O backup em arquivo serve para levar tudo de uma vez, inclusive PDFs, vídeos e áudios, que não vão para o Git. Em **Configurações → Backup em arquivo**:

- **Exportar backup → Completo (.zip)** baixa `estudoteca-backup-AAAA-MM-DD.zip` com os dados (`estudoteca.json`) e os arquivos (PDFs, vídeos e áudios, em `files/`). **Só dados (.json)** é bem menor, mas os arquivos ficam só na máquina de origem. Com **Incluir textos salvos**, vão também artigos, transcrições e o texto dos PDFs.
- **Importar backup → Mesclar** (aceita .zip e .json) junta com a base atual sem apagar nada: itens iguais (mesmo id, mesma URL ou, para arquivos sem link, o mesmo PDF) ficam com a versão editada por último (só abrir um estudo, ver um material ou revisar cartões não conta como edição), notas e resumos diferentes são concatenados, destaques, subcategorias, ligações e materiais são unidos, cada material fica com a sua edição mais recente (um resumo editado nas duas máquinas guarda as duas versões) e cada flashcard fica com a revisão mais recente. Importar o mesmo arquivo de novo não muda nada.
- **Importar backup → Substituir tudo** apaga a base da máquina e deixa igual ao arquivo.

Se você importar um .json, os itens com arquivo mostram **📎 Anexar o arquivo** ao abrir: escolha o mesmo PDF e tudo (notas, destaques, materiais) continua valendo.

## Automação futura (Gemini Notebook)

Hoje o caminho é manual porque o Gemini Notebook de contas pessoais não tem API pública. Para automatizar depois:

- **API do Gemini Notebook Enterprise** (Google Cloud, em pré-visualização e com licença): cria cadernos e adiciona fontes por chamadas HTTP; confira na documentação quais recursos do Estúdio ela já gera.
- **Automação de navegador** (por exemplo, Playwright com o seu perfil logado) dirigindo a interface do Gemini Notebook, que pode mudar sem aviso.

Nos dois casos, a Estudoteca já tem a "costura": cada envio grava `item.notebook = { url, requestedAt }` (a fila do que você pediu) e os resultados entram como **pacote de materiais**, importado em **Configurações → Importar backup** (.json, ou .zip com os vídeos e áudios em qualquer pasta e o JSON como `estudoteca.json`):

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
| <kbd>/</kbd> | Buscar (na Biblioteca, no Grafo e no Roadmap, vai para a busca da própria tela) |

Para trocar, use `chrome://extensions/shortcuts` (há um botão em **Configurações**).

## Permissões e privacidade

Tudo fica na máquina: dados e textos no `chrome.storage.local`, arquivos (PDFs, vídeos e áudios) no IndexedDB da extensão. Nada é enviado a servidores próprios; a rede é usada só para buscar as páginas e as transcrições que você salva, para ler os seus repositórios na API do GitHub quando você importa ou reanalisa um projeto e para abrir o Claude, o ChatGPT ou o Gemini Notebook quando você pede. A exceção é a **🎯 Nota da IA ao adicionar** (ligada por padrão; desligue em **Configurações → IA**): ao salvar, a IA padrão recebe título, tipo, área, status e um trecho da descrição dos conteúdos novos, nunca os textos salvos nem os arquivos.

| Permissão | Por quê |
|---|---|
| `<all_urls>`, `scripting`, `tabs` | Ler a página ao salvar, salvar todas as abas, baixar o texto ou os metadados de links salvos sem abrir e guardar PDFs de links. Arquivos do computador (`file://`) só são lidos quando você pede para salvar o PDF, vídeo ou áudio aberto na aba |
| `storage`, `unlimitedStorage` | Guardar itens, textos, transcrições e arquivos sem o limite de 10 MB |
| `declarativeNetRequestWithHostAccess` | Três regras, só para requisições feitas pela própria extensão: usar o Origin do YouTube ao buscar transcrições (a API recusa o da extensão), mandar um Referer ao player embutido (sem ele o YouTube mostra "Erro 153") e remover `X-Frame-Options`/CSP dos iframes da tela principal, para abrir a página original ali. A navegação normal não é afetada |
| `nativeMessaging` | Falar com o host local (`tools/estudoteca/host`), que lê e grava a pasta de dados do workspace, entrega os livros e roda o Git. Sem o host instalado, nada disso é usado |
| `contextMenus`, `notifications`, `clipboardWrite`, `favicon` | Menu do botão direito, aviso do fim do foco, prompt na área de transferência e ícone dos sites |
| `sidePanel` | O painel à direita, aberto pelo ícone da extensão ou por <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> |

O HTML dos artigos passa por um sanitizador antes de aparecer, e a CSP padrão das extensões impede scripts das páginas. A página original embutida roda num iframe com `sandbox`, que impede o site de navegar a Estudoteca; a exceção são os PDFs, porque o Chrome não abre o visualizador de PDF em iframe com `sandbox`.

## Como funciona

| Arquivo | Papel |
|---|---|
| `extension/manifest.json` | Manifest V3 |
| `extension/background.js` | Service worker: menus, atalhos, salvar abas, tópicos, transcrições, metadados de links, injeção do prompt na aba da IA e a nota da IA dos conteúdos novos |
| `extension/panel/` | Painel lateral (`chrome.sidePanel`), aberto pelo ícone: acompanha a aba ativa para salvar, anotar tópico e salvar todas as abas |
| `extension/app/` | Tela principal: roteador (`app.js`), estado sincronizado com o storage (`store.js`), ações (`actions.js`), diálogo de adicionar (`add.js`), materiais e Gemini Notebook (`materials.js`), player de arquivos (`media.js`), componentes, player do YouTube via `postMessage`, destaques (CSS Custom Highlight API), foco e motor do grafo em canvas |
| `extension/app/views/` | Painel, Biblioteca, Estudo (`item.js` e os modos de tópico, PDF e mídia em `item-extra.js`), Dias cansados, Flashcards, Grafo, Roadmap (`roadmap.js`) e a tela de estudo de cada conhecimento (`roadmap-topic.js`), Projetos, importação do GitHub (`github.js`), Configurações e o salvamento do arquivo aberto numa aba (`import.js`) |
| `extension/lib/roadmap.js`, `roadmap-markdown.js` | Regras do roadmap, sem DOM: montagem a partir dos arquivos do workspace, validação, etapas, ordem de estudo, layout em camadas do grafo, subtópicos, livros, estudo escrito por IA (artigo, resumo e flashcards), progresso, próximos passos e o tópico da biblioteca; e a geração do Markdown |
| `extension/lib/workspace.js` | Biblioteca ↔ arquivos da pasta de dados (um JSON por estudo, projeto e texto), marcas de exclusão e a regra de quem ganha entre exclusão e edição |
| `extension/app/sync.js`, `workspace-panel.js` | Conversa com o host local, a sincronização (pull, mesclar, gravar, commit e push), a leitura do roadmap e dos livros, o botão **Sincronizar** e o painel das configurações |
| `host/` | Host local de native messaging: `host.js` (protocolo), `workspace.js` (arquivos da pasta de dados, livros em blocos e Git) e `install.ps1` / `uninstall.ps1` |
| `scripts/`, `test/`, `package.json` | Gerador do `.md` do roadmap (`build-roadmap-md.mjs`), catálogo dos livros (`build-books.mjs`) e testes (`node --test`); não fazem parte da extensão carregada no Chrome |
| [`docs/estudoteca/`](../../docs/estudoteca) | Os dados: roadmap, catálogo de livros e a biblioteca sincronizada |
| `extension/app/repos.js` | Importação e análise de repositórios como projetos: tarefas a partir das checagens, estudos relacionados e análise com IA |
| `extension/lib/github.js`, `repo-analysis.js` | Login por Device Flow, API REST do GitHub (repositórios, árvore, README, commits e manifestos) e a análise automática (stack, checagens e nota) |
| `extension/content/extract.js` | Injetado sob demanda: metadados, JSON-LD, artigo (Readability), conversas de IA turno a turno (ChatGPT, Claude, Gemini), blocos de código, dados do YouTube e leitura do painel de transcrição |
| `extension/lib/db.js` | Modelo de dados (itens, arquivos, materiais), armazenamento (`meta`, `item:<id>`, `content:<id>`, `project:<id>`), exportação e importação com mesclagem |
| `extension/lib/files.js`, `zip.js`, `backup.js` | Arquivos no IndexedDB (com impressão digital SHA-256), ZIP sem dependências e backup .zip/.json com pacote de materiais |
| `extension/lib/pdf.js`, `flashcards.js` | Leitura de PDF (metadados, título e texto por página) e flashcards (formatos de importação e revisão Leitner) |
| `extension/lib/classifier.js`, `taxonomy.js` | Áreas, subcategorias, palavras-chave, classificação por n-gramas e detecção de tipo |
| `extension/lib/youtube.js` | Metadados e transcrição pela API interna do YouTube (cliente Android) e parser das legendas |
| `extension/lib/capture.js`, `reader.js` | Captura da aba, item a partir de link, arquivo ou tópico, metadados e modo leitura |
| `extension/lib/prompt.js`, `ai.js` | Prompts (TL;DR, tópico, flashcards, resumo curto, instruções do Gemini Notebook, priorização com IA, análise de repositório e leitura das notas) e injeção no Claude ou no ChatGPT, além da leitura da resposta na aba da IA |
| `extension/lib/markdown.js`, `sanitize.js` | Markdown das notas e sanitização do HTML dos artigos |
| `extension/lib/vendor/readability/` | Mozilla Readability 0.6.0 (Apache-2.0, licença na pasta) |
| `extension/lib/vendor/pdfjs/` | pdf.js 6.5.438 da Mozilla (Apache-2.0, licença na pasta), usado só na tela principal |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "O host local da Estudoteca não está instalado nesta máquina" | Rode `tools\estudoteca\host\install.ps1` (o comando completo aparece em **Configurações → Workspace e Git**). Não precisa reiniciar o navegador |
| "O host local está instalado, mas não aceita esta extensão" | A extensão foi carregada de outra pasta, então tem outro ID. Rode o comando mostrado na tela, que leva `-ExtensionId` |
| "O remoto tem commits que ainda não estão aqui" | Alguém enviou entre o seu pull e o seu push: clique em **Sincronizar** de novo |
| "O pull encontrou conflito fora da biblioteca e foi cancelado" | O conflito é em outro arquivo do workspace: resolva com o Git (pull, corrigir, commit) e sincronize de novo |
| "O git pull falhou: ... would be overwritten by merge" | Há um arquivo alterado à mão que também mudou no remoto. Faça commit ou descarte a alteração e sincronize de novo |
| O capítulo do livro não abre | O PDF precisa estar na pasta dos livros do workspace, com o nome do catálogo (`docs/estudoteca/books.json`). Confira a pasta em **Configurações → Workspace e Git** |
| "Sem transcrição por aqui" | O vídeo pode não ter legendas. Tente **Ler da página do YouTube** ou **Colar manualmente** (copie de "Mostrar transcrição" no YouTube) |
| "O YouTube não deixou tocar o vídeo aqui" | O dono do vídeo bloqueou a incorporação; use **Abrir no YouTube**. Transcrição, notas e TL;DR continuam funcionando |
| "Não deu para montar a leitura" | Páginas que dependem de login ou de JavaScript: salve com a página aberta (o texto vem da aba), use **Página original** ou **Colar o texto manualmente** |
| A Leitura de uma conversa de IA mostra só parte dos prompts | Abra a conversa e use **↻ Atualizar** na Leitura. Se ela foi salva antes desta versão, o texto antigo veio do Readability, que guarda só um trecho. No Gemini, conversas muito longas carregam os turnos antigos ao rolar: deixe a aba aberta e role até o início antes de atualizar |
| O prompt não apareceu no Claude ou no ChatGPT | Faça login, clique no campo de mensagem e cole com <kbd>Ctrl</kbd>+<kbd>V</kbd>: o prompt já está na área de transferência |
| As notas do 🎯 Priorizar com IA não chegaram | Deixe a aba da IA aberta até a resposta terminar. Se mesmo assim não vier, copie o bloco JSON da resposta e use **📋 Colar a resposta** no aviso |
| O conteúdo novo ficou sem 🎯 | Confira se **🎯 Nota da IA ao adicionar** está ligada, se há objetivo principal e se você está logado na IA padrão neste navegador. Depois de uma falha, a nota automática espera 10 minutos; para dar a nota na hora, use **🎯 Priorizar com IA** |
| O 📚 Resumir páginas não voltou sozinho | O Claude às vezes põe textos longos num artefato (painel ao lado) em vez de um bloco no chat. Copie o resumo e use **📋 Colar a resposta** no aviso; a aba fica aberta quando a leitura falha |
| Página original em branco | O site exige login ou bloqueia iframes mesmo sem os cabeçalhos; use **↗ Original** |
| "Esta página não pode ser salva" | Páginas internas do Chrome e da Chrome Web Store não podem ser lidas por extensões. Do computador, a Estudoteca salva PDFs, vídeos e áudios abertos no Chrome; outros arquivos, não |
| "Falta uma permissão do Chrome" ao salvar um arquivo do computador | Em `chrome://extensions`, abra **Detalhes** da Estudoteca e ligue **Permitir acesso aos URLs de arquivo** (vem ligado em extensões carregadas sem compactação). Sem mudar nada: **Escolher o arquivo no computador** já copia o caminho; cole com <kbd>Ctrl</kbd>+<kbd>V</kbd> na janela de escolher arquivo |
| "O arquivo não está nesta máquina" | O item veio de um backup .json (que não leva arquivos). Use **📎 Anexar o arquivo** com o mesmo PDF, vídeo ou áudio, ou importe o backup .zip |
| "Este PDF não tem texto selecionável" | PDF escaneado: leia no modo **📕 PDF** e gere resumos e flashcards no Gemini Notebook, que faz OCR |
| "Não deu para ler o PDF" | Arquivo corrompido ou protegido por senha: abra no leitor de PDF, salve uma cópia sem senha e adicione de novo |
| "Nenhum cartão reconhecido" | Confira o formato: uma pergunta e uma resposta por linha no CSV, ou blocos `P:`/`R:` separados por linha em branco |
| O livro inteiro não coube no prompt | Escolha um capítulo no diálogo de páginas ou aumente o limite em **Configurações → IA** (prompts muito longos podem passar do limite do Claude ou do ChatGPT) |
