# Public iFonte Monitoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Monitor the anonymous public iFonte catalog for Apple, Xiaomi, and Garmin, compare a stable `produtos.json`, and apply price/image changes to the API only as unavailable drafts for admin review.

**Architecture:** GitHub Actions runs the existing Node.js collector with Playwright, computes a deterministic snapshot diff, then posts the complete normalized snapshot to a narrowly scoped API endpoint. The API validates the payload and stages safe product changes in MongoDB; only a successful API response permits the workflow to replace and commit `produtos.json`.

**Tech Stack:** Node.js 22, CommonJS, Express, Mongoose, Playwright, GitHub Actions, `node:test`; no new runtime packages.

**Spec:** [../specs/2026-12-01-ifonte-monitor-design.md](../specs/2026-12-01-ifonte-monitor-design.md)

## Global Constraints

- Consult only Apple, Xiaomi, and Garmin; do not log in or access authenticated iFonte data.
- Collect only through visible public UI controls and rendered DOM; do not intercept iFonte responses or call its endpoints/API.
- Coverage means only the public result set visible in that run, never the authenticated catalog.
- An incomplete brand, ID/count mismatch, invalid response, or HTTP 429 prevents the API call, product writes, and snapshot update.
- Scroll until both card count and document height stabilize within a bounded number of attempts; partition apparent 20-item result caps by every visible category and condition, otherwise fail closed.
- Automated tests use mocked responses/local fixtures only; never fetch the live iFonte catalog in a test.
- Update cost only for an unambiguous exact variant match; never apply an aggregate minimum price to every variant.
- A real price or main-image change moves an existing product to `rascunho` and disables it and its variants until review.
- New products remain unavailable drafts; no stock, deletion, or publication is inferred from source absence.
- Keep `MONGODB_URI` in the API environment; GitHub receives only `IFONTE_API_URL` and the dedicated `IFONTE_SYNC_TOKEN` secret.
- Authenticate the snapshot route before parsing it; cap that route at 10 MiB and retain the existing 2 MiB JSON limit for all other API routes.
- Schedule at 14:00 UTC, Monday through Saturday; commit `produtos.json` only after a complete, successful API call and a real snapshot change.
- Do not execute against the production database or store production credentials in tests, fixtures, logs, or this plan.

## Review Focus

- **A public page/API response is rate-limited or incomplete:** stop before API submission and preserve the prior snapshot. Test in Task 1 with a 429 response and `página final ausente deixa marca incompleta`.
- **IDs are missing, duplicated, or outside the requested brand:** reject the brand coverage instead of deduplicating into a false complete result. Test in Task 1 with malformed, duplicate, and out-of-brand records.
- **A product minimum price could match multiple variants:** keep existing costs and availability unchanged. Test in Task 2 with ambiguous offers and a minimum price that is not a variant price.
- **A repeated or concurrent run sees a product already drafted or changed:** avoid duplicate drafts and use conditional writes. Test in Task 2 for repeated snapshots and changed documents.
- **The API token is wrong or the API fails after collection:** do not mutate products or replace/commit the snapshot. Test in Tasks 3 and 4 for auth rejection, server failure, and no file write.

---

### Task 1: Public collection and stable snapshot

**Files:**
- Modify: `Back/services/ifontePublicCrawler.js`
- Create: `Back/services/ifonteSnapshot.js`
- Create: `Back/tests/ifontePublicCrawler.test.js`
- Create: `Back/tests/ifonteSnapshot.test.js`
- Modify: `Back/tests/ifonteSync.test.js`

**Interfaces:**
- `criarColetorPublico()` returns a collector with `listarMarca(marca)`, `detalharProduto(produto)`, and `fechar()`.
- `listarMarca(marca)` returns `{ completa, paginas, produtos, cobertura, erro }`; `cobertura` contains `consultaMarcaCompleta`, `catalogoPublicoCompleto`, `resultadosBuscaMarca`, `resultadosPublicosDaMarca`, `itensForaDaBuscaMarca`, and `itensDaBuscaForaDoCatalogo`. All three brands are required; both completeness flags must be true, both result counts equal, and both mismatch counts zero.
- `normalizarSnapshot(produtos)` returns `{ version: 1, products }`, with products sorted by `sourceProductId` and offers `{ sourceOfferId?, condicao, cor, armazenamento, preco }` sorted by public offer ID when available, otherwise by condition/color/storage.
- `compararSnapshots(anterior, atual)` returns `{ mudou, adicionados, removidos, alterados }`, with field-level `de`/`para` values.
- `consolidarCobertura(resultadosPorMarca)` accepts an object keyed by brand whose values are `listarMarca()` results and returns the keyed coverage map consumed by `validarSnapshot`.
- `validarSnapshot(snapshot, cobertura)` rejects invalid schema, duplicate/missing IDs, unsupported brands, invalid source image URLs, and incomplete brand coverage.

- [ ] **Step 1: Add failing collector tests** named `listaMarca percorre todas as páginas e verifica cobertura`, `429 interrompe a coleta sem declarar cobertura completa`, `página final ausente deixa marca incompleta`, and `ids ausentes duplicados ou fora da marca tornam a marca incompleta`; add `HTTP 429 na listagem interrompe marcas seguintes e impede escritas` to `tests/ifonteSync.test.js`. Use mocked Playwright pages/responses; do not fetch the live source in tests.
- [ ] **Step 2: Run the tests and verify they fail** from `Back\`: `node --test tests\ifontePublicCrawler.test.js`; run only the new sync regression with `node --test --test-name-pattern="HTTP 429 na listagem interrompe marcas seguintes e impede escritas" tests\ifonteSync.test.js`.
- [ ] **Step 3: Complete the Playwright collector** in `Back/services/ifontePublicCrawler.js`. Navigate to `https://ifonte.com/#/lojista` without stored state, use visible filters and rendered DOM only, scroll until the list stabilizes, partition apparent 20-item result caps by category/condition, collect individual offer details needed for exact variant matching, and fail closed on 429, timeout, malformed data, duplicate IDs, or uncertain coverage. Reuse the existing brand classifier and allowlisted public image validator.
- [ ] **Step 4: Add failing snapshot tests** named `normaliza e ordena sem incluir timestamps voláteis`, `prefere ID público de oferta para identidade estável`, `compara adições remoções preços e imagens`, and `rejeita marcas e coberturas inválidas`.
- [ ] **Step 5: Run the snapshot tests and verify they fail** from `Back\`: `node --test tests\ifonteSnapshot.test.js`.
- [ ] **Step 6: Implement the snapshot functions** in `Back/services/ifonteSnapshot.js`. Use public offer ID when present; otherwise identify offers by condition, color, and storage. Exclude collection times and `updated_at`.
- [ ] **Step 7: Run collector/snapshot tests** from `Back\`: `node --test tests\ifontePublicCrawler.test.js tests\ifonteSnapshot.test.js`; also run `node --test --test-name-pattern="HTTP 429 na listagem interrompe marcas seguintes e impede escritas" tests\ifonteSync.test.js`. Expected: all selected tests pass without network access.
- [ ] **Step 8: Commit Task 1.**

```powershell
git add Back/services/ifontePublicCrawler.js Back/services/ifonteSnapshot.js Back/tests/ifontePublicCrawler.test.js Back/tests/ifonteSnapshot.test.js Back/tests/ifonteSync.test.js Back/docs/superpowers/plans/2026-12-01-ifonte-monitor.md
git commit -m "feat: coleta e normaliza catálogo público iFonte" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

### Task 2: Apply changes as review drafts

**Files:**
- Modify: `Back/services/ifonteSync.js`
- Modify: `Back/services/ifonteRepository.js`
- Modify: `Back/tests/ifonteSync.test.js`
- Modify: `Back/tests/ifonteRepository.test.js`
- Modify: `Back/docs/superpowers/plans/2026-12-01-ifonte-monitor.md`

**Interfaces:**
- Export `criarAplicadorSnapshot({ repository, clock })`, returning `executar({ snapshot, cobertura, dryRun = false })`.
- Add repository method `atualizarProdutoParaRascunho({ produtoId, sourceProductId, imagem, custosAtualizados, lastAttemptAt, offerUrl })`.
- `custosAtualizados` contains only exact matches: variant targets `{ tipo: 'variante', varianteId, precoCusto, margemAtual }` or legacy targets `{ tipo: 'legado', precoAnterior, precoCusto, precoPersonalizadoAtual, precoVendaAtual, margemAtual }`.
- Keep the existing CLI synchronizer interface, but route its confirmed source results through the same draft-application rules.

- [x] **Step 1: Add failing tests** named `produto existente só vira rascunho quando custo ou imagem muda`, `variante ambígua não altera custo nem disponibilidade`, `snapshot mínimo não é aplicado a todas as variantes`, `produto legado correspondente recebe custo e vira rascunho`, `HTTP 429 em qualquer marca bloqueia todas as escritas`, `rascunho existente é reutilizado em nova execução`, `produto novo sem imagem ou oferta válida não cria rascunho`, `produto removido do snapshot não é apagado nem desativado`, and `snapshot incompleto não grava produtos`. Replace the stale `cobertura por marca combina buscas dos nomes comerciais do catálogo público` fixture so it tests with a mocked collector and makes no live request.
- [x] **Step 2: Run the focused tests and verify they fail** from `Back\`: `node --test tests\ifonteSync.test.js`.
- [x] **Step 3: Update repository reads and conditional writes.** Include existing drafts in `listarCatalogo()`, persist `sourceProductId` on the product, update only changed root image and exact confirmed variant costs, preserve current margin calculation, set `catalogoStatus: 'rascunho'`, and disable the product and all variants. Reject concurrent document changes rather than silently overwriting them.
- [x] **Step 4: Implement `criarAplicadorSnapshot`** in `Back/services/ifonteSync.js`. Validate the complete three-brand snapshot before any product write, distinguish unchanged/ambiguous/new/existing products, reuse `criarRascunho` for new products, and return a complete execution summary. A dry run must not write product records.
- [x] **Step 5: Add repository tests** named `atualiza imagem e custo de variante com estado rascunho`, `atualiza custo de produto legado com estado rascunho`, `não altera nome estoque ou imagens de variante`, and `não atualiza documento alterado concorrentemente`; assert that product and variant availability become false while the product name, stock, and variant-specific images are preserved.
- [x] **Step 6: Run focused sync/repository tests** from `Back\`: `node --test tests\ifonteSync.test.js tests\ifonteRepository.test.js`. Expected: all pass.
- [x] **Step 7: Commit Task 2.**

```powershell
git add Back/services/ifonteSync.js Back/services/ifonteRepository.js Back/tests/ifonteSync.test.js Back/tests/ifonteRepository.test.js Back/docs/superpowers/plans/2026-12-01-ifonte-monitor.md
git commit -m "feat: mantém mudanças iFonte em rascunho" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

### Task 3: Restricted snapshot API

**Files:**
- Create: `Back/middleware/ifonteSyncAuth.js`
- Modify: `Back/routes/ifonte.js`
- Modify: `Back/server.js`
- Modify: `Back/docs/superpowers/specs/2026-12-01-ifonte-monitor-design.md`
- Modify: `Back/tests/rotasIfonte.test.js`

**Interfaces:**
- Middleware `requireIfonteSyncToken(req, res, next)` accepts only `Authorization: Bearer <IFONTE_SYNC_TOKEN>` for the snapshot route and does not log the token.
- `POST /api/ifonte/snapshot` accepts `{ snapshot, cobertura }`, invokes the snapshot applicator, and returns `{ sucesso: true, execucao }` only for a complete application.
- `POST /api/ifonte/sincronizar` is retired and returns `410 Gone` without writing.
- Keep `GET /api/ifonte/historico` restricted to administrators.

- [ ] **Step 1: Add failing route tests** named `token ausente ou inválido rejeita snapshot`, `payload ou cobertura inválidos não chamam aplicador`, `token válido aplica snapshot e retorna resumo`, `snapshot válido acima de 2 MiB é aceito`, `snapshot acima de 10 MiB retorna 413 sem chamada ao aplicador`, and `endpoint antigo retorna 410 sem escrita`. Inject a fake applicator; do not connect to MongoDB.
- [ ] **Step 2: Run the route tests and verify they fail** from `Back\`: `node --test tests\rotasIfonte.test.js`.
- [ ] **Step 3: Implement the dedicated token middleware** with a constant-time comparison and explicit missing-token configuration error. Do not reuse the administrator JWT secret or expose token values in error messages.
- [ ] **Step 4: Add the snapshot route** in `Back/routes/ifonte.js`, validate the payload with `validarSnapshot`, apply the existing rate limit, persist execution results, and retire the old direct-sync route with HTTP 410.
- [ ] **Step 5: Wire the applicator into the API** from `Back/server.js` without opening or closing the server's shared Mongoose connection. Mount the iFonte router before the global 2 MiB JSON parser; the snapshot route must authenticate before its own 10 MiB parser, leaving every other API route at the existing 2 MiB limit.
- [ ] **Step 6: Run route tests and existing admin-history tests** from `Back\`: `node --test tests\rotasIfonte.test.js`. Expected: snapshot auth tests pass and history remains admin-only.
- [ ] **Step 7: Commit Task 3.**

```powershell
git add Back/middleware/ifonteSyncAuth.js Back/routes/ifonte.js Back/server.js Back/docs/superpowers/specs/2026-12-01-ifonte-monitor-design.md Back/tests/rotasIfonte.test.js
git commit -m "feat: recebe snapshots iFonte com token restrito" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

### Task 4: GitHub Actions monitor and admin handoff

**Files:**
- Create: `Back/scripts/monitor-ifonte-github.js`
- Create: `Back/tests/monitorIfonteGithub.test.js`
- Create: `.github/workflows/monitor-ifonte.yml`
- Create: `produtos.json`
- Modify: `Back/package.json`
- Modify: `Back/package-lock.json`
- Modify: `Back/README.MD`
- Delete: `Back/render.yaml`
- Delete: `Back/scripts/agendar-ifonte-sync.js`
- Modify: `Front/src/pages/ProdutosCrud.jsx`

**Interfaces:**
- `executarMonitoramento({ coletor, requisitarApi, caminhoSnapshot, caminhoResumo })` collects/normalizes/diffs, submits the complete snapshot, and returns `{ snapshotChanged, execucao }`; it atomically replaces `produtos.json` only after API success and only when the snapshot differs.
- The workflow uses `IFONTE_API_URL` as a GitHub Actions Variable and `IFONTE_SYNC_TOKEN` as a GitHub Actions Secret. It never uses `MONGODB_URI`.
- The existing admin sync control becomes a link to `https://github.com/willplacetech/Catalogo-Placetech/actions/workflows/monitor-ifonte.yml`.

- [ ] **Step 1: Add failing monitor tests** named `não grava snapshot se coleta estiver incompleta`, `não grava snapshot se a API falhar`, `mantém snapshot estável sem diferença`, and `gera resumo com alterações de para`. Stub the collector, API request, and file paths.
- [ ] **Step 2: Run the tests and verify they fail** from `Back\`: `node --test tests\monitorIfonteGithub.test.js`.
- [ ] **Step 3: Implement `executarMonitoramento`** in `Back/scripts/monitor-ifonte-github.js`. Require the API URL and token, collect all three brands, build `cobertura` with `consolidarCobertura`, validate the complete snapshot, compare with the prior snapshot, POST `{ snapshot, cobertura }`, reject non-success/partial responses, and only then write `produtos.json` and a change-only GitHub job summary.
- [ ] **Step 4: Add the workflow** with `schedule: '0 14 * * 1-6'`, `workflow_dispatch`, Node.js 22, `npm ci` in `Back\`, Playwright Chromium installation, serialized runs, and `contents: write`. Commit/push only `produtos.json` when it differs; fail without updating the baseline when collection or API application fails.
- [ ] **Step 5: Replace the admin sync button** in `Front/src/pages/ProdutosCrud.jsx` with the approved GitHub Actions link. Remove progress state that only applied to the retired API trigger; preserve the execution-history panel.
- [ ] **Step 6: Remove the Render Cron and local scheduler** (`Back/render.yaml`, `Back/scripts/agendar-ifonte-sync.js`, and its `ifonte:sync:agendar` package script). Remove `node-cron` through `npm uninstall node-cron` from `Back\` and keep the lockfile in sync.
- [ ] **Step 7: Update `Back/README.MD`** with the public-only workflow, schedule, required API environment variable and GitHub Variable/Secret names, review-draft behavior, and no-production-secret test instructions. Do not include secret values.
- [ ] **Step 8: Run monitor tests** from `Back\`: `node --test tests\monitorIfonteGithub.test.js`; run `npm run build` and `npx eslint src/pages/ProdutosCrud.jsx` from `Front\`. Expected: tests pass, build succeeds, and the changed component has no lint errors.
- [ ] **Step 9: Commit Task 4.**

```powershell
git add -- .github/workflows/monitor-ifonte.yml produtos.json Back/scripts/monitor-ifonte-github.js Back/tests/monitorIfonteGithub.test.js Back/package.json Back/package-lock.json Back/README.MD Back/render.yaml Back/scripts/agendar-ifonte-sync.js Front/src/pages/ProdutosCrud.jsx
git commit -m "feat: agenda monitoramento público da iFonte" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Final verification

- From `Back\`, run `node --test tests\ifontePublicCrawler.test.js tests\ifonteSnapshot.test.js tests\ifonteSync.test.js tests\ifonteRepository.test.js tests\rotasIfonte.test.js tests\monitorIfonteGithub.test.js`.
- Run `git diff --check`.
- Run `npm run build` from `Front\` and lint only `src/pages/ProdutosCrud.jsx`.
- Review the workflow file for the exact schedule, manual trigger, write scope, concurrency, secret references, and absence of MongoDB credentials.
- Do not trigger the production workflow or call the production API during implementation. A browser/source response of HTTP 429 must remain a visible failed run, with no API submission or snapshot commit.
- Before enabling production automation, rotate the MongoDB credential previously shared in chat, configure a new `IFONTE_SYNC_TOKEN` in the API environment and GitHub Secret, and set `IFONTE_API_URL` as a GitHub Variable.
