$baseUrl = "http://localhost:5000/api"

# Login
$loginResp = Invoke-RestMethod -Uri "$baseUrl/auth/login" -Method Post -Headers @{"Content-Type"="application/json"} -Body '{"usuario":"admin","senha":"admin123"}'
$token = $loginResp.token
$headers = @{"Authorization"="Bearer $token"}

Write-Host "Token obtido com sucesso"

# Test GET /produtos
Write-Host "Testando GET /api/produtos..."
$result = Invoke-RestMethod -Uri "$baseUrl/produtos" -Headers $headers
Write-Host "OK - Retornou $($result.Count) produtos"

foreach ($p in $result) {
  Write-Host "  - $($p.nome): R$ $($p.preco)"
}
