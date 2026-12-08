# Arquivos legados arquivados

Arquivos substituídos pela esteira oficial de coleta iFonte. **Não usar nem referenciar na esteira de produção.** O histórico do git permanece disponível; a pasta apenas evita execução acidental.

> **A coleta iFonte foi desativada** porque o site de origem foi removido. Os scripts abaixo encerram imediatamente; a seção “Entrada oficial atual” é apenas referência histórica. Não há coletor ativo.

## Motivo do arquivamento

- `atualizar_precos_ifonte.py` — chama diretamente `https://ifonte.com/rpc/ifonte_guest_catalog` (API interna da iFonte). Viola a preferência registrada de coletar somente pela interface web pública no navegador, sem chamadas à API, e recebe HTTP 429 nas três marcas. Substituído por `Back/services/ifontePublicCrawler.js` (Playwright).
- `raspador_ifonte_site.py` — faz requisições `httpx` em HTML estático de um site renderizado por JavaScript e grava produtos direto no MongoDB como `publicado/disponivel: true`, furando a política de rascunhos para revisão administrativa. Substituído pelo coletor Playwright + aplicador `Back/services/ifonteSync.js`.
- Scripts avulsos de prova/diagnóstico: `check.js`, `check_exec.js`, `consulta_apple.js`, `debug_env.js`, `gerar_csv.js`, `manual_sync.js`, `test2.js`, `test3.js`, `test4.ps1`, `test_brand.js`, `test_env.js`, `analyze_test.py`, `compare_db_scrape.py`.
- `relatorio_testes.txt` — registro dos 429 da execução Python de 2026-11-30, mantido como evidência.
- `__pycache__/` — bytecode Python que havia sido rastreado por engano.

## Entrada oficial atual

- Coleta pela interface pública: `Back/services/ifontePublicCrawler.js`
- Sincronização com revisão em rascunho: `Back/services/ifonteSync.js`
- Monitor agendado no GitHub Actions: `Back/scripts/monitor-ifonte-github.js`
- Recuperação manual por escopo: `Back/services/ifonteManualRecovery.js`

## Regras preservadas

- Não chamar endpoints `/rpc/` ou qualquer API interna da iFonte.
- Não usar stealth, proxy, fingerprint spoofing ou contorno de bloqueio HTTP 429.
- Falhas globais de navegação, cobertura, conflito de IDs ou 429 bloqueiam todas as gravações.
