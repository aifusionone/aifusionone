# AI Fusion One (`aifusionone/aifusionone`)

Source repository for AI Fusion One's Cloudflare Worker components, ILL & Labs test overlays, work-order API, schemas, and automated test suites.

## Repository Layout

| Directory | Purpose |
|---|---|
| `worker/` | Dev/test work-order Cloudflare Worker (`workorders-dev`, D1-backed, v1.2.0) |
| `schemas/` | JSON Schema 2020-12 definitions (`work-order.schema.json`, `work-order-result.schema.json`) |
| `aifusionone-test/` | Test Worker overlay (`test-gate.js`, free ILL helpers, Labs PDF/Workers AI tools) |
| `aifusionone-prod/` | Production Worker modules (`worker.js`, `mcp.js`, `bazaar.js`, `routing.js`, `ill*.js`) & deploy docs |
| `test/` | Offline unit, security, CI-guard, ILL, Labs, and work-order tests |
| `tests/contract/` | Live MCP contract suite against `aifusionone-test` |
| `tests/e2e/stripe/` | Stripe test-mode e2e runner with strict live-key guardrails |
| `scripts/` | CI runner guard (`forbid-self-hosted.mjs`), `actionlint` installer, and Worker deploy builders |

## Running Offline Tests

Requires Node.js 24+ (zero external npm dependencies needed for offline tests):

```bash
npm test
```

This runs all 8 offline verification suites:
1. `scripts/forbid-self-hosted.mjs` — enforces GitHub-hosted runners, SHA-pinned actions, read-only permissions, and zero workflow secrets
2. `test/ci-guard.mjs` — unit tests for the workflow security guard
3. `test/ill-resilience.mjs` — retry, timeout, stale-while-revalidate cache, and circuit-breaker tests
4. `test/ill-offline.mjs` — ISBN, bibliographic search, availability, packet builder, and MCP injection tests
5. `test/labs-offline.mjs` — `api_to_pdf`, `voicemail_digest`, and `receipt_parse` offline tests
6. `test/workorders-offline.mjs` — work-order Worker auth, secret scanning, D1 batching, claim/result lifecycle tests
7. `test/test-gate-offline.mjs` — SSRF redirect guard, header sanitization, and module-consolidation tests
8. `tests/e2e/stripe/live-key-guard.mjs` — verifies `sk_live_`/`rk_live_` keys are always rejected

## Work-Order Worker Endpoints (`worker/worker.js`)

Dev/test-only shared work-order interface (`workorders-dev`). Credentials are referenced by name only; bearer auth is validated against `env.TOKEN_SHA256`.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | no | Version, rules, `approver=owner`, D1 status |
| GET | `/schemas/work-order/v1.json` | no | WorkOrder JSON Schema |
| GET | `/schemas/work-order-result/v1.json` | no | WorkOrderResult JSON Schema |
| POST | `/work-orders` | Bearer | Create work order (rejects embedded secret values, caps body at 64 KB) |
| GET | `/work-orders` | Bearer | List work orders (`?status=`, `?limit=1..100`, batched latest results) |
| GET | `/work-orders/:id` | Bearer | Fetch single work order with latest result |
| POST | `/work-orders/:id/claim` | Bearer | Atomic `open -> in_progress` claim |
| POST | `/work-orders/:id/result` | Bearer | Post result and update status |

## Governance & Consolidation
- See `AUDIT.md` for the operational audit baseline.
- See `CONSOLIDATION.md` for the cross-repo consolidation plan covering `aifusionone/aifusionone-mcp` and live Cloudflare Workers.
- **No production deploys or live billing changes** happen from CI or PR branches without explicit owner approval.
