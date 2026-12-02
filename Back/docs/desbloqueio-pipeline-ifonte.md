# Desbloqueio do pipeline iFonte — checklist

Fluxo: GitHub Actions coleta a interface pública → `POST /api/ifonte/snapshot` no backend do Render → rascunhos no MongoDB → revisão administrativa. Nenhum produto é publicado automaticamente.

## Estado atual (evidência)

- `POST https://back-ka2g.onrender.com/api/ifonte/snapshot` retorna `404 Cannot POST /api/ifonte/snapshot`; `/api/ifonte/diagnostics` também retorna 404. O build do backend no Render é anterior às rotas iFonte presentes no `server.js` local.
- `produtos.json` está com `products: []`: o snapshot só é salvo quando a API confirma `status: completed`.
- Suíte local: 147 testes aprovados / 1 falha conhecida (`tests/iniciarServidor.test.js` depende de `utils/iniciarServidor.js` ausente).
- Os scripts legados que chamavam a RPC interna da iFonte foram arquivados em `Back/legacy/`.

## Fase A — Render (backend `back-ka2g.onrender.com`)

### A1. Fazer deploy do código atual

1. Dashboard Render → serviço do backend (não o `front`, que é apenas o build estático).
2. Deploy do último commit (local: `af87b4c`); acompanhar os logs até `Servidor rodando`.
3. Build/start esperados na raiz `Back/`: `npm ci` e `node server.js` (ou `npm start`).
4. O Playwright só é exigido na recuperação direta (`/manual-run`). Se essa rota for usada no Render, adicione `npx playwright install --with-deps chromium` ao build; no plano free o disco é limitado, então a recuperação pode continuar vindo pelo GitHub Actions.

### A2. Variáveis de ambiente do backend (não commitar valores)

- `MONGODB_URI` — URI já rotacionada (Fase C).
- `JWT_SECRET` — segredo longo e aleatório.
- `ADMIN_USER`, `ADMIN_PASSWORD` — credenciais do painel administrativo.
- `IFONTE_SYNC_TOKEN` — token dedicado; **deve ter o mesmo valor** do GitHub Secret.
- `GROQ_API_KEY` — somente se o processador de listas com IA for usado.
- Não colocar `IFONTE_API_URL` no Render: essa variável é exclusiva do GitHub Actions.

### A3. Conferir o deploy (sem enviar segredo)

`POST https://back-ka2g.onrender.com/api/ifonte/snapshot` com corpo `{}`:

| Resposta | Significado | Ação |
|---|---|---|
| 404 `Cannot POST` | Build ainda antigo | Repetir A1 |
| 503 "Autenticação da sincronização iFonte não está configurada." | `IFONTE_SYNC_TOKEN` ausente no Render | Adicionar a variável (A2) |
| 401 "Token de sincronização inválido ou ausente." | Token configurado; o valor do Actions diverge | Igualar Render × GitHub Secret (B2) |

O plano free do Render entra em cold start (30–60 s). Se a submissão do Actions der timeout em 60 s, aumente `AbortSignal.timeout(60000)` em `Back/scripts/monitor-ifonte-github.js` para `120000`.

## Fase B — GitHub Actions (repositório `willplacetech/Catalogo-Placetech`)

### B1. Variable (Actions → Settings → Secrets and variables → Actions → Variables)

- `IFONTE_API_URL` = `https://back-ka2g.onrender.com/api/ifonte/snapshot`
  - HTTPS obrigatório; a URL deve terminar em `/api/ifonte/snapshot`; o script rejeita query string, hash e credenciais embutidas.

### B2. Secret

- `IFONTE_SYNC_TOKEN` = mesmo valor do ambiente `IFONTE_SYNC_TOKEN` do Render.

### B3. Habilitar e conferir o workflow

- Aba Actions: se aparecer o banner "I understand my workflows, go ahead and enable them", habilitar os workflows agendados (o GitHub desabilita cron em repositórios inativos).
- Conferir `Monitor iFonte` com cron `0 14 * * 1-6` (11h de São Paulo, segunda a sábado).
- Não definir `IFONTE_BROWSER_ENGINE=obscura` enquanto o Playwright padrão não estiver validado.

### B4. Teste primeiro em prévia (sem gravar)

1. `workflow_dispatch` no job `manual-recovery`, com `query`, `category` e `condition` exatamente como aparecem na interface da iFonte, e `action=preview`.
2. O job chama `/api/ifonte/manual-preview`; não altera o catálogo.
3. Sucesso esperado: run verde e execução registrada no histórico iFonte do painel administrativo.

### B5. Ativar o monitor agendado

- Após o preview validado, deixar o job `scheduled-monitor` rodar no cron.
- Falhas `RATE_LIMITED`, `COVERAGE_INCOMPLETE` e `INVALID_PRODUCT` continuam **sem gravar nada**; o `produtos.json` e os rascunhos só avançam quando a API confirma `completed`.

## Fase C — Segurança

1. Rotacionar `MONGODB_URI` no Atlas: criar novo usuário/senha, atualizar o env do Render e revogar o usuário antigo. `Back/.env` já está no `.gitignore`; nunca commitá-lo.
2. Gerar `IFONTE_SYNC_TOKEN` com valor aleatório longo (48+ caracteres); usar somente no Render e no GitHub Secret; nunca no frontend.
3. Manter `Back/legacy/` fora de qualquer agendador e remover atalhos antigos que chamavam os scripts Python.

## Fase D — Verificação local

1. `cd Back; npm test` → esperado: 147 aprovados; a única falha deve continuar sendo `iniciarServidor.test.js` até a correção do gate de inicialização.
2. Coleta local somente em prévia: `npm run ifonte:sync` (sem `--apply`); exige `MONGODB_URI` local e Playwright instalado. Revisar o comparativo antes de qualquer `ifonte:sync:apply`.
3. Itens faltantes: usar "Recuperar produtos ausentes" no admin (preview → revisão → sync), com escopo abaixo de 20 resultados.

## Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| 404 `Cannot POST /api/ifonte/snapshot` | Build do Render anterior às rotas | Fase A1 |
| 503 autenticação não configurada | `IFONTE_SYNC_TOKEN` ausente no Render | A2 |
| 401 token inválido/ausente | Token do GitHub ≠ token do Render | B2 |
| Erro no início do job: "Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN" | Variable/Secret ausentes | B1–B2 |
| Log `RATE_LIMITED` / HTTP 429 | Limite da interface pública | Não insistir nem criar retry agressivo; encerrar e aguardar o próximo horário; usar preview manual com escopo pequeno; proibido stealth/proxy/contorno |
| `COVERAGE_INCOMPLETE` / divergência de cobertura | Leiaute ou filtro da vitrine mudou; união de aliases divergiu do catálogo por categorias | Revisar seletores em `ifontePublicCrawler.js` e aliases em `CONSULTAS_MARCA` |
| Job verde mas `produtos.json` vazio | API não confirmou `completed` | Conferir histórico iFonte no admin e logs do Render |
| Timeout na submissão do snapshot | Cold start do Render acima dos 60 s | A3: aumentar `AbortSignal.timeout` |

## O que não resolve o pipeline

- **changedetection.io**: detecta diferenças por URL; não extrai ofertas, não reconcilia cobertura e não trata HTTP 429. No máximo, alerta externo opcional de indisponibilidade, em baixa frequência e fora da esteira de coleta.
- **Retry agressivo, backoff forçado ou stealth nos scripts legados**: viola a preferência de coleta somente pela interface pública e amplifica o bloqueio.

## Sinalização de conclusão

1. POST sem token retorna 401 ou 503 (não 404).
2. Preview manual no Actions fica verde e aparece no histórico iFonte.
3. Execução agendada completa confirma `completed` e salva `produtos.json` com produtos.
4. O admin mostra rascunhos pendentes de revisão; nenhum produto é publicado automaticamente.
