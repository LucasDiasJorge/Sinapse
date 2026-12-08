<#
.SYNOPSIS
  Instala a Sinapse do zero: dependências, uma pasta como workspace, o host local, a extensão no Chrome, o app na Área
  de Trabalho (com a barra de estudo) e, se quiser, a voz neural. Para usuário comum, sem admin (o winget pode pedir
  permissão para instalar o Node, o Git ou o Python).
.DESCRIPTION
  Passos:
    1. Dependências: Chrome, Node.js (LTS) e Git. O que faltar é instalado pelo winget (perguntando antes).
    2. Workspace: o repositório de dados (padrão: ..\sinapse-dados, ao lado desta pasta), com a biblioteca na raiz e
       os livros em books. Os clones dos projetos ficam em -ReposDir (padrão: Projetos, dentro dele). Criada se não existir; vira um repositório Git (git init) se ainda não for, para o Sincronizar.
    3. O app: se esta pasta já está dentro do workspace, fica onde está; senão, é copiada para
       %LOCALAPPDATA%\Programs\Sinapse (assim apagar a pasta baixada não quebra nada).
    4. O host local (host\install.ps1), que lê e grava o workspace, roda o Git e fala com o Windows.
    5. A extensão no Chrome: o Chrome só aceita extensão sem compactação pela tela dele. O script abre
       chrome://extensions, copia o caminho da pasta e espera você clicar em "Carregar sem compactação".
    6. O app na Área de Trabalho e no Menu Iniciar e a barra de estudo (desktop\install.ps1).
    7. A voz neural das respostas (Piper, uns 100 MB, precisa do Python 3). Opcional.
  Pode rodar de novo quando quiser: o que já está pronto é conferido e mantido.
  Para trazer os dados de outra máquina: na Sinapse, Configurações → Backup → Importar o .zip do "Backup geral" (ou
  Sincronizar, se o workspace já tem os dados de lá pelo Git).
.PARAMETER Workspace
  Pasta do workspace. Sem ela, o script pergunta (padrão: o workspace em que esta pasta está, ou Documentos\Sinapse).
.PARAMETER AppDir
  Onde instalar o app. Padrão: esta pasta, se ela está dentro do workspace; senão, %LOCALAPPDATA%\Programs\Sinapse.
.PARAMETER DataDir
  Pasta dos dados, relativa ao workspace (padrão: "." no repositório de dados; docs/estudoteca no formato antigo).
.PARAMETER ReposDir
  Pasta dos clones dos projetos: relativa ao workspace ou um caminho absoluto (padrão: Projetos).
.PARAMETER BooksDir
  Pasta dos livros em PDF, relativa ao workspace (padrão: books).
.PARAMETER Yes
  Sem perguntas: aceita os padrões e instala o que faltar.
.PARAMETER Voice
  Instala a voz neural sem perguntar (e o Python, se faltar).
.PARAMETER NoVoice
  Não instala a voz neural.
.PARAMETER SkipChrome
  Não espera a extensão no Chrome nem cria o app na Área de Trabalho (para preparar só o workspace e o host).
.PARAMETER ChromeProfile
  Pasta do perfil do Chrome (ex.: Default, "Profile 1"), se a extensão estiver em mais de um.
.PARAMETER NoBar
  Não abre nem reinicia a barra de estudo no fim.
.EXAMPLE
  .\install.ps1
.EXAMPLE
  .\install.ps1 -Workspace D:\Estudos -Yes -Voice
#>
[CmdletBinding()]
param(
  [string]$Workspace,
  [string]$AppDir,
  [string]$DataDir,
  [string]$BooksDir,
  [string]$ReposDir,
  [switch]$Yes,
  [switch]$Voice,
  [switch]$NoVoice,
  [switch]$SkipChrome,
  [string]$ChromeProfile,
  [switch]$NoBar
)

$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$steps = 7
$voiceId = 'pt_BR-faber-medium'

function Write-Step([int]$Number, [string]$Text) {
  Write-Host ''
  Write-Host "[$Number/$steps] $Text" -ForegroundColor Cyan
}
function Write-Done([string]$Text) { Write-Host "  ✓ $Text" -ForegroundColor Green }

function Confirm-Choice([string]$Question, [bool]$Default = $true) {
  if ($Yes) { return $Default }
  $answer = Read-Host "  $Question $(if ($Default) { '[S/n]' } else { '[s/N]' })"
  if (-not $answer) { return $Default }
  return $answer -match '^\s*(s|sim|y|yes)\s*$'
}

# O PATH muda depois de um winget install: relê o da máquina e o do usuário.
function Update-Path { $env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';' }

function Find-Program([string]$Command, [string[]]$Candidates) {
  $found = Get-Command $Command -CommandType Application -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike '*\WindowsApps\*' } | Select-Object -First 1
  if ($found) { return $found.Source }
  return $Candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
}

function Find-Chrome {
  foreach ($key in 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    $path = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).'(default)'
    if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
  }
  return Find-Program 'chrome.exe' @((Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'), (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'))
}
function Find-Node { Find-Program 'node.exe' @((Join-Path $env:ProgramFiles 'nodejs\node.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')) }
function Find-Git { Find-Program 'git.exe' @((Join-Path $env:ProgramFiles 'Git\cmd\git.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe')) }
function Find-Python {
  $local = Join-Path $env:LOCALAPPDATA 'Programs\Python'
  $installed = @(Get-ChildItem -LiteralPath $local -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue | Sort-Object { [int]($_.Name.Substring(7)) } -Descending | ForEach-Object { Join-Path $_.FullName 'python.exe' })
  return Find-Program 'python.exe' $installed
}

# Instala pelo winget (pede confirmação, a não ser com -Yes) e devolve o caminho achado depois.
function Install-Dependency([string]$Name, [string]$WingetId, [scriptblock]$Find, [bool]$Required = $true) {
  $path = & $Find
  if ($path) { return $path }
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    if ($Required) { throw "Não achei o $Name e o winget não está disponível: instale o $Name e rode de novo." }
    return $null
  }
  if (-not (Confirm-Choice "O $Name não está instalado. Instalar agora pelo winget ($WingetId)?")) {
    if ($Required) { throw "A Sinapse precisa do $Name." }
    return $null
  }
  & winget install --id $WingetId --exact --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Update-Path
  $path = & $Find
  if (-not $path -and $Required) { throw "O winget terminou, mas não achei o $Name. Abra um terminal novo e rode o instalador de novo." }
  return $path
}

# Perfis do Chrome em que a extensão está carregada (ela aparece nas preferências do perfil).
function Find-ExtensionProfiles([string]$Id) {
  $userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
  if (-not (Test-Path -LiteralPath $userData)) { return @() }
  return @(Get-ChildItem -LiteralPath $userData -Directory | Where-Object {
      $dir = $_.FullName
      @('Secure Preferences', 'Preferences') | Where-Object { Select-String -LiteralPath (Join-Path $dir $_) -SimpleMatch "`"$Id`"" -Quiet -ErrorAction SilentlyContinue }
    } | ForEach-Object { $_.Name })
}

function Select-Folder([string]$Default) {
  if ($Yes) { return $Default }
  $result = $null
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = 'Pasta do workspace da Sinapse (dados, livros e clones dos projetos)'
    $dialog.ShowNewFolderButton = $true
    if (Test-Path -LiteralPath $Default) { $dialog.SelectedPath = $Default }
    $result = $dialog.ShowDialog()
  } catch {
    # Sem janela (sessão sem interface): pergunta no terminal.
    $typed = Read-Host "  Pasta do workspace [$Default]"
    return $(if ($typed) { $typed } else { $Default })
  }
  if ($result -ne [System.Windows.Forms.DialogResult]::OK) { throw 'Instalação cancelada: nenhuma pasta escolhida.' }
  return $dialog.SelectedPath
}

Write-Host 'Instalador da Sinapse' -ForegroundColor White
Write-Host "  Origem: $source"

# ---------- 1. dependências ----------
Write-Step 1 'Dependências'
$chrome = Install-Dependency 'Google Chrome' 'Google.Chrome' { Find-Chrome } (-not $SkipChrome)
$node = Install-Dependency 'Node.js' 'OpenJS.NodeJS.LTS' { Find-Node }
$nodeMajor = [int]((& $node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 18) { throw "O Node.js $(& $node --version) é antigo: a Sinapse precisa do 18 ou mais novo (winget upgrade OpenJS.NodeJS.LTS)." }
$git = Install-Dependency 'Git' 'Git.Git' { Find-Git }
if ($chrome) { Write-Done "Chrome: $chrome" }
Write-Done "Node.js $(& $node --version): $node"
Write-Done "Git: $git"

# ---------- 2. workspace ----------
Write-Step 2 'Workspace'
$toolsParent = Split-Path $source -Parent
$inWorkspace = (Split-Path $toolsParent -Leaf) -eq 'tools'
if (-not $Workspace) {
  $sibling = Join-Path $toolsParent 'sinapse-dados'
  $default = if (Test-Path -LiteralPath (Join-Path $sibling '.git')) { $sibling } elseif ($inWorkspace) { Split-Path $toolsParent -Parent } else { Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Sinapse' }
  $Workspace = Select-Folder $default
}
$Workspace = [System.IO.Path]::GetFullPath($Workspace).TrimEnd('\')
if (-not (Test-Path -LiteralPath $Workspace)) {
  New-Item -ItemType Directory -Path $Workspace | Out-Null
  Write-Done "Pasta criada: $Workspace"
}
if (-not (Test-Path -LiteralPath (Join-Path $Workspace '.git'))) {
  if (-not (Confirm-Choice "$Workspace ainda não é um repositório Git (o Sincronizar usa o Git). Criar (git init)?")) { throw 'A Sinapse precisa de um workspace com Git.' }
  & $git -C $Workspace init --initial-branch=main | Out-Host
  if ($LASTEXITCODE) { throw 'O git init falhou.' }
}
Write-Done "Workspace: $Workspace"
if (-not (& $git -C $Workspace config user.email)) {
  Write-Warning "O Git não tem nome e e-mail configurados: o Sincronizar não consegue fazer commit. Rode: git config --global user.name ""Seu Nome""; git config --global user.email voce@exemplo.com"
}

# ---------- 3. o app ----------
Write-Step 3 'App'
if (-not $AppDir) {
  # Um clone do repositório da Sinapse fica onde está (é dele que vêm as atualizações); uma pasta baixada é copiada.
  $AppDir = if ($source.StartsWith("$Workspace\", [StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath (Join-Path $source '.git'))) { $source } else { Join-Path $env:LOCALAPPDATA 'Programs\Sinapse' }
}
$AppDir = [System.IO.Path]::GetFullPath($AppDir).TrimEnd('\')
if ($AppDir -ne $source) {
  # Só o que o app usa; os arquivos que os instaladores geram para esta máquina não são copiados nem apagados.
  & robocopy $source $AppDir /E /NFL /NDL /NJH /NJS /NP /XD test node_modules .git /XF config.json run-host.bat com.lucasjorge.estudoteca.json EstudotecaBarra.json 'Sinapse-*.ico' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Não deu para copiar o app para $AppDir (robocopy $LASTEXITCODE)." }
  Write-Done "Copiado para $AppDir"
} else {
  Write-Done "No lugar: $AppDir"
}
$extensionDir = Join-Path $AppDir 'extension'
. (Join-Path $AppDir 'scripts\extension-id.ps1')
$extensionId = Get-UnpackedExtensionId $extensionDir

# ---------- 4. host local ----------
Write-Step 4 'Host local (dados no workspace, Git e Windows)'
$hostArgs = @{ Workspace = $Workspace }
if ($DataDir) { $hostArgs.DataDir = $DataDir }
if ($BooksDir) { $hostArgs.BooksDir = $BooksDir }
if ($ReposDir) { $hostArgs.ReposDir = $ReposDir }
$global:LASTEXITCODE = 0
& (Join-Path $AppDir 'host\install.ps1') @hostArgs
if ($LASTEXITCODE) { throw 'O host local não ficou pronto (veja o erro acima).' }

# ---------- 5. extensão no Chrome ----------
Write-Step 5 'Extensão no Chrome'
$profiles = @()
if ($SkipChrome) {
  Write-Host '  Pulado (-SkipChrome).'
} else {
  $profiles = Find-ExtensionProfiles $extensionId
  if ($profiles) {
    Write-Done "Já carregada (ID $extensionId, perfil $($profiles -join ', '))."
  } else {
    Set-Clipboard -Value $extensionDir
    Start-Process -FilePath $chrome -ArgumentList 'chrome://extensions'
    Write-Host '  O Chrome só aceita extensão sem compactação pela tela dele. Na aba chrome://extensions que abriu:'
    Write-Host '    1. Ligue o "Modo do desenvolvedor" (canto de cima, à direita).'
    Write-Host '    2. Clique em "Carregar sem compactação" e cole o caminho (já copiado):'
    Write-Host "       $extensionDir" -ForegroundColor Yellow
    Write-Host '  Esperando a extensão aparecer no Chrome (até 15 min; Ctrl+C cancela)…'
    $deadline = (Get-Date).AddMinutes(15)
    while (-not $profiles -and (Get-Date) -lt $deadline) {
      Start-Sleep -Seconds 2
      $profiles = Find-ExtensionProfiles $extensionId
    }
    if (-not $profiles) { throw "A extensão não apareceu no Chrome. Carregue $extensionDir e rode o instalador de novo." }
    Write-Done "Carregada (ID $extensionId, perfil $($profiles -join ', '))."
  }
}

# ---------- 6. app na Área de Trabalho ----------
Write-Step 6 'App na Área de Trabalho e barra de estudo'
if ($SkipChrome) {
  Write-Host '  Pulado (-SkipChrome): rode de novo sem ele depois de carregar a extensão.'
} else {
  $desktopArgs = @{}
  if ($ChromeProfile) { $desktopArgs.ChromeProfile = $ChromeProfile }
  if ($NoBar) { $desktopArgs.NoBar = $true }
  & (Join-Path $AppDir 'desktop\install.ps1') @desktopArgs
  Write-Done 'Atalhos "Sinapse" na Área de Trabalho e no Menu Iniciar.'
}

# ---------- 7. voz neural ----------
Write-Step 7 'Voz neural das respostas (opcional)'
$voiceReady = Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA "Estudoteca\tts\voices\$voiceId.onnx")
$wantVoice = if ($voiceReady -or $NoVoice) { $false } elseif ($Voice) { $true } else { Confirm-Choice 'Instalar a voz neural (Piper, uns 100 MB, roda no computador)?' ([bool](Find-Python)) }
if ($wantVoice) {
  $python = if ($Voice) { Install-Dependency 'Python 3' 'Python.Python.3.13' { Find-Python } } else { Find-Python }
  if (-not $python) {
    Write-Host '  Sem o Python: a resposta usa a voz do Windows. Dá para baixar a voz depois em Configurações → Voz.'
  } else {
    $ttsModule = ([Uri](Join-Path $AppDir 'host\tts.js')).AbsoluteUri
    $global:LASTEXITCODE = 0
    & $node --input-type=module -e "import { createTts } from '$ttsModule'; const r = await createTts().ttsInstall({ voice: '$voiceId' }); console.log(r.voices.join(', '));"
    if ($LASTEXITCODE) { Write-Warning 'A voz não foi instalada; dá para baixar depois em Configurações → Voz.' } else { Write-Done 'Voz Faber instalada.' }
  }
} elseif ($voiceReady) {
  Write-Done 'Voz Faber já instalada.'
} else {
  Write-Host '  Pulado: a resposta usa a voz do Windows (dá para baixar a neural depois em Configurações → Voz).'
}

Write-Host ''
Write-Host 'Sinapse instalada.' -ForegroundColor Green
Write-Host "  Workspace: $Workspace"
Write-Host "  App:       $AppDir"
Write-Host "  Extensão:  $extensionId"
Write-Host '  Abra pelo atalho "Sinapse" na Área de Trabalho (ou recarregue a extensão em chrome://extensions).'
Write-Host '  Dados de outra máquina: Configurações → Backup → Importar o .zip do "Backup geral" (ou Sincronizar, se o workspace já os tem pelo Git).'
