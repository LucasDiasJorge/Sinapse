<#
.SYNOPSIS
  Instala o host local da Sinapse só para o usuário atual (sem admin) e confere se o navegador vai achá-lo.
.DESCRIPTION
  O host é o que deixa a extensão ler e gravar a pasta de dados do workspace, abrir os livros e rodar git pull,
  commit e push pelo botão Sincronizar. Este script grava config.json, run-host.bat e o manifest do host nesta
  pasta e registra o host em HKCU:\Software\Google\Chrome\NativeMessagingHosts (o Edge lê a mesma chave).
  No fim, chama o host como o navegador chama; sai com código 1 se algo falhar.
  Pode rodar de novo quando quiser: as opções já escolhidas na extensão (branch, mensagem do commit) são mantidas.
  Se mover o workspace ou a pasta da extensão, rode de novo.
.PARAMETER Workspace
  Raiz do repositório Git onde ficam os dados. Padrão: o repositório de dados ao lado deste (..\sinapse-dados) ou, no
  formato antigo, o workspace em que esta pasta está (<workspace>\tools\estudoteca\host).
.PARAMETER DataDir
  Pasta dos dados, relativa ao workspace ("." é a raiz). Padrão: a já configurada; senão docs/estudoteca, se existir, ou ".".
.PARAMETER ReposDir
  Pasta dos clones dos projetos: relativa ao workspace ou um caminho absoluto. Padrão: a já configurada ou Projetos.
.PARAMETER BooksDir
  Pasta dos livros em PDF, relativa ao workspace. Padrão: a já configurada ou books.
.PARAMETER ExtensionId
  ID da extensão em chrome://extensions, se ela foi carregada de outra pasta que não <esta ferramenta>\extension.
  O ID de uma extensão sem compactação vem do caminho da pasta; o script calcula o da pasta padrão sozinho.
#>
[CmdletBinding()]
param(
  [string]$Workspace,
  [string]$DataDir,
  [string]$BooksDir,
  [string]$ReposDir,
  [string[]]$ExtensionId = @()
)

$ErrorActionPreference = 'Stop'
$hostName = 'com.lucasjorge.estudoteca'
$hostDir = $PSScriptRoot
$toolDir = Split-Path $hostDir -Parent
$extensionDir = Join-Path $toolDir 'extension'

if (-not $Workspace) {
  $toolsDir = Split-Path $toolDir -Parent
  $sibling = Join-Path $toolsDir 'sinapse-dados'
  if (Test-Path -LiteralPath (Join-Path $sibling '.git')) { $Workspace = $sibling }
  elseif ((Split-Path $toolsDir -Leaf) -eq 'tools') { $Workspace = Split-Path $toolsDir -Parent }
  else { throw 'Informe -Workspace "C:\caminho\do\repositorio de dados": não achei ..\sinapse-dados ao lado desta pasta.' }
}
$Workspace = (Resolve-Path -LiteralPath $Workspace).Path.TrimEnd('\')
if (-not (Test-Path -LiteralPath (Join-Path $Workspace '.git'))) { throw "$Workspace não é um repositório Git." }

# O do PATH ou, se não houver, o primeiro caminho de instalação padrão que existir.
function Find-File([string]$Command, [string[]]$Candidates) {
  $found = Get-Command $Command -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.Source }
  return $Candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
}
$node = Find-File 'node.exe' @(Join-Path $env:ProgramFiles 'nodejs\node.exe')
if (-not $node) { throw 'Não achei o Node.js. Instale a versão LTS (por exemplo: winget install OpenJS.NodeJS.LTS) e rode de novo.' }
$git = Find-File 'git.exe' @((Join-Path $env:ProgramFiles 'Git\cmd\git.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe'))
if (-not $git) { throw 'Não achei o Git. Instale o Git for Windows e rode de novo.' }

# ID de extensão sem compactação (calculado do caminho da pasta, como o Chrome faz).
. (Join-Path $toolDir 'scripts\extension-id.ps1')
$ids = @(Get-UnpackedExtensionId $extensionDir) + @($ExtensionId | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($id in $ids) { if ($id -notmatch '^[a-p]{32}$') { throw "ID de extensão inválido: $id (são 32 letras de a a p; copie de chrome://extensions)." } }
$ids = @($ids | Select-Object -Unique)

$utf8 = New-Object System.Text.UTF8Encoding $false
function Write-Utf8([string]$Path, [string]$Text) { [System.IO.File]::WriteAllText($Path, $Text, $utf8) }

# Mantém o que já foi configurado (pela extensão ou por uma instalação anterior).
$configFile = Join-Path $hostDir 'config.json'
# Dados na raiz de um repositório só deles ("."), ou em docs/estudoteca no formato antigo (tudo num workspace só).
$defaultData = if (Test-Path -LiteralPath (Join-Path $Workspace 'docs\estudoteca')) { 'docs/estudoteca' } else { '.' }
$config = [ordered]@{ dataDir = $defaultData; booksDir = 'books'; reposDir = 'Projetos'; branch = ''; commitMessage = 'estudoteca: sincroniza estudos'; includeTexts = $true }
if (Test-Path -LiteralPath $configFile) {
  try {
    $previous = [System.IO.File]::ReadAllText($configFile) | ConvertFrom-Json
    foreach ($name in @($config.Keys)) { if ($null -ne $previous.$name) { $config[$name] = $previous.$name } }
  } catch {
    Write-Warning "config.json anterior ilegível: usando os padrões. ($($_.Exception.Message))"
  }
}
if ($DataDir) { $config.dataDir = $DataDir.Replace('\', '/').Trim('/') }
if ($BooksDir) { $config.booksDir = $BooksDir.Replace('\', '/').Trim('/') }
if ($ReposDir) { $config.reposDir = if ([System.IO.Path]::IsPathRooted($ReposDir)) { [System.IO.Path]::GetFullPath($ReposDir).TrimEnd('\') } else { $ReposDir.Replace('\', '/').Trim('/') } }
foreach ($relative in @($config.dataDir, $config.booksDir, $config.reposDir | Where-Object { -not [System.IO.Path]::IsPathRooted($_) })) {
  if ([System.IO.Path]::IsPathRooted($relative) -or $relative -match '(^|/)\.\.(/|$)') { throw "Use uma pasta dentro do workspace, com caminho relativo: $relative" }
}
$config.workspace = $Workspace
$config.gitExe = $git
Write-Utf8 $configFile ($config | ConvertTo-Json)

# O Chrome roda o .bat pelo cmd.exe; o "@echo off" mantém o stdout limpo para o protocolo.
$bat = Join-Path $hostDir 'run-host.bat'
Write-Utf8 $bat "@echo off`r`n`"$node`" `"%~dp0host.js`" %*`r`n"

$hostManifest = Join-Path $hostDir "$hostName.json"
Write-Utf8 $hostManifest ([ordered]@{
    name            = $hostName
    description     = 'Sinapse: dados no workspace, livros, Git (pull, commit e push) e os repositórios dos projetos'
    path            = $bat
    type            = 'stdio'
    allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
  } | ConvertTo-Json)

$key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $hostManifest

$account = [System.Security.Principal.WindowsIdentity]::GetCurrent()
Write-Host "Host registrado para o usuário $($account.Name)."
Write-Host "  Extensão:  $($ids -join ', ')"
Write-Host "  Workspace: $Workspace"
Write-Host "  Dados:     $($config.dataDir)"
Write-Host "  Livros:    $($config.booksDir)$(if (-not (Test-Path -LiteralPath (Join-Path $Workspace $config.booksDir))) { ' (pasta ainda não existe)' })"
Write-Host "  Projetos:  $($config.reposDir) (clones dos repositórios)"
Write-Host "  Node:      $node"
Write-Host "  Git:       $git"
if ((New-Object System.Security.Principal.WindowsPrincipal $account).IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Warning "Rodando como administrador: o registro vale só para a conta $($account.Name). Se o navegador roda com outra conta, rode sem 'Executar como administrador'."
}

# Chama o host como o navegador chama: registro -> manifest -> programa do host, rodado pelo cmd.exe, e a conversa
# é 4 bytes de tamanho + JSON. Fechar a entrada encerra o host. Devolve $null se ele respondeu ok; senão, o motivo.
function Test-NativeHost {
  $manifestPath = (Get-Item -LiteralPath $key).GetValue('')
  $program = ([System.IO.File]::ReadAllText($manifestPath) | ConvertFrom-Json).path
  if (-not (Test-Path -LiteralPath $program -PathType Leaf)) { return "o programa do host não existe: $program" }
  $start = New-Object System.Diagnostics.ProcessStartInfo
  $start.FileName = $env:ComSpec
  $start.Arguments = "/d /s /c `"`"$program`" chrome-extension://$($ids[0])/`""
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  $process = [System.Diagnostics.Process]::Start($start)
  try {
    $errors = $process.StandardError.ReadToEndAsync()
    $output = New-Object System.IO.MemoryStream
    $reading = $process.StandardOutput.BaseStream.CopyToAsync($output)
    $body = [System.Text.Encoding]::UTF8.GetBytes('{"id":1,"type":"status"}')
    try {
      $process.StandardInput.BaseStream.Write([BitConverter]::GetBytes($body.Length), 0, 4)
      $process.StandardInput.BaseStream.Write($body, 0, $body.Length)
      $process.StandardInput.BaseStream.Flush()
      $process.StandardInput.Close()
    } catch [System.IO.IOException] {
      # O host já saiu: o stderr diz por quê.
    }
    if (-not $reading.Wait(30000)) { return 'não respondeu em 30 segundos.' }
    $bytes = $output.ToArray()
    if ($bytes.Length -le 4) {
      $stderr = if ($errors.Wait(5000)) { $errors.Result.Trim() }
      return "saiu sem responder. $stderr".Trim()
    }
    $response = [System.Text.Encoding]::UTF8.GetString($bytes, 4, $bytes.Length - 4) | ConvertFrom-Json
    if (-not $response.ok) { return $response.error }
    Write-Host "  Git:       branch $($response.branch)$(if ($response.upstream) { ", remoto $($response.upstream)" } else { ', sem remoto configurado' })"
    return $null
  } finally {
    if (-not $process.HasExited) { $process.Kill() }
  }
}

$problems = @()
try {
  $failure = Test-NativeHost
  if ($failure) { $problems += "O host não respondeu como no navegador: $failure" }
} catch {
  $problems += "O host não respondeu como no navegador: $($_.Exception.Message)"
}
# Com NativeMessagingUserLevelHosts desligada, o navegador ignora hosts por usuário e diz "host not found".
foreach ($policyKey in 'Google\Chrome', 'Microsoft\Edge') {
  $browser = Split-Path $policyKey -Leaf
  foreach ($hive in 'HKLM', 'HKCU') {
    $policy = Get-ItemProperty -LiteralPath "${hive}:\SOFTWARE\Policies\$policyKey" -Name NativeMessagingUserLevelHosts -ErrorAction SilentlyContinue
    if ($policy -and $policy.NativeMessagingUserLevelHosts -eq 0) {
      $problems += "A política NativeMessagingUserLevelHosts do $browser ($hive) só aceita hosts instalados por máquina: o $browser não vai achar este host. Peça ao TI para liberar o host $hostName."
    }
  }
}

Write-Host ''
if ($problems) {
  foreach ($problem in $problems) { Write-Host "ERRO: $problem" -ForegroundColor Red }
  exit 1
}
Write-Host 'Verificação OK: o host responde como no navegador e enxerga o repositório.' -ForegroundColor Green
Write-Host 'Recarregue a extensão em chrome://extensions e abra Configurações → Workspace e Git na Sinapse.'
Write-Host "Se a Sinapse disser que o host recusou a extensão, rode de novo com -ExtensionId <ID mostrado em chrome://extensions>."
