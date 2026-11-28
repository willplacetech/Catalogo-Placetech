# Script para testar API
$baseUrl = "http://localhost:5000/api"

# 1. Fazer login
Write-Host "🔐 Fazendo login..." -ForegroundColor Yellow
$loginResponse = Invoke-RestMethod -Uri "$baseUrl/auth/login" `
  -Method Post `
  -Headers @{"Content-Type"="application/json"} `
  -Body '{"usuario":"admin","senha":"admin123"}'

$token = $loginResponse.token
Write-Host "✅ Token obtido!" -ForegroundColor Green
Write-Host "   $($token.Substring(0, 50))..." -ForegroundColor Gray

# 2. Testar GET /produtos
Write-Host "`n📦 Testando GET /produtos..." -ForegroundColor Yellow
try {
  $headers = @{"Authorization"="Bearer $token"}
  $produtosResult = Invoke-RestMethod -Uri "$baseUrl/produtos" -Headers $headers
  Write-Host "✅ GET /produtos: SUCESSO" -ForegroundColor Green
  Write-Host "   Retornou: $($produtosResult | ConvertTo-Json -Depth 1)" -ForegroundColor Gray
} catch {
  Write-Host "❌ GET /produtos: ERRO" -ForegroundColor Red
  Write-Host "   $($_.Exception.Message)" -ForegroundColor Red
}

# 3. Testar GET /produtos/relatorio
Write-Host "`n📊 Testando GET /produtos/relatorio..." -ForegroundColor Yellow
try {
  $relatorioResult = Invoke-RestMethod -Uri "$baseUrl/produtos/relatorio" -Headers $headers
  Write-Host "✅ GET /produtos/relatorio: SUCESSO" -ForegroundColor Green
  Write-Host "   $($relatorioResult | ConvertTo-Json)" -ForegroundColor Gray
} catch {
  Write-Host "❌ GET /produtos/relatorio: ERRO" -ForegroundColor Red
  Write-Host "   $($_.Exception.Message)" -ForegroundColor Red
}

# 4. Testar GET /pedidos
Write-Host "`n📋 Testando GET /pedidos..." -ForegroundColor Yellow
try {
  $pedidosResult = Invoke-RestMethod -Uri "$baseUrl/pedidos" -Headers $headers
  Write-Host "✅ GET /pedidos: SUCESSO" -ForegroundColor Green
  Write-Host "   Retornou: $($pedidosResult.Count) pedidos" -ForegroundColor Gray
} catch {
  Write-Host "❌ GET /pedidos: ERRO" -ForegroundColor Red
  Write-Host "   $($_.Exception.Message)" -ForegroundColor Red
}

Write-Host "`n✅ Teste concluído!" -ForegroundColor Green
