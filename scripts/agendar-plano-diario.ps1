# Agenda o plano do dia da Sinapse (scripts/plano-diario.mjs --git) no Agendador de Tarefas do Windows:
# todo dia às 6h e ao entrar no Windows; se o PC estava desligado às 6h, roda assim que puder.
# O log fica em %LOCALAPPDATA%\Sinapse\plano-diario.log.
#   powershell -ExecutionPolicy Bypass -File scripts\agendar-plano-diario.ps1            (agenda ou atualiza)
#   powershell -ExecutionPolicy Bypass -File scripts\agendar-plano-diario.ps1 -Remover   (tira do agendador)
param(
    [string]$Hora = '06:00',
    [switch]$Remover
)
$ErrorActionPreference = 'Stop'
$name = 'Sinapse - plano do dia'

if ($Remover) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Tarefa '$name' removida."
    return
}

$node = (Get-Command node -ErrorAction Stop).Source
$script = Join-Path $PSScriptRoot 'plano-diario.mjs'
$logDir = Join-Path $env:LOCALAPPDATA 'Sinapse'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'plano-diario.log'

# cmd /c para mandar a saída ao log; a janela não aparece (a tarefa roda escondida).
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"`"$node`" `"$script`" --git >> `"$log`" 2>&1`"" -WorkingDirectory (Split-Path $PSScriptRoot)
$triggers = @(
    (New-ScheduledTaskTrigger -Daily -At $Hora),
    (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME")
)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -Hidden
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Description 'Monta a trilha, a aula do dia e as perguntas da Sinapse (plano/ no repositório de dados).' -Force | Out-Null

Write-Host "Tarefa '$name' agendada: todo dia às $Hora e ao entrar no Windows."
Write-Host "Log: $log"
