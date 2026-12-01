# iFonte Manual Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the scheduled iFonte monitor fail-closed while recording actionable failure diagnostics and adding a GitHub Actions manual preview/sync for products missing from the catalog.

**Architecture:** Add a DOM-only scoped crawler for one required query/category/condition, a manual applicator that previews matches and only inserts genuinely missing products as unavailable drafts, and token-protected API routes for diagnostics and manual operations. Extend the existing workflow with manual inputs while preserving its scheduled full-snapshot path, then expose recorded diagnostics and the Actions entry point in the admin product page.

**Tech Stack:** Node.js 22, Express 5, Mongoose, Playwright, GitHub Actions, React 19, node:test, Vite.

**Spec:** [2026-12-01-ifonte-manual-recovery-design.md](../specs/2026-12-01-ifonte-manual-recovery-design.md)

## Global Constraints

- Scraping uses only visible iFonte navigation, controls, and DOM; do not call iFonte endpoints or require login.
- Full scheduled snapshots require complete coverage for Apple, Xiaomi, and Garmin; manual scope is not evidence of full-catalog coverage.
- The visible result limit is 20; a manual scope with 20 results is potentially truncated and cannot write products.
- `query` is required after trimming; `category` and `condition` must match current visible interface options.
- Manual `action` is `preview` by default or `sync`; only `missing` candidates can become drafts.
- New drafts remain unavailable until administrative review; never modify existing products in manual sync.
- Manual execution never changes `produtos.json`; only a successful full scheduled snapshot may update it.
- `IFONTE_SYNC_TOKEN` remains in GitHub Secrets and is never exposed to the frontend or logs.

## Review Focus

- Search results at exactly 20 may be truncated: test that both preview and sync stop without writes.
- A 429 can occur during list or detail navigation: test that it is surfaced, recorded, and never retried into a write.
- Duplicate/missing source IDs or invalid price/image data can poison the scope: test whole-scope validation before any insertion.
- A product may become tracked or match an existing model between preview and sync: test reclassification immediately before insertion and no existing-product mutation.
- Diagnostic persistence may fail while the crawler has a useful failure: test that the original error remains in the workflow log and the diagnostic-write failure is separately visible.

---

### Task 1: Add a scoped public crawler and structured collection errors

**Files:**
- Modify: `Back/services/ifontePublicCrawler.js`
- Test: `Back/tests/ifontePublicCrawler.test.js`

**Interfaces:**
- Produces: `IfontePublicCrawler.coletarEscopoManual({ query, category, condition }) -> Promise<{ query, category, condition, pages, observedResults, products }>`; products use the existing normalized public product shape.
- Produces: `listarMarca(marca)` retains its current shape on success; incomplete results additionally expose `failureCode` and `scope: { query, category, condition, observedResults, resultLimit }` alongside `erro`.
- Produces: manual collection errors with `failureCode` and `scope: { query, category, condition, observedResults, resultLimit }` in addition to `message` and optional HTTP `status`.
- Reuses: `_buscarNaInterface`, `_processarCartoes`, `classificarMarca`, `validarImagemIfonte`, and the existing 20-result limit.

- [ ] **Step 1: Add failing tests** named `coleta escopo manual por query categoria e condição`, `recusa query vazia e filtros fora da interface`, `recusa escopo manual no limite de 20 resultados`, and `interrompe escopo manual em 429 ou dados públicos inválidos`.
  - Assert accepted output includes the exact requested filters, pages, observed count, product IDs, image, price, and offers.
  - Assert empty query, unknown filters, 20 results, unsupported/ambiguous product identity, missing ID, invalid image/price, and 429 produce no successful collection result; incomplete automatic results preserve their structured scope.
- [ ] **Step 2: Run the crawler tests to verify the new cases fail.**

Run: `Set-Location Back; node --test tests\ifontePublicCrawler.test.js`
Expected: new manual-scope tests fail; existing crawler tests remain green.

- [ ] **Step 3: Implement `coletarEscopoManual({ query, category, condition })` in `Back/services/ifontePublicCrawler.js`.**
  - Trim and require the query; validate category and condition against options read from the visible interface.
  - Collect the exact filter combination through `_buscarNaInterface`; reject `observedResults >= 20`.
  - Process each card through visible detail navigation and return only after every product has a unique supported brand, source ID, valid image, positive prices, and non-empty offers.
  - Attach structured scope/code data to failures while preserving the original 429 status.
- [ ] **Step 4: Run crawler tests and verify they pass.**

Run: `Set-Location Back; node --test tests\ifontePublicCrawler.test.js`
Expected: all crawler tests pass.

- [ ] **Step 5: Commit the crawler and test changes.**

```bash
git add Back/services/ifontePublicCrawler.js Back/tests/ifontePublicCrawler.test.js
git commit -m "feat: add scoped iFonte recovery crawler"
```

### Task 2: Implement manual preview and additive draft application

**Files:**
- Modify: `Back/services/ifonteSync.js`
- Modify: `Back/services/ifonteRepository.js`
- Test: `Back/tests/ifonteSync.test.js`
- Test: `Back/tests/ifonteRepository.test.js`

**Interfaces:**
- Consumes: `products` from Task 1 and existing `repository.listarCatalogo()`, `repository.rascunhoExiste(sourceProductId)`, and `repository.criarRascunho(draft)`.
- Produces: `criarAplicadorManualIfonte({ repository, clock }).preview({ scope, products }) -> Promise<{ scope, candidates, totals }>`; candidates use statuses `missing`, `already_tracked`, `catalog_match`, `ambiguous`, or `invalid`.
- Produces: `criarAplicadorManualIfonte({ repository, clock }).sync({ scope, products }) -> Promise<{ status, scope, candidates, totals }>`; only validated `missing` candidates are inserted as unavailable drafts.

- [ ] **Step 1: Add failing service tests** named `manual preview classifies missing tracked matching ambiguous and invalid products`, `manual sync inserts only missing products as unavailable drafts`, `manual sync is idempotent for a tracked source ID`, and `manual sync writes nothing for an incomplete or ambiguous scope`.
  - Assert preview causes zero repository writes.
  - Assert all candidates are validated before the first insert.
  - Assert no manual path calls `atualizarProdutoParaRascunho`, `atualizarCustoVariante`, or `atualizarCustoLegado`.
  - Assert duplicate source IDs within one payload, missing IDs, invalid price/image/offers, 20-result scope, or an ambiguous catalog match prevents the entire sync scope from writing.
  - Assert IDs already tracked in the database are classified `already_tracked` and skipped while independent `missing` candidates remain eligible.
- [ ] **Step 2: Run the focused tests and verify the new cases fail.**

Run: `Set-Location Back; node --test tests\ifonteSync.test.js tests\ifonteRepository.test.js`
Expected: new manual-applicator tests fail; existing synchronization tests remain green.

- [ ] **Step 3: Implement `criarAplicadorManualIfonte({ repository, clock })` in `Back/services/ifonteSync.js`.**
  - Reuse the existing offer matching and draft construction rules.
  - Classify each candidate against a fresh catalog read and tracked source IDs.
  - Reject unsafe scope/product data before writes; on sync, reread and reclassify immediately before inserting.
  - Create only new drafts through the repository's existing idempotent source-ID uniqueness behavior.
- [ ] **Step 4: Add repository coverage only if a missing query/insert helper is required; retain the unique source-ID guard in `criarRascunho`.**
  - Test any new helper in `Back/tests/ifonteRepository.test.js`; do not weaken existing uniqueness handling.
- [ ] **Step 5: Run the focused service/repository tests and verify they pass.**

Run: `Set-Location Back; node --test tests\ifonteSync.test.js tests\ifonteRepository.test.js`
Expected: all focused tests pass.

- [ ] **Step 6: Commit the manual applicator and tests.**

```bash
git add Back/services/ifonteSync.js Back/services/ifonteRepository.js Back/tests/ifonteSync.test.js Back/tests/ifonteRepository.test.js
git commit -m "feat: add safe manual iFonte draft sync"
```

### Task 3: Persist diagnostics and expose token-protected manual API routes

**Files:**
- Modify: `Back/models/IfonteSyncExecution.js`
- Modify: `Back/routes/ifonte.js`
- Modify: `Back/server.js`
- Test: `Back/tests/rotasIfonte.test.js`

**Interfaces:**
- Consumes: `criarAplicadorManualIfonte` from Task 2 and the existing Bearer `IFONTE_SYNC_TOKEN` middleware.
- Produces: `POST /api/ifonte/diagnostics` accepts `{ failureCode, message, scope }`.
- Produces: `POST /api/ifonte/manual-preview` and `POST /api/ifonte/manual-sync` accept `{ scope, products }`.
- Produces: history records with `trigger: scheduled | manual_preview | manual_sync`, `scope`, structured failure code, status, and counts; preserve existing `mode` values for compatibility and add `diagnostic` only for diagnostic-only runs.

- [ ] **Step 1: Add failing route/model tests** named `diagnostic endpoint requires token and persists bounded scope`, `manual preview returns classifications without repository writes`, `manual sync inserts only missing drafts`, and `manual routes reject malformed or oversized payloads without writes`.
  - Verify missing/invalid token is 401, invalid scope/product data is 400, diagnostic strings have bounded lengths, and preview never writes.
  - Verify history remains available to admins and returns the new fields without changing the existing default limit.
- [ ] **Step 2: Run the route tests to verify the new cases fail.**

Run: `Set-Location Back; node --test tests\rotasIfonte.test.js`
Expected: new route/model tests fail; existing route tests remain green.

- [ ] **Step 3: Extend `IfonteSyncExecution` with `trigger`, `scope`, and structured error fields.**
  - Keep old `mode` enum values and persisted records valid.
  - Bound query/category/condition/message/code lengths and numeric result counts.
- [ ] **Step 4: Add the three token-protected routes in `Back/routes/ifonte.js` and wire the manual applicator in `Back/server.js`.**
  - Apply the existing 10 MiB JSON limit before the global 2 MiB parser.
  - Record diagnostics without accepting or storing partial product payloads.
  - Return explicit status/count summaries; persist preview/sync executions with the correct `trigger`.
  - Keep `/api/ifonte/snapshot` full-coverage validation unchanged.
- [ ] **Step 5: Run route tests and verify they pass.**

Run: `Set-Location Back; node --test tests\rotasIfonte.test.js`
Expected: all route tests pass, including snapshot and legacy 410 coverage.

- [ ] **Step 6: Commit diagnostics, routes, model, and tests.**

```bash
git add Back/models/IfonteSyncExecution.js Back/routes/ifonte.js Back/server.js Back/tests/rotasIfonte.test.js
git commit -m "feat: expose iFonte recovery diagnostics and API"
```

### Task 4: Add manual workflow dispatch without weakening scheduled monitoring

**Files:**
- Create: `Back/scripts/monitor-ifonte-manual-github.js`
- Modify: `Back/scripts/monitor-ifonte-github.js`
- Modify: `.github/workflows/monitor-ifonte.yml`
- Test: `Back/tests/monitorIfonteGithub.test.js`
- Create: `Back/tests/monitorIfonteManualGithub.test.js`

**Interfaces:**
- Consumes: Task 1 crawler and Task 3 routes.
- Produces: workflow inputs `query`, `category`, `condition`, and `action` (`preview` default, `sync` alternative).
- Produces: a manual runner that calls only `/manual-preview` or `/manual-sync`; scheduled runner continues to call `/snapshot`.

- [ ] **Step 1: Add failing runner tests** named `manual preview reports candidates and never calls sync`, `manual sync calls only the scoped sync route`, `invalid workflow inputs fail before browser launch`, `manual collection failure posts diagnostics without a partial preview or sync`, `failed automatic collection posts diagnostics without a partial snapshot`, and `diagnostic delivery failure preserves the original collection failure`.
  - Assert manual mode does not read or write `produtos.json`.
  - Assert scheduled mode still updates the snapshot only after complete API success.
  - Assert token, credentials, and raw authorization headers never appear in step summaries.
- [ ] **Step 2: Run focused runner tests to verify the new cases fail.**

Run: `Set-Location Back; node --test tests\monitorIfonteGithub.test.js tests\monitorIfonteManualGithub.test.js`
Expected: new manual runner tests fail; existing scheduled runner tests remain green.

- [ ] **Step 3: Implement manual execution and diagnostic reporting in the GitHub runner scripts.**
  - Implement the manual runner in `Back/scripts/monitor-ifonte-manual-github.js`.
  - Validate required query, allowed action, HTTPS endpoint path, and token before launching Playwright.
  - Collect and validate the scoped products, then call exactly the endpoint selected by `action`.
  - Render product identity, price, candidate status, count and scope to `GITHUB_STEP_SUMMARY`; never print credentials.
  - On manual collection errors, post only `{ failureCode, message, scope }` to `/diagnostics`; do not call preview/sync, and preserve the original failure if diagnostic delivery also fails.
  - Add a diagnostic callback to `executarMonitoramento` in `Back/scripts/monitor-ifonte-github.js`; for scheduled incomplete results, post only `{ failureCode, message, scope }` to `/diagnostics` and preserve the original collection failure if reporting also fails.
- [ ] **Step 4: Add `workflow_dispatch.inputs` and branch the workflow by event.**
  - Keep the current schedule and full-snapshot script unchanged for `schedule`.
  - For `workflow_dispatch`, require input values, run the manual script, and skip the `produtos.json` commit step.
  - Keep `IFONTE_API_URL` and `IFONTE_SYNC_TOKEN` scoped to only the API-calling steps.
- [ ] **Step 5: Run runner tests and validate the workflow YAML.**

Run: `Set-Location Back; node --test tests\monitorIfonteGithub.test.js tests\monitorIfonteManualGithub.test.js`
Expected: all runner tests pass.

Run: `python -c "import yaml; yaml.safe_load(open('../.github/workflows/monitor-ifonte.yml', encoding='utf-8'))"`
Expected: workflow parses as YAML.

- [ ] **Step 6: Commit workflow and runner changes.**

```bash
git add .github/workflows/monitor-ifonte.yml Back/scripts/monitor-ifonte-github.js Back/scripts/monitor-ifonte-manual-github.js Back/tests/monitorIfonteGithub.test.js Back/tests/monitorIfonteManualGithub.test.js
git commit -m "feat: add manual iFonte recovery workflow"
```

### Task 5: Show collection failures and recovery entry point in the admin panel

**Files:**
- Modify: `Front/src/pages/ProdutosCrud.jsx`
- Create: `Front/src/utils/ifonteDiagnostics.js`
- Test: `Front/tests/ifonteDiagnostics.test.js`

**Interfaces:**
- Consumes: `/api/ifonte/historico` records from Task 3 and the existing GitHub Actions URL.
- Produces: `formatarDiagnosticoIfonte(execucao) -> { title, scope, failure, observed, limit }` for readable, bounded rendering.

- [ ] **Step 1: Add failing formatter tests** named `formats automatic collection failure with filter and result limit` and `does not render untrusted diagnostic markup or credentials`.
  - Assert the failure display includes trigger, category, condition, query, observed count, limit, and human-readable reason.
  - Assert arbitrary message text is rendered as text and token-like fields are not included.
- [ ] **Step 2: Run the formatter tests to verify the new cases fail.**

Run: `Set-Location Front; node --test tests\ifonteDiagnostics.test.js`
Expected: new formatter tests fail; existing frontend tests remain green.

- [ ] **Step 3: Implement `formatarDiagnosticoIfonte(execucao)` in `Front/src/utils/ifonteDiagnostics.js`.**
  - Return safe display fields only; do not include secret-bearing data.
- [ ] **Step 4: Update the iFonte history panel in `ProdutosCrud.jsx`.**
  - Render diagnostic scope, failure reason, and observed/limit counts for failed scheduled runs.
  - Add an explicit link to the manual workflow and show the required inputs/action; do not expose API tokens or dispatch GitHub API calls from the browser.
  - Keep existing historic execution status/count UI intact.
- [ ] **Step 5: Run frontend validation.**

Run: `Set-Location Front; node --test tests\ifonteDiagnostics.test.js`
Expected: formatter tests pass.

Run: `Set-Location Front; npm run lint; npm run build`
Expected: lint and production build pass.

- [ ] **Step 6: Commit the admin diagnostic view and tests.**

```bash
git add Front/src/pages/ProdutosCrud.jsx Front/src/utils/ifonteDiagnostics.js Front/tests/ifonteDiagnostics.test.js
git commit -m "feat: show iFonte recovery diagnostics in admin"
```

### Task 6: Document configuration and run the complete verification set

**Files:**
- Modify: `Back/README.MD`
- Test: `Back/tests/ifontePublicCrawler.test.js`
- Test: `Back/tests/ifonteSync.test.js`
- Test: `Back/tests/rotasIfonte.test.js`
- Test: `Back/tests/monitorIfonteGithub.test.js`
- Test: `Back/tests/monitorIfonteManualGithub.test.js`

**Interfaces:**
- Consumes: workflow inputs, endpoint paths, and safety behavior from Tasks 1–5.
- Produces: operator instructions for scheduled monitoring, manual preview, manual sync, failure interpretation, and required GitHub/API configuration.

- [ ] **Step 1: Update the iFonte README section.**
  - Document that `preview` is the default, `sync` inserts only missing drafts, full scheduled coverage remains mandatory, manual actions never update `produtos.json`, and API secrets remain in GitHub Secrets.
- [ ] **Step 2: Run all iFonte backend tests.**

Run: `Set-Location Back; node --test tests\ifontePublicCrawler.test.js tests\ifonteSync.test.js tests\ifonteRepository.test.js tests\monitorIfonteGithub.test.js tests\monitorIfonteManualGithub.test.js tests\rotasIfonte.test.js`
Expected: all selected monitor, crawler, service, repository, and route tests pass.

- [ ] **Step 3: Run frontend tests, lint, build, and diff checks.**

Run: `Set-Location Front; npm test; npm run lint; npm run build`
Expected: all frontend tests pass and lint/build succeed.

Run: `git diff --check`
Expected: no whitespace errors.

- [ ] **Step 4: Review the final diff and commit the README change.**

```bash
git add Back/README.MD
git commit -m "docs: explain iFonte manual recovery"
```
