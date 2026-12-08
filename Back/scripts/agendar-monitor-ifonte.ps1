param(
  [switch]$Remover
)

$ErrorActionPreference = 'Stop'

# Removes a previously registered task; scheduling new iFonte collections is disabled.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Horario '11:30'
#   powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1 -Remover

$nome = 'Monitor iFonte diario (Catalogo-Placetech)'
if ($Remover) {
  Get-ScheduledTask | Where-Object { $_.TaskName -eq $nome } | Unregister-ScheduledTask -Confirm:$false
  Write-Output "Tarefa '$nome' removida."
  exit 0
}

throw "Agendamento iFonte desativado. Use -Remover para excluir a tarefa existente '$nome'."
