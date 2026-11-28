<#
.SYNOPSIS
  Abre a barra de estudo da Sinapse no topo da tela (ou a fecha, com -Close).
.DESCRIPTION
  A barra é o EstudotecaBarra.cs, compilado na memória pelo Windows PowerShell a cada abertura (leva menos de 1 s).
  Um .exe compilado nesta máquina não roda com o Smart App Control do Windows ligado; o PowerShell, assinado pela
  Microsoft, roda. Chamam este script o atalho "Barra de estudo" do Menu Iniciar (pelo conhost --headless, sem janela
  de console), a opção "Abrir com o Windows" da barra e o host local, quando a Sinapse pede a barra.
.PARAMETER Close
  Fecha a barra aberta.
.PARAMETER Pipe
  Para testes: outro pipe (e outra barra, que convive com a de verdade).
.PARAMETER Data
  Para testes: outra pasta para a posição e os últimos tópicos (padrão: %LOCALAPPDATA%\Estudoteca).
#>
[CmdletBinding()]
param(
  [switch]$Close,
  [string]$Pipe,
  [string]$Data
)

$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'EstudotecaBarra.cs') -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml, System.Web.Extensions
$arguments = @('--home', (Split-Path $PSScriptRoot -Parent))
if ($Close) { $arguments += '--close' }
if ($Pipe) { $arguments += '--pipe', $Pipe }
if ($Data) { $arguments += '--data', $Data }
[Estudoteca.Program]::Main([string[]]$arguments)
