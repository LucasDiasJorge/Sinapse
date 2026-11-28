<#
.SYNOPSIS
  Desinstala a Sinapse deste computador: o app da Área de Trabalho, a barra de estudo e o host local. Os dados do
  workspace, a extensão no Chrome (remova em chrome://extensions) e a voz neural (%LOCALAPPDATA%\Estudoteca\tts)
  ficam; faça um "Backup geral" antes se for apagar a extensão.
#>
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'desktop\uninstall.ps1')
& (Join-Path $PSScriptRoot 'host\uninstall.ps1')
Write-Host 'Sinapse desinstalada. Para tirar a extensão: chrome://extensions → Remover.' -ForegroundColor Green
