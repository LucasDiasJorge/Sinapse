<#
.SYNOPSIS
  Remove o app da Sinapse: os atalhos da Área de Trabalho e do Menu Iniciar, o ícone gerado pelo install.ps1 e a
  sobra da barra de estudo das versões antigas (o "Abrir com o Windows", o atalho e a configuração dela).
  A extensão e os dados não mudam.
#>
$ErrorActionPreference = 'Stop'
$removed = @()
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (Get-ItemProperty -LiteralPath $run -Name 'EstudotecaBarra' -ErrorAction SilentlyContinue) {
  Remove-ItemProperty -LiteralPath $run -Name 'EstudotecaBarra'
  $removed += "$run\EstudotecaBarra (abrir com o Windows)"
}
$programs = [Environment]::GetFolderPath('Programs')
$desktop = [Environment]::GetFolderPath('Desktop')
# Os nomes de antes (Estudoteca) também saem, se ainda houver atalhos com eles.
$files = @(
  (Join-Path $desktop 'Sinapse.lnk'),
  (Join-Path $programs 'Sinapse.lnk'),
  (Join-Path $desktop 'Estudoteca.lnk'),
  (Join-Path $programs 'Estudoteca.lnk'),
  (Join-Path $programs 'Barra de estudo.lnk'),
  (Join-Path $PSScriptRoot 'EstudotecaBarra.json'),
  (Join-Path $env:LOCALAPPDATA 'Estudoteca\barra.json')
)
# O ícone gerado (Sinapse-<hash>.ico, ou o Sinapse.ico/Estudoteca.ico de versões antigas).
$files += @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ico' | Where-Object { $_.Name -match '^(Sinapse|Estudoteca)' } | ForEach-Object { $_.FullName })
foreach ($path in $files) {
  if (Test-Path -LiteralPath $path) {
    Remove-Item -LiteralPath $path
    $removed += $path
  }
}
if ($removed) { Write-Host "Removido:`n  $($removed -join "`n  ")" } else { Write-Host 'Nada para remover: o app não estava instalado.' }
