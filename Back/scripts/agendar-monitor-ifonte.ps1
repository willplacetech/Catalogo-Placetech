param(
  [switch]$Remover,
  [string]$Horario = '11:30'
)

# Registers (or removes) the daily iFonte verification and local fallback task.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Horario '11:30'
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Remover

$nome = 'Monitor iFonte diario (Catalogo-Placetech)'
$script = Join-Path $PSScriptRoot 'executar-verificacao-diaria-ifonte.ps1'

if ($Remover) {
  Get-ScheduledTask | Where-Object { $_.TaskName -eq $nome } | Unregister-ScheduledTask -Confirm:$false
  Write-Output "Tarefa '$nome' removida."
  exit 0
}

if (-not (Test-Path $script)) { throw "Script de coleta nao encontrado: $script" }

$acao = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ("-NoProfile -ExecutionPolicy Bypass -File `"{0}`"" -f $script)
$trigger = New-ScheduledTaskTrigger -Weekly `
  -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday,Saturday `
  -At $Horario -WeeksInterval 1
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $trigger -Settings $config `
  -Description "Verifies today's iFonte sync; if missing, retries local public collection hourly until success. Stops on 429 or block." -Force | Out-Null

Write-Output "Tarefa '$nome' agendada de segunda a sabado as $Horario (horario local)."
Write-Output 'A tarefa confere o Actions nesse horario e inicia o fallback local imediatamente se ainda nao houver sucesso.'
