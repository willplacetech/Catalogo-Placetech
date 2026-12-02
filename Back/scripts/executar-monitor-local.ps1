$ErrorActionPreference = 'Stop'

# Daily public iFonte collection on the local machine (residential IP).
# Reads Back/.env (gitignored): IFONTE_API_URL and IFONTE_SYNC_TOKEN.
# Comparison snapshot lives in Back/logs so the repository tree stays clean.

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$dirLog = Join-Path $raiz 'logs'
New-Item -ItemType Directory -Force -Path $dirLog | Out-Null
$arquivoLog = Join-Path $dirLog ("ifonte-monitor-{0}.log" -f (Get-Date -Format 'yyyy-MM-dd'))
$env:IFONTE_SNAPSHOT_PATH = Join-Path $dirLog 'produtos-local.json'

function Registrar([string]$linha) {
  Add-Content -Path $arquivoLog -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $linha) -Encoding UTF8
}

Registrar('Inicio da coleta diaria publica iFonte.')

try {
  $saida = & node scripts/monitor-ifonte-github.js 2>&1
  $saida | ForEach-Object { Registrar $_.ToString() }
  if ($LASTEXITCODE -ne 0) { throw "Node retornou codigo $LASTEXITCODE." }
  Registrar('Coleta concluida; resposta da API confirmada.')
  exit 0
} catch {
  Registrar("Falha na coleta: $($_.Exception.Message)")
  exit 1
}
