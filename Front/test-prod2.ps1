Write-Host "Testando API de producao..."

# Fazer login
$loginUrl = "https://back-ka2g.onrender.com/api/auth/login"
$produtosUrl = "https://back-ka2g.onrender.com/api/produtos"

try {
  Write-Host "1. Fazendo login..."
  $loginResp = Invoke-RestMethod -Uri $loginUrl `
    -Method Post `
    -Headers @{"Content-Type"="application/json"} `
    -Body '{"usuario":"admin","senha":"admin123"}'
  
  $token = $loginResp.token
  Write-Host "OK - Login bem-sucedido"
  
  # Teste GET /produtos
  Write-Host "2. Testando GET /produtos..."
  $headers = @{"Authorization"="Bearer $token"}
  
  try {
    $result = Invoke-RestMethod -Uri $produtosUrl -Headers $headers
    Write-Host "OK - GET /produtos retornou $($result.Count) produtos"
  } catch {
    $statusCode = $_.Exception.Response.StatusCode.Value__
    Write-Host "ERRO - GET /produtos: Status $statusCode"
  }
  
} catch {
  Write-Host "ERRO ao conectar: $($_.Exception.Message)"
}
