$ErrorActionPreference = 'Stop'

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$dirLog = Join-Path $raiz 'logs'
New-Item -ItemType Directory -Force -Path $dirLog | Out-Null
$arquivoLog = Join-Path $dirLog ("ifonte-diario-{0}.log" -f (Get-Date -Format 'yyyy-MM-dd'))

function Registrar([string]$linha) {
  $linhaSegura = [regex]::Replace($linha, 'mongodb(?:\+srv)?://[^\s"<>]+', '[URI MongoDB removida]', 'IgnoreCase')
  Add-Content -Path $arquivoLog -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $linhaSegura) -Encoding UTF8
}

Registrar('Inicio da verificacao diaria iFonte.')
try {
  $saida = & node scripts/verificar-atualizacao-diaria-ifonte.js 2>&1
  $saida | ForEach-Object { Registrar $_.ToString() }
  if ($LASTEXITCODE -ne 0) { throw "Node retornou codigo $LASTEXITCODE." }
  Registrar('Verificacao diaria concluida.')
  exit 0
} catch {
  Registrar("Falha na verificacao diaria: $($_.Exception.Message)")
  exit 1
}
