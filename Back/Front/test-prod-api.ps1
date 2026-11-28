$baseUrl = "https://back-ka2g.onrender.com/api"

Write-Host "🔐 Testando API de Produção..." -ForegroundColor Yellow

try {
  # Login
  $loginResp = Invoke-RestMethod -Uri "$baseUrl/auth/login" `
    -Method Post `
    -Headers @{"Content-Type"="application/json"} `
    -Body '{"usuario":"admin","senha":"admin123"}'
  
  $token = $loginResp.token
  $headers = @{"Authorization"="Bearer $token"}
  
  Write-Host "✅ Login OK" -ForegroundColor Green
  
  # Teste GET /produtos
  try {
    $r1 = Invoke-RestMethod -Uri "$baseUrl/produtos" -Headers $headers
    Write-Host "✅ GET /produtos: OK ($($r1.Count) produtos)" -ForegroundColor Green
  } catch {
    Write-Host "❌ GET /produtos: $($_.Exception.Message)" -ForegroundColor Red
  }
  
  # Teste GET /pedidos
  try {
    $r2 = Invoke-RestMethod -Uri "$baseUrl/pedidos" -Headers $headers
    Write-Host "✅ GET /pedidos: OK ($($r2.Count) pedidos)" -ForegroundColor Green
  } catch {
    Write-Host "❌ GET /pedidos: $($_.Exception.Message)" -ForegroundColor Red
  }
  
} catch {
  Write-Host "❌ Erro ao conectar: $($_.Exception.Message)" -ForegroundColor Red
}
