---
name: instalar-android
description: Instala ou atualiza o app Sinapse (Android) em um ou mais celulares ligados ao PC por USB ou Wi-Fi, ou gera o APK para mandar a outro celular. Use quando pedirem para instalar, atualizar, reinstalar ou colocar o app da Sinapse num celular (o seu ou de outra pessoa), gerar o APK, ou com /instalar-android [atualizar|primeira-vez|apk].
argument-hint: [atualizar | primeira-vez | apk]
allowed-tools: Read, Bash(*adb.exe*), Bash(*gradlew*), Bash(git status:*), Bash(git log:*)
---

# Instalar ou atualizar a Sinapse no celular

O app fica em `android`, neste repositório, (veja o `README.md` de lá). Dois casos: **atualização** (o app já está no
celular, só vem o código novo; os dados e o token ficam) e **primeira vez** (celular novo: instalar e configurar o
token). Pedido: `$ARGUMENTS` (sem argumento, descubra pelo `adb shell pm list packages com.lucasjorge.sinapse`: se o
pacote existe no celular, é atualização).

Rode tudo a partir de `android`. O `adb` não está no PATH:
`ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"`. Respostas curtas, em português, sem repetir os comandos todos.

## 1. Conferir o PC (só se algo falhar adiante)

- `android/local.properties` precisa de `sdk.dir=C:/Users/<usuário>/AppData/Local/Android/Sdk` (barras normais; as
  barras invertidas escapadas quebram o Gradle com "A sintaxe do nome do arquivo… está incorreta"). O arquivo não vai
  para o Git. Se faltar, crie.
- Sem a pasta `platforms/android-35` no SDK ou sem o `adb.exe`: o PC ainda não tem o SDK. Não aceite licenças por
  conta própria: mostre os dois comandos do README (`sdkmanager --licenses`, depois `sdkmanager "platforms;android-35"
  "build-tools;35.0.0" "platform-tools"`) e peça para a pessoa rodar e aceitar.
- Precisa de JDK 17 ou mais novo (`java -version`).

## 2. Achar os celulares

`"$ADB" devices -l`. Cada linha é um celular (modelo e número de série). Resolva pelo estado:

| Estado | O que fazer |
|---|---|
| `device` | Pronto. |
| `unauthorized` | Pedir para olhar a tela do celular e aceitar **Permitir depuração USB?** (marcar "Sempre permitir"). |
| lista vazia | Cabo só de carga (trocar), USB em "Somente carregar" (mudar para Transferência de arquivos) ou **Depuração USB** desligada. |
| `offline` | `"$ADB" kill-server`, desconectar e reconectar o cabo. |

**Celular que nunca teve a depuração ligada:** Configurações → Sobre o telefone → tocar 7× em **Número da versão**;
depois Sistema → Opções do desenvolvedor → **Depuração USB**.

**Sem cabo (Android 11 ou mais novo):** Opções do desenvolvedor → **Depuração por Wi-Fi** → **Parear dispositivo com
código**. Então `"$ADB" pair <ip>:<porta-do-pareamento>` (a pessoa digita o código de 6 dígitos que aparece na tela) e
`"$ADB" connect <ip>:<porta-da-tela-principal>`. PC e celular na mesma rede.

Com mais de um celular ligado, o `installRelease` do Gradle instala em **todos** de uma vez. Para um só, exporte
`ANDROID_SERIAL=<série>` antes do comando (ou use `adb -s <série>`).

## 3. Atualizar (o app já está lá)

```
./gradlew.bat installRelease
"$ADB" shell am start -n com.lucasjorge.sinapse/.MainActivity
```

Os dados (biblioteca em cópia local, token e configurações) ficam: o app só é substituído. Instale sempre a
**release**: ela passa pelo R8 e usa os perfis de compilação, e abre e rola várias vezes mais rápido que a debug (no
Edge 40 Neo: abertura de 2,5 s para ~0,5 s). As duas são assinadas com a mesma chave de debug deste PC, então uma
atualiza a outra sem perder dados. Use `installDebug` só para depurar. Depois confira que abriu
(`"$ADB" shell pidof com.lucasjorge.sinapse` devolve um número) e, se quiser, veja a tela com
`"$ADB" exec-out screencap -p > $TEMP/sinapse.png` e leia a imagem.

Antes de instalar, se `git status` mostra mudanças em `android/` que ainda não foram testadas, diga que o que vai para o
celular é o estado atual da pasta.

**`INSTALL_FAILED_UPDATE_INCOMPATIBLE`** (ou "assinaturas diferentes"): o app instalado foi assinado por outro PC
(cada PC tem a própria chave de debug). Não dá para atualizar por cima. Avise que desinstalar apaga a cópia local do
app (a biblioteca volta do GitHub, mas as alterações ainda não enviadas se perdem: peça para tocar na nuvem e
sincronizar antes, se o app ainda abrir) e só então rode `"$ADB" uninstall com.lucasjorge.sinapse` e instale de novo
(passo 4). Para evitar o problema daqui em diante, instale sempre a partir do mesmo PC.

## 4. Primeira vez (celular novo)

1. `./gradlew.bat installRelease` e abrir o app (comando acima).
2. O app abre em **Configurações**, com dono `LucasDiasJorge`, repositório `sinapse-dados`, branch `main` e pasta
   de dados vazia (a raiz) já preenchidos. Falta o **token do GitHub**: fine-grained, só o repositório de dados, permissão
   **Contents: Read and write**. O app tem o botão **Criar o token no GitHub ↗**. Um token por celular é o ideal (dá
   para revogar um sem afetar os outros). Nunca peça nem copie o token para este chat, para arquivos ou para o `adb`: a
   pessoa cola direto no campo do celular.
3. Tocar em **Salvar e sincronizar**. Em alguns segundos chegam a biblioteca, as anotações e as aulas.
4. Para o celular passar a ditar anotações, ele precisa do reconhecimento de voz do sistema (app Google); aparelhos
   sem ele mostram um aviso na anotação.

## 5. Celular que não está ligado ao PC: gerar o APK

```
./gradlew.bat assembleRelease
```

Sai em `app/build/outputs/apk/release/app-release.apk` (~2,5 MB). Ele é assinado com a chave de debug deste PC, então
serve para instalar em qualquer celular, e atualizações futuras precisam sair do mesmo PC (veja o erro de assinatura no
passo 3). Entregue o caminho completo do arquivo e explique como levar: cabo (copiar para o celular), Drive, WhatsApp ou
e-mail para si mesmo; no celular, abrir o arquivo e permitir **Instalar apps desconhecidos** para o app que o abriu.
O Play Protect pode avisar que o app não é conhecido: **Instalar mesmo assim**. Em seguida, o passo 4 (token).

Não suba o APK para repositório público nem o mande a terceiros: a chave de debug não é secreta, mas o app vem
configurado para o repositório privado do workspace.

## 6. Fechar

Diga em poucas linhas: em quais celulares instalou (modelo), se era atualização ou primeira vez, e o que falta na mão da
pessoa (aceitar o aviso, colar o token). Se um passo falhou, a mensagem exata e o que foi feito. Não faça commit nem push
a menos que peçam.

## Se o build falhar

- `e: file:///…` do Kotlin: erro de compilação do código do app; corrija na fonte e rode de novo (o primeiro build
  baixa dependências e leva uns 3 minutos; os seguintes, menos de 1).
- `SDK location not found`: o `local.properties` (passo 1).
- Falta de memória: feche o Android Studio ou rode `./gradlew.bat --stop` e tente de novo.
