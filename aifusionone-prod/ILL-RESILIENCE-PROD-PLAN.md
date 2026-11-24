# WO-0001 production deploy plan (not executed)

Prepared 22 November 2026, America/Chicago (UTC-6). This plan is ready but **must not be run** until the owner explicitly approves a production deploy. No production upload was performed as part of phase2-batch-1.

## What would ship

Resilient Open Library (and other ILL upstream) lookups in the already-live 0.12.14 ILL product:

- Retry 5xx / Cloudflare 52x (including 521) with exponential backoff and jitter, max 3 attempts, 5s per-attempt timeout. Never retry 4xx.
- In-memory TTL cache with stale-while-revalidate (stale served when upstream is down). No new secrets or bindings.
- Per-host circuit breaker (opens after 5 consecutive failures, 30s cooldown, fail-fast while open).
- Fallback: fresh cache → retry upstream → stale cache → structured degraded error (`error_code` such as `UPSTREAM_UNAVAILABLE`, `UPSTREAM_TIMEOUT`, `UPSTREAM_NOT_FOUND`, `CIRCUIT_OPEN`). The Worker never returns a raw HTTP 521.
- Prices, pay-to, payment logic, and the MCP Origin allowlist are **unchanged**.

Proposed app version: `0.12.15-mainnet` (test already uses a `0.12.15-test` rewrite of the 0.12.14 staged tree).

## Preconditions (all required)

1. Owner approval, in the owner's own words, to deploy this to production Worker `aifusionone`.
2. `aifusionone-test` already running the same ILL resilience code, with live checks green (see the WO-0001 result).
3. Local `npm test` in `/workspace/aifusionone/staged/0.12.12-v2/` still green (includes `test/ill.mjs` and `test/ill-resilience.mjs`).
4. A fresh production rollback bundle of the current live 0.12.14 is saved before upload.

## Rollback target (current live, as of this plan)

Do not use these until approval; listed so the rollback is one step.

| Field | Value |
|---|---|
| Current live app version | `0.12.14-mainnet` |
| Current live version id | `60201d06-0ed1-4119-b8e6-edb708b41291` |
| Current live deployment id | `7146e22e-5b45-45a2-b7ef-15989a1f11f4` |
| Previous (0.12.13) version id | `4875cabd-43a2-4a84-bcec-c1c9c825b9c5` |
| Worker | `aifusionone` only (not the test Worker) |
| Deploy method | user-Cloudflare `execute` (never wrangler) |

After a 0.12.15 production deploy, rollback is: put version `60201d06-0ed1-4119-b8e6-edb708b41291` back to 100%. If that fails, use `4875cabd-43a2-4a84-bcec-c1c9c825b9c5`.

## Deploy steps (for when approved)

1. Re-read production health at https://theaiworldnetwork.com/v1/health and record version + CF ids.
2. Build the 0.12.15-mainnet bundle from `/workspace/aifusionone/staged/0.12.12-v2/` (bump `VERSION` to `0.12.15-mainnet` in the upload copy or in source once approved). Keep `allowedOrigins` as they are today (do not ship the Origin allowlist change).
3. Upload with user-Cloudflare `execute` to Worker `aifusionone` only. Do not touch `aifusionone-test` in that same step.
4. Live checks (no real payment):
   - Health 200, version `0.12.15-mainnet`, `payments_mode: mainnet`
   - GET `/v1/ill` still 200 and free
   - GET `/ill` still serves Find the Book
   - Unpaid POST `/v1/ill/search` and `/v1/ill/availability` still 402 at 50000
   - Unpaid POST `/v1/ill/request-packet` still 402 at 100000
   - `/v1/pricing` and MCP `get_pricing` still list the three ILL tools at $0.05 / $0.05 / $0.10; other amounts unchanged
   - Unpaid `basic_lookup` / `basic_verification` still 402 at the existing amounts
   - A paid/trial search against a mocked or live Open Library path returns structured `source_errors` (never HTTP 521) if upstream 5xx occur
5. If any check fails, immediately rollback to `60201d06-0ed1-4119-b8e6-edb708b41291`.

## Out of scope

Spending, billing, price changes, new secrets, MCP Origin allowlist, and any Worker other than `aifusionone`.
