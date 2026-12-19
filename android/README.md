# Sinapse para Android

O app da Sinapse no celular: a mesma biblioteca da extensão, sincronizada pelo mesmo repositório Git de dados (`sinapse-dados`). Ele lê e grava os dados (na raiz do repositório) direto no GitHub, sem clone e sem servidor próprio. No computador, o **🔄 Sincronizar** da extensão traz o que você fez no celular, com as regras de mesclagem que ela já usa entre duas máquinas.

| Aba | O que dá para fazer |
|---|---|
| **Biblioteca** | Buscar e filtrar os estudos (status, importantes, área) e ordenar por prioridade, data ou título. No estudo: trocar o status (estudado agenda a revisão, como na extensão), ★ importante, progresso, área, aulas do curso, abrir o original, ver os destaques, a nota da IA, as notas (e editá-las), o resumo, os materiais e o **texto capturado**: o artigo, a transcrição do vídeo ou o texto do PDF em blocos de 10 páginas |
| **Anotações** | As anotações por voz, agrupadas por área, com as respostas da IA. **Nova anotação** já começa ouvindo (ditado em pt-BR pelo reconhecimento de voz do Android). A área é sugerida pelo texto, com as palavras-chave das áreas da biblioteca, ou escolhida à mão. Compartilhar um texto de outro app com a Sinapse também vira anotação |
| **Revisar** | Os flashcards vencidos de todos os estudos, em sessões de 20, com a mesma revisão Leitner da extensão (Errei, Difícil, Acertei). O número na aba é o que está vencido |
| **Aulas** | As aulas do workspace (`aulas/<área>/*.json`), em trilhas por área e assunto: os passos com o capítulo, o texto, os quadros, o que mudou, os números com a seta de melhora ou piora e o teste rápido. O andamento vai para o computador (`meta.course`) |

O diagrama animado das aulas fica só na extensão; no celular aparecem o texto e os números de cada passo. Também ficam de fora os PDFs, vídeos e áudios guardados na extensão (eles não vão para o Git), os projetos, o roadmap e as perguntas à IA.

## Widget e comando de voz

- **Widget da tela inicial** (segure na tela inicial → Widgets → Sinapse): os commits de hoje e a sequência de dias, a aula do dia e a próxima pergunta ainda sem resposta. Tocar na aula ou na pergunta abre a tela dela; o 🎙 e a pílula 🔥 são o comando de voz. Atualiza sozinho com a biblioteca, a cada 15 min e a cada 30 min.
- **"Já commitei hoje?" por voz:** o 🎙 do widget (ou o atalho "Perguntar por voz", ao segurar o ícone do app) ouve a pergunta e responde falando, com as mesmas frases do PC. A pílula 🔥 e o atalho "Já commitei hoje?" respondem direto. O reconhecimento de voz escreve "commitei" de muitos jeitos ("comentei", "comitê"): o app olha as cinco transcrições mais prováveis e aceita as palavras parecidas. A resposta lê as contribuições no GitHub na hora, em qualquer rede.
- **Voz da resposta:** a mais natural em português que o celular tem (as neurais online do Google, com internet). O botão 🔊 Voz do cartão troca e guarda a escolha.

## Instalar

### 1. Gerar o APK

Precisa do JDK 17 ou mais novo e do Android SDK (API 35).

- **Android Studio:** abra a pasta `android`. Ele instala o SDK e pede para aceitar as licenças. Depois, **Run** com o celular ligado por USB (com a depuração USB ligada), ou **Build → Build APK(s)**.
- **Linha de comando:** com o SDK instalado (o Android Studio instala em `%LOCALAPPDATA%\Android\Sdk`), na pasta `android`:

  ```powershell
  .\gradlew.bat assembleRelease
  ```

  O APK sai em `app\build\outputs\apk\release\app-release.apk`. Ele é assinado com a chave de debug desta máquina, que serve para instalar no seu celular (copie o arquivo e abra; o Android pede para permitir instalar de fontes desconhecidas). Se o Gradle não achar o SDK, crie `android\local.properties` com `sdk.dir=C\:\\Users\\<você>\\AppData\\Local\\Android\\Sdk`.

  Só pelas ferramentas de linha de comando, sem o Android Studio: baixe as *Command line tools* em developer.android.com/studio, extraia em `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest` e rode `sdkmanager --licenses` (leia e aceite) e `sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"`.

### 2. Criar o token do GitHub

O repositório do workspace é privado, então o app precisa de um token. Toque em **Criar o token no GitHub ↗** no app: o formulário de lá já vem com o nome, a permissão (*Contents: Read and write*) e a validade de um ano. Falta:

- **Repository access:** *Only select repositories* → o repositório do workspace;
- **Generate token** e copiar (quando vencer, o app avisa e é só colar um novo).

### 3. Configurar o app

Na primeira vez o app pede só o **link do repositório** (já preenchido com o deste workspace) e o **token**: toque em **Colar** e em **Conectar**. A branch é descoberta sozinha; ela, a pasta de dados e a mensagem do commit ficam em **Configurações → Avançado**. O token fica cifrado com uma chave do Android Keystore deste aparelho e não vai para o backup do Google.

## Como a sincronização funciona

1. O app lê a ponta da branch e a árvore da pasta de dados (a raiz do `sinapse-dados`) pela API do GitHub.
2. Baixa só os arquivos cujo blob mudou desde a última vez: estudos (`library/items`), anotações (`library/notes`), a `meta.json` e as aulas. O texto capturado de um estudo (`library/contents`) só é baixado quando você abre a aba **Texto** dele, e fica em cache.
3. Um arquivo editado no celular que também mudou no GitHub é mesclado com as regras do `importData` da extensão: no estudo, vale a edição mais recente, as notas e os resumos diferentes são juntados, destaques e subcategorias são unidos e cada flashcard fica com a revisão mais recente; na anotação, vale a edição mais recente; entre uma exclusão e uma edição, vence a mais recente. Na `meta.json` o celular só muda o progresso das aulas, que é mesclado como na extensão.
4. O que mudou no celular vai num commit só (a mensagem é configurável), por cima da ponta lida no passo 1. A branch avança sem forçar: se alguém enviou um commit no meio, o app puxa de novo e tenta outra vez.

Os arquivos são gravados no mesmo formato do `stableJson` da extensão (chaves em ordem, 2 espaços, uma quebra de linha no fim), então o diff mostra só o que mudou. Excluir uma anotação grava a marca de exclusão (`"deleted": true`), que exclui também no computador.

**Quando sincroniza:** ao abrir o app, ao sair dele (se há algo para enviar), a cada 2 h com internet (WorkManager) e quando você toca na nuvem, no topo. A automática pode ser desligada nas configurações. O ícone da nuvem mostra o estado: com um número, as alterações por enviar; riscada, a última tentativa falhou (a mensagem aparece embaixo).

**No computador:** depois de usar o celular, clique em **🔄 Sincronizar** na Sinapse. Ela faz o `git pull`, vê os arquivos que o celular mudou e mescla na base dela.

## Estrutura

| Arquivo | Papel |
|---|---|
| `data/StableJson.kt` | O JSON estável da extensão, inclusive a ordem de chaves do JavaScript e o escape do `JSON.stringify` |
| `data/Merge.kt` | Caminhos da pasta de dados (`fileNameOf`), a mesclagem de estudos, anotações, lápides e progresso das aulas, e o id de blob do Git |
| `data/GitHubApi.kt` | A Git Data API: ref, commit, árvore, blob, criar árvore e commit e avançar a branch |
| `data/SyncEngine.kt` | Puxar, mesclar e enviar; o texto capturado sob demanda |
| `data/LocalStore.kt` | A cópia de trabalho (`files/mirror`), o estado da sincronização e o cache dos textos |
| `data/Model.kt` | Estudos, anotações, áreas, aulas, flashcards (Leitner) e a classificação das anotações |
| `data/Repository.kt` | O estado da tela e as edições (status, notas, cartões, anotações, aulas) |
| `data/Daily.kt` | O plano do dia: a aula, as perguntas (das aulas e os cenários de `plano/perguntas.json`) o histórico das respostas e as notas de 1 a 3 (`plano/respostas/android.json`), que o plano do dia do PC usa para escolher e criar as próximas |
| `SinapseWidget.kt` | O widget da tela inicial |
| `VoiceActivity.kt`, `Speaker.kt`, `data/CommitAnswer.kt` | O comando de voz: o cartão que ouve e responde, a escolha da voz e a resposta (as frases do `commitAnswer` do PC) |
| `Notifier.kt`, `ui/QuestionsScreen.kt` | As notificações e as telas das perguntas: a pergunta aberta pela notificação, as de hoje, os cenários e o histórico |
| `data/Settings.kt`, `SyncConfig.kt` | Configurações e o token cifrado no Keystore |
| `ui/` | As telas em Jetpack Compose (tema escuro e claro da Sinapse, fonte OpenDyslexic) |

## Testes

`.\gradlew.bat test` roda os testes JVM (`app/src/test`). O principal regrava todos os JSONs reais de `library/` do `sinapse-dados` (ao lado deste repositório, ou em `SINAPSE_DADOS`) e confere que saem byte a byte iguais. Os outros conferem a mesclagem, a ordem das chaves, o nome dos arquivos, o id de blob do Git, a classificação e o Leitner.

A fonte OpenDyslexic (SIL Open Font License, em `FONT-OFL.txt`) foi convertida dos `.woff2` da extensão para `.otf`, que o Android lê.
