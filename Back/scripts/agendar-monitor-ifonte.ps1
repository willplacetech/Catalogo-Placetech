param(
  [switch]$Remover,
  [string]$Horario = '11:00'
)

# Registers (or removes) the daily iFonte collection in Windows Task Scheduler.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Horario '08:30'
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Remover

$nome = 'Monitor iFonte diario (Catalogo-Placetech)'
$script = Join-Path $PSScriptRoot 'executar-monitor-local.ps1'

if ($Remover) {
  Get-ScheduledTask | Where-Object { $_.TaskName -eq $nome } | Unregister-ScheduledTask -Confirm:$false
  Write-Output "Tarefa '$nome' removida."
  exit 0
}

if (-not (Test-Path $script)) { throw "Script de coleta nao encontrado: $script" }

$acao = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ("-NoProfile -ExecutionPolicy Bypass -File `"{0}`"" -f $script)
$trigger = New-ScheduledTaskTrigger -Daily -At $Horario
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $trigger -Settings $config `
  -Description 'Daily public iFonte collection for the PlaceTech backend (Render); reads Back/.env.' -Force | Out-Null

Write-Output "Tarefa '$nome' agendada diariamente as $Horario (horario local)."
Write-Output 'Antes do primeiro agendamento: defina IFONTE_API_URL e IFONTE_SYNC_TOKEN em Back/.env e teste com: npm run ifonte:monitor'
