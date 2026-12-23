# Consolidation Assessment: `aifusionone/aifusionone` vs `aifusionone-mcp` & Live Workers

Updated: 2026-12-23

## 1. Internal Consolidations Completed in This PR
- **Single-source ILL modules:** Replaced exact byte-for-byte duplicate copies `aifusionone-test/ill-resilience.js` (10.3 KB) and `aifusionone-test/ill-sales.js` (8.5 KB) with thin re-exports pointing to canonical `aifusionone-prod/src/ill-resilience.js` and `aifusionone-prod/src/ill-sales.js`. Node offline tests share one source of truth, and `scripts/deploy-aifusionone-test-labs.mjs` continues to bundle `src/` directly for Cloudflare Workers.
- **Deduplicated MCP response headers** in `aifusionone-test/test-gate.js` into a shared `mcpJsonResponse()` helper.
- **Unified offline test runner** via root `package.json` (`npm test`) covering all 8 offline test suites, and cleaned up `aifusionone-prod/package.json` to stop referencing 11 non-existent test files.

## 2. Assessment vs `aifusionone/aifusionone-mcp`
- `aifusionone/aifusionone-mcp` currently contains only `README.md` and `CONTRIBUTING.md` (no runtime code, no `package.json`, no tests).
- **Recommendation:** Keep `aifusionone/aifusionone-mcp` strictly as the lightweight MCP registry / client-setup / documentation repository (mirroring `aifusionone/allai-mcp`), and keep all Worker source code, MCP server runtime (`src/mcp.js`), ILL/Labs overlays, and automated tests consolidated here in `aifusionone/aifusionone`. Do not duplicate `src/mcp.js` into `aifusionone-mcp`.

## 3. Assessment vs Live Cloudflare Workers
- **`aifusionone-prod/` is a partial snapshot:** `aifusionone-prod/src/worker.js` imports 9 sibling modules (`accounts.js`, `brand.js`, `data.js`, `docs.js`, `intl.js`, `openapi-extra.js`, `partners.js`, `perf.js`, `sectors.js`) and `build-deploy.mjs` expects `src/schema.sql`, none of which are committed in this repo. As a result, `aifusionone-prod/test/*.mjs` cannot execute standalone until the remaining live Line A production Worker modules are imported into `aifusionone-prod/src/`.
- **`aifusionone-test/ill-free.js` vs `aifusionone-prod/src/ill.js`:** Only 141 diff lines separate these two ~52 KB files (mostly `ILL_DEFS` pricing metadata and test vs prod User-Agent/origin strings). Once full `aifusionone-prod/src/` is committed, extract the shared ILL bibliographic search/availability/packet core into one module parameterized by `{ mode: "prod" | "test", origin }` to eliminate ~50 KB of near-duplication.
- **`tests/contract/fixtures.js` drift vs live `aifusionone-test.allaihq.workers.dev/mcp`:** Live `aifusionone-test` currently exposes 31 tools (including 10 newer tools like `usgs_earthquakes`, `sec_insider_trades`, `nvd_cve`, `nhtsa_vin`, `gleif_lei`, `sanctions_screen`, `sec_edgar_search`, `find_tools`, `search_mcp_index`, `package_metadata`) and enforces x402 payment errors on paid tools, whereas `fixtures.js` still reflects the older 57-tool catalog with payments off. Reconcile `tests/contract/fixtures.js` once the target `aifusionone-test` deployment line is frozen.
- **Deploy scripts (`scripts/deploy-aifusionone-test.mjs` and `scripts/deploy-aifusionone-test-labs.mjs`):** Both hardcode local filesystem paths (`/workspace/aifusionone/...`) and an account ID. Consolidate into a single parameterized deploy script driven by env vars (`CF_ACCOUNT_ID`, `PROD_SRC_DIR`, `TEST_TOKEN_PATH`) when preparing the next owner-approved test deploy.
