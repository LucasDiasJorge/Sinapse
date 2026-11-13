# Estudoteca

Extensão do Chrome para organizar estudos de computação: salva vídeos, cursos, artigos, documentação, repositórios e papers, sugere a área de conhecimento e as subcategorias, e deixa você estudar, anotar e revisar tudo numa tela só. Tem TL;DR com Claude ou ChatGPT, grafo de conexões, triagem rápida, timer de foco, revisões espaçadas e projetos para o GitHub.

Não tem instalador, build nem dependências: é carregar a pasta e usar.

## Instalação

1. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `tools\estudoteca\extension`.
3. Fixe o ícone da Estudoteca na barra (ícone de quebra-cabeça → alfinete).

Na primeira instalação a tela principal abre sozinha. Depois de mudar o código, clique em recarregar na extensão em `chrome://extensions` e recarregue a aba da Estudoteca.

O Chrome mostra o aviso "Ler e alterar todos os dados nos sites" porque a extensão precisa ler as páginas que você salva e baixar o texto de links salvos sem abrir. Veja [Permissões e privacidade](#permissões-e-privacidade).

## Uso

### Salvar

| Como | O que acontece |
|---|---|
| Ícone da extensão (popup) | Mostra título, tipo, área sugerida e subcategorias, todos editáveis. Escolha o status, marque **Importante**, escreva uma nota rápida e salve. Se a página já está salva, o popup mostra o item e deixa trocar o status |
| **Salvar todas** (rodapé do popup) | Salva todas as abas com conteúdo da janela, sem duplicar. Marque **Fechar as abas salvas** para limpar a janela; a Estudoteca fica aberta no lugar |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Salva a aba atual direto; o ícone mostra ✓ (salvo), = (já existia) ou ✕ (página não suportada) |
| Botão direito | **Salvar página**, **Salvar link** (sem abrir) e **Salvar seleção como destaque** |
| **＋ Adicionar links** (tela principal) | Cole vários links, um por linha |

Ao salvar, a extensão guarda o texto principal do artigo (modo leitura, com o Mozilla Readability) ou, para vídeos do YouTube, a transcrição. Vídeos de playlist podem ser salvos como **curso** (opção no popup). Os tipos são detectados pela URL: vídeo, artigo, curso (Udemy, Coursera, Alura, Rocketseat, DIO, freeCodeCamp, playlists…), documentação, repositório, paper/PDF, podcast e livro.

### Organizar

- **Área principal e subcategorias.** São 16 áreas de computação (Algoritmos, Linguagens, Web, Mobile, Engenharia de Software, Arquitetura & System Design, Banco de Dados, IA & ML, Dados & Analytics, DevOps & Cloud, Sistemas & Redes, Segurança, Ferramentas, Carreira, Games, Outros), cada uma com subcategorias e palavras-chave. O título pesa mais que a URL, a descrição e o texto. Ao corrigir a área de um item, a fonte (canal do YouTube, autor ou site) passa a puxar aquela área nos próximos salvamentos.
- **Status.** A estudar, Estudando, Estudado ou Descartável, mais a marca **★ Importante**. Clicar de novo em Estudado ou Descartável volta para A estudar. Descartáveis somem das listas, mas continuam salvos.
- **Triagem** (<kbd>I</kbd> importante, <kbd>L</kbd> depois, <kbd>Enter</kbd> estudar agora, <kbd>D</kbd> descartável, <kbd>→</kbd> pular): um item por vez, para processar o que você salvou sem pensar muito.
- **Biblioteca.** Busca em títulos, notas, destaques, resumos, subcategorias e autores (atalho <kbd>/</kbd>), filtros por status, tipo, área, subcategoria, importantes, revisões, rápidos e esquecidos, ordenação por prioridade e ações em lote.

### Estudar na tela principal

Cada item abre com o conteúdo à esquerda e o painel de estudo à direita.

| Modo | Para quê |
|---|---|
| 🎬 Vídeo + transcrição | Player embutido que retoma de onde você parou. A transcrição acompanha o vídeo, aceita busca e pula para o trecho clicado. Sem legenda no YouTube: **Ler da página do YouTube** ou **Colar manualmente** |
| 📖 Leitura | Texto limpo do artigo, com tamanho de fonte ajustável e progresso de leitura salvo |
| 🌐 Página original | O site, ou o PDF no visualizador do Chrome, dentro da Estudoteca: para docs, papers e páginas que o modo leitura não pega |
| 🎓 Curso | Aulas e módulos com checklist (cole o sumário do curso), progresso e **Continuar no site** |

No painel lateral:

- **Notas** em Markdown, com prévia. ⏱ insere o tempo atual do vídeo como `[12:34]`, que vira um botão que pula o vídeo; `[[ ]]` liga a outro estudo e aparece no grafo.
- **Resumo IA**: cole aqui a resposta do TL;DR para revisar depois.
- **Destaques**: selecione um trecho do texto ou da transcrição para **Destacar**, **Citar nas notas** (com o tempo do vídeo) ou **Explicar com IA**.
- **Detalhes**: título, tipo, área, subcategorias, tempo estimado, conexões, projetos, revisão e exclusão.

### TL;DR com Claude ou ChatGPT

Os botões **✨ TL;DR** montam um prompt com o título, a fonte, a área e o conteúdo (transcrição ou texto do artigo; se faltar, a extensão busca na hora), abrem o Claude ou o ChatGPT numa nova aba e inserem o prompt, com ou sem envio automático. O prompt pede: TL;DR, conceitos-chave, como funciona, exemplo, armadilhas, perguntas de fixação e uma ideia de mini-projeto para o GitHub. O modelo é editável em **Configurações**.

O prompt também vai para a área de transferência: se o site da IA mudar e a inserção falhar, ou se você não estiver logado, basta colar com <kbd>Ctrl</kbd>+<kbd>V</kbd>.

### Painel, foco e revisões

- **Painel**: Continuar de onde parei (com alerta de itens parados há 7 dias), Próximos passos por prioridade, Revisar hoje, Para dias cansados (até 15 min), Foco do momento (até 3 áreas sobem na prioridade), alerta de muitos estudos em paralelo e mapa por área.
- **⏱ Foco**: sessões de 25 min (configurável) com pausa; o tempo focado vai para o item e para o histórico da semana.
- **Revisões espaçadas**: ao marcar como estudado, a revisão é agendada para 3, 7, 21 e 60 dias (configurável).

### Grafo e projetos

- **Grafo**: áreas, subcategorias, estudos e projetos, com as ligações entre estudos. Arraste, use a roda do mouse para zoom, clique para ver detalhes e dê duplo clique para abrir.
- **Projetos**: junte estudos de referência, tarefas e notas; **Planejar com IA** pede escopo de MVP, stack, estrutura e marcos; **Baixar README.md** gera o README com objetivo, tecnologias, roadmap e referências; **Criar repositório** abre o GitHub com nome e descrição preenchidos.

## Backup e sincronização entre máquinas

Em **Configurações → Backup**:

- **Exportar JSON** baixa `estudoteca-backup-AAAA-MM-DD.json`. Com **Incluir textos e transcrições**, o arquivo leva também o conteúdo salvo (fica maior).
- **Importar JSON → Mesclar** junta com a base atual sem apagar nada: itens iguais (mesmo id ou mesma URL) ficam com a versão mais recente, notas e resumos diferentes são concatenados, destaques, subcategorias e ligações são unidos. Importar o mesmo arquivo de novo não muda nada.
- **Importar JSON → Substituir tudo** apaga a base da máquina e deixa igual ao arquivo.

Para usar no trabalho e em casa: exporte numa máquina e importe (mesclar) na outra.

## Atalhos

| Atalho | Ação |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Abrir o popup |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Salvar a aba atual |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> | Abrir a tela principal |
| <kbd>/</kbd> | Buscar na biblioteca |

Para trocar, use `chrome://extensions/shortcuts` (há um botão em **Configurações**).

## Permissões e privacidade

Tudo fica no `chrome.storage.local` da máquina. Nada é enviado a servidores próprios; a rede é usada só para buscar as páginas e as transcrições que você salva e para abrir o Claude ou o ChatGPT quando você pede.

| Permissão | Por quê |
|---|---|
| `<all_urls>`, `scripting`, `tabs` | Ler a página ao salvar, salvar todas as abas e baixar o texto ou os metadados de links salvos sem abrir |
| `storage`, `unlimitedStorage` | Guardar itens, textos e transcrições sem o limite de 10 MB |
| `declarativeNetRequestWithHostAccess` | Três regras, só para requisições feitas pela própria extensão: usar o Origin do YouTube ao buscar transcrições (a API recusa o da extensão), mandar um Referer ao player embutido (sem ele o YouTube mostra "Erro 153") e remover `X-Frame-Options`/CSP dos iframes da tela principal, para abrir a página original ali. A navegação normal não é afetada |
| `contextMenus`, `notifications`, `clipboardWrite`, `favicon` | Menu do botão direito, aviso do fim do foco, prompt na área de transferência e ícone dos sites |

O HTML dos artigos passa por um sanitizador antes de aparecer, e a CSP padrão das extensões impede scripts das páginas. A página original embutida roda num iframe com `sandbox`, que impede o site de navegar a Estudoteca; a exceção são os PDFs, porque o Chrome não abre o visualizador de PDF em iframe com `sandbox`.

## Como funciona

| Arquivo | Papel |
|---|---|
| `extension/manifest.json` | Manifest V3 |
| `extension/background.js` | Service worker: menus, atalhos, salvar abas, transcrições, metadados de links e injeção do prompt na aba da IA |
| `extension/popup/` | Popup de salvar e de salvar todas as abas |
| `extension/app/` | Tela principal: roteador (`app.js`), estado sincronizado com o storage (`store.js`), ações (`actions.js`), componentes, player do YouTube via `postMessage`, destaques (CSS Custom Highlight API), foco e motor do grafo em canvas |
| `extension/app/views/` | Painel, Biblioteca, Estudo, Grafo, Projetos, Triagem e Configurações |
| `extension/content/extract.js` | Injetado sob demanda: metadados, JSON-LD, artigo (Readability), dados do YouTube e leitura do painel de transcrição |
| `extension/lib/db.js` | Modelo de dados, armazenamento (`meta`, `item:<id>`, `content:<id>`, `project:<id>`), exportação e importação com mesclagem |
| `extension/lib/classifier.js`, `taxonomy.js` | Áreas, subcategorias, palavras-chave, classificação por n-gramas e detecção de tipo |
| `extension/lib/youtube.js` | Metadados e transcrição pela API interna do YouTube (cliente Android) e parser das legendas |
| `extension/lib/capture.js`, `reader.js` | Captura da aba, item a partir de link, metadados e modo leitura |
| `extension/lib/prompt.js`, `ai.js` | Prompt do TL;DR e injeção no Claude ou no ChatGPT |
| `extension/lib/markdown.js`, `sanitize.js` | Markdown das notas e sanitização do HTML dos artigos |
| `extension/lib/vendor/readability/` | Mozilla Readability 0.6.0 (Apache-2.0, licença na pasta) |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "Sem transcrição por aqui" | O vídeo pode não ter legendas. Tente **Ler da página do YouTube** ou **Colar manualmente** (copie de "Mostrar transcrição" no YouTube) |
| "O YouTube não deixou tocar o vídeo aqui" | O dono do vídeo bloqueou a incorporação; use **Abrir no YouTube**. Transcrição, notas e TL;DR continuam funcionando |
| "Não deu para montar a leitura" | Páginas que dependem de login ou de JavaScript: salve com a página aberta (o texto vem da aba), use **Página original** ou **Colar o texto manualmente** |
| O prompt não apareceu no Claude ou no ChatGPT | Faça login, clique no campo de mensagem e cole com <kbd>Ctrl</kbd>+<kbd>V</kbd>: o prompt já está na área de transferência |
| Página original em branco | O site exige login ou bloqueia iframes mesmo sem os cabeçalhos; use **↗ Original** |
| "Esta página não pode ser salva" | Páginas internas do Chrome, da Chrome Web Store e arquivos locais não podem ser lidas por extensões |
