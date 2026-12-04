# Desbloqueio do pipeline iFonte — checklist

Fluxo: GitHub Actions coleta a interface pública → `POST /api/ifonte/snapshot` no backend do Render → rascunhos no MongoDB → revisão administrativa. Nenhum produto é publicado automaticamente.

## Estado atual (evidência)

- Em 2026-12-03, um POST sem credenciais a `/api/ifonte/snapshot` respondeu `401 Token de sincronização inválido ou ausente.`. Isso confirma que a rota e o middleware de autenticação respondem no Render; não confirma que o token do GitHub coincida nem que uma gravação funcione.
- A coleta local de 2026-12-02 terminou com 279 produtos processados, cobertura completa e zero falhas. O modo local `--allow-partial` grava diretamente no MongoDB; não é o mesmo fluxo que o monitor do GitHub.
- O workflow principal coleta pela interface pública e envia snapshots completos para a API PlaceTech. Se a coleta completa passar, mas a API falhar, agora preserva o payload por sete dias para replay sem nova coleta.
- `render.yaml` deste repositório declara somente o serviço `front`; o backend `back-ka2g.onrender.com` é gerenciado separadamente no painel do Render.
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

`POST https://back-ka2g.onrender.com/api/ifonte/snapshot` com corpo `{}` e sem token é uma verificação não destrutiva da rota:

| Resposta | Significado | Ação |
|---|---|---|
| 404 `Cannot POST` | Build ainda antigo ou rota não publicada | Repetir A1 |
| 503 "Autenticação da sincronização iFonte não está configurada." | `IFONTE_SYNC_TOKEN` ausente no Render | Adicionar a variável (A2) |
| 401 "Token de sincronização inválido ou ausente." | Token configurado; o valor do Actions diverge | Igualar Render × GitHub Secret (B2) |

O plano free do Render pode entrar em cold start. A submissão do Actions aguarda até 120 segundos; não repita a coleta para contornar um timeout de entrega.

## Fase B — GitHub Actions (repositório `willplacetech/Catalogo-Placetech`)

### B1. Variable (Actions → Settings → Secrets and variables → Actions → Variables)

- `IFONTE_API_URL` = `https://back-ka2g.onrender.com/api/ifonte/snapshot`
  - HTTPS obrigatório; a URL deve terminar em `/api/ifonte/snapshot`; o script rejeita query string, hash e credenciais embutidas.

### B2. Secret

- `IFONTE_SYNC_TOKEN` = mesmo valor do ambiente `IFONTE_SYNC_TOKEN` do Render.

### B3. Habilitar e conferir o workflow

- Aba Actions: se aparecer o banner "I understand my workflows, go ahead and enable them", habilitar os workflows agendados (o GitHub desabilita cron em repositórios inativos).
- Conferir `Monitor iFonte` com cron `0 14 * * *` (11h de São Paulo, diariamente).
- Não definir `IFONTE_BROWSER_ENGINE=obscura` enquanto o Playwright padrão não estiver validado.

### B4. Teste primeiro em prévia (sem gravar)

1. `workflow_dispatch` no job `manual-recovery`, com `query`, `category` e `condition` exatamente como aparecem na interface da iFonte, e `action=preview`.
2. O job chama `/api/ifonte/manual-preview`; não altera o catálogo.
3. Sucesso esperado: run verde e execução registrada no histórico iFonte do painel administrativo.

### B5. Ativar o monitor agendado

- Após o preview validado, deixar o job `scheduled-monitor` rodar no cron.
- Falhas `RATE_LIMITED`, `COVERAGE_INCOMPLETE` e `INVALID_PRODUCT` continuam **sem gravar nada**; o `produtos.json` e os rascunhos só avançam quando a API confirma `completed`.

### B6. Recuperar falha de entrega sem coletar novamente

1. Se o job `Monitor iFonte` falhar depois de validar a coleta completa, confirme que o artefato `ifonte-delivery-<run_id>` foi anexado. A coleta incompleta/429 não produz esse artefato.
2. Corrija a causa no Render antes do replay: `404` exige deploy da API; `401/503` exige conferir token/configuração; `400` de nome/marca exige atualizar a validação do backend. Não reproduza um payload rejeitado sem corrigir o backend.
3. Execute `Replay iFonte snapshot` informando o ID do run com falha. O workflow verifica que o run pertence a `Monitor iFonte`, baixa o artefato, reenvia o mesmo snapshot e só atualiza `produtos.json` após a API confirmar `completed`.

O artefato contém apenas o snapshot validado e cobertura; não contém o token. Ele expira em sete dias. A repetição da entrega não faz nova navegação na iFonte. Os workflows de coleta e replay compartilham um grupo de concorrência para evitar gravações simultâneas.

## Fase C — Segurança

1. Rotacionar `MONGODB_URI` no Atlas: criar novo usuário/senha, atualizar o env do Render e revogar o usuário antigo. `Back/.env` já está no `.gitignore`; nunca commitá-lo.
2. Gerar `IFONTE_SYNC_TOKEN` com valor aleatório longo (48+ caracteres); usar somente no Render e no GitHub Secret; nunca no frontend.
3. Manter `Back/legacy/` fora de qualquer agendador e remover atalhos antigos que chamavam os scripts Python.

## Fase D — Verificação local

**Regra obrigatória em todos os níveis:** a iFonte é acessada exclusivamente por scraping da interface web pública no navegador; não chamar APIs/endpoints da iFonte. O endpoint PlaceTech usado no nível GitHub/Render é somente o destino interno do snapshot, não uma API de coleta iFonte. O fallback local usa o mesmo crawler público e escreve diretamente no MongoDB do catálogo.

1. `cd Back; npm test` → a suíte completa deve passar. Na validação desta implementação: 171 testes aprovados, zero falhas.
2. Diariamente às 11:30, o verificador consulta a execução concluída no histórico MongoDB. Se ela ainda não existir, inicia imediatamente `npm run ifonte:sync:apply -- --allow-partial` diretamente no MongoDB, sem enviar ao Render. No Windows, a tarefa usa o caminho absoluto do PowerShell, diretório de trabalho explícito e `StartWhenAvailable`; por usar o token interativo atual, o usuário precisa estar conectado no horário. O computador também precisa estar ligado e com acesso à rede.
3. O fallback considera sucesso parcial somente quando a maioria das marcas foi concluída e houve produtos processados. Para `COLLECTION_FAILED` sem gravações, faz três tentativas iniciais com dez minutos entre elas; após a terceira negativa, repete de hora em hora até conseguir. HTTP 429, HTTP 404 (`SOURCE_UNAVAILABLE`) e `TARGET_BLOCKED` interrompem novas coletas; uma origem indisponível será verificada novamente no próximo agendamento diário.
4. Conferir os logs em `Back/logs/ifonte-diario-AAAA-MM-DD.log` e o histórico iFonte. Itens faltantes podem ser tratados no admin em preview → revisão → sync, abaixo de 20 resultados.

## Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| 404 `Cannot POST /api/ifonte/snapshot` | Build do Render anterior às rotas | Fase A1 |
| 503 autenticação não configurada | `IFONTE_SYNC_TOKEN` ausente no Render | A2 |
| 401 token inválido/ausente | Token do GitHub ≠ token do Render | B2 |
| Erro no início do job: "Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN" | Variable/Secret ausentes | B1–B2 |
| Log `RATE_LIMITED` / HTTP 429 | Limite da interface pública | Não insistir nem criar retry agressivo; encerrar e aguardar o próximo horário; usar preview manual com escopo pequeno; proibido stealth/proxy/contorno |
| Tarefa local com `LastTaskResult` `0x80070002` | Ação do Agendador não localizou o executável ou arquivo configurado | Reexecutar `Back/scripts/agendar-monitor-ifonte.ps1` para registrar a ação com caminhos absolutos; confirmar `Back/logs/ifonte-diario-AAAA-MM-DD.log` |
| `COVERAGE_INCOMPLETE` / divergência de cobertura | Leiaute ou filtro da vitrine mudou; união de aliases divergiu do catálogo por categorias | Revisar seletores em `ifontePublicCrawler.js` e aliases em `CONSULTAS_MARCA` |
| Job verde mas `produtos.json` vazio | API não confirmou `completed` | Conferir histórico iFonte no admin e logs do Render |
| Timeout na submissão do snapshot | Cold start ou indisponibilidade da API | Usar o artefato e o workflow `Replay iFonte snapshot`; não coletar de novo |
| Workflow falha e não há artefato | Coleta incompleta/429, validação falhou antes do POST ou não houve payload íntegro | Conferir o diagnóstico; não usar replay; seguir para prévia local apenas se não houver 429/bloqueio |

## O que não resolve o pipeline

- **changedetection.io**: detecta diferenças por URL; não extrai ofertas, não reconcilia cobertura e não trata HTTP 429. No máximo, alerta externo opcional de indisponibilidade, em baixa frequência e fora da esteira de coleta.
- **Retry agressivo, backoff forçado ou stealth nos scripts legados**: viola a preferência de coleta somente pela interface pública e amplifica o bloqueio.

## Sinalização de conclusão

1. POST sem token retorna 401 ou 503 (não 404).
2. Preview manual no Actions fica verde e aparece no histórico iFonte.
3. Execução agendada completa confirma `completed` e salva `produtos.json` com produtos.
4. O admin mostra rascunhos pendentes de revisão; nenhum produto é publicado automaticamente.
