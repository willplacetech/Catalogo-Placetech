param(
  [switch]$Remover,
  [string]$Horario = '11:30'
)

$ErrorActionPreference = 'Stop'

# Registers (or removes) the daily iFonte verification and local fallback task.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Horario '11:30'
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Remover

$nome = 'Monitor iFonte diario (Catalogo-Placetech)'
$raiz = Split-Path -Parent $PSScriptRoot
$script = Join-Path $PSScriptRoot 'executar-verificacao-diaria-ifonte.ps1'
$powershell = Join-Path $PSHOME 'powershell.exe'

if ($Remover) {
  Get-ScheduledTask | Where-Object { $_.TaskName -eq $nome } | Unregister-ScheduledTask -Confirm:$false
  Write-Output "Tarefa '$nome' removida."
  exit 0
}

if (-not (Test-Path $script)) { throw "Script de coleta nao encontrado: $script" }
if (-not (Test-Path $powershell)) { throw "PowerShell nao encontrado: $powershell" }

$acao = New-ScheduledTaskAction -Execute $powershell `
  -Argument ("-NoProfile -ExecutionPolicy Bypass -File `"{0}`"" -f $script) `
  -WorkingDirectory $raiz
$trigger = New-ScheduledTaskTrigger -Daily -At $Horario
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $trigger -Settings $config `
  -Description "Verifies today's iFonte sync; if missing, retries local public collection. Stops on 404, 429, or block." -Force | Out-Null

Write-Output "Tarefa '$nome' agendada diariamente as $Horario (horario local)."
Write-Output 'A tarefa usa a sessao do usuario atual; mantenha o usuario conectado no horario agendado.'
