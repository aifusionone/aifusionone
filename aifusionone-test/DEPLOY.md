# aifusionone-test deploy record

## ILL sales page (test only) — 10:12 PM CT Nov 22, 2026

- URL: https://aifusionone-test.allaihq.workers.dev/ill
- Worker: `aifusionone-test` only. Production was not uploaded.
- CF version id: `40a68240-bfb6-4b46-9cae-fe0da591fd25`
- Deployment id: `52cf214a-13c4-4f5d-b62b-585cb534aa9e`
- Health version: `0.12.13-test` (payments off)
- Rollback for this test Worker: version `15a47c4e-d27f-462a-997e-15e2aab9acd6` (deployment `75ab06a3-29d9-4b0f-9103-81a39c8d992b`)
- HTML copy: `/workspace/aifusionone/staged/ill-sales.html`


Times are America/Chicago (UTC-6).

| Field | Value |
|---|---|
| Deployed | Sunday, Nov 22, 2026, 7:26 PM CT |
| URL | https://aifusionone-test.allaihq.workers.dev |
| Worker | `aifusionone-test` |
| D1 | `aifusionone-test` (`cb4116c4-f501-476a-a2eb-0ee9a064d018`) |
| CF version id | `15a47c4e-d27f-462a-997e-15e2aab9acd6` |
| Deployment id | `75ab06a3-29d9-4b0f-9103-81a39c8d992b` |
| Code version (health) | `0.12.12-test` |
| Payments | off (no `PAY_TO`, no mainnet confirm, no Stripe, no wallet keys) |
| Admin token path | `/home/box/secrets/aifusionone_test_token` (mode 600) |
| Rate-limit namespaces | 5101–5104 (production uses 4101–4104) |
| ILL API | `1.0.0-test` on `/v1/ill/*` and free MCP tools `ill_search`, `ill_availability`, `ill_request_packet` (test-gate only; staged production source not modified) |

Production `aifusionone` was not uploaded or rebound. A post-deploy `GET https://theaiworldnetwork.com/v1/health` still reported `0.12.12-mainnet` and `payments_mode: mainnet`.

Previous test deploy (7:11 PM CT): CF version `2a39872f-485e-4e79-b199-8bf2322c96c2`, deployment `efea9778-54d3-44ff-bf59-0ea8b7366bed`.

## Sales homepage rebuild (test only) — 8:30 AM CT Mon Nov 23, 2026

- URL: https://aifusionone-test.allaihq.workers.dev/  (Accept: text/html)
- Worker: `aifusionone-test` only. Production `aifusionone` was not uploaded.
- Health version: `0.12.15-test` (payments still off)
- CF version id: `f5cd344a-102e-4f26-bc8a-08934b0a46f4` (supersedes fd151f2b; homepage CTAs stay on the test host)
- Deployment id: `8172ac9c-9230-4f22-81bb-e3011f721655`
- Rollback for this test Worker: version `40a68240-bfb6-4b46-9cae-fe0da591fd25` (deployment `52cf214a-13c4-4f5d-b62b-585cb534aa9e`)
- Also fixed: OPTIONS `/v1/ill/*` no longer 500s (204 with empty body); OPTIONS on billing routes no longer requires the test-admin token (GET/POST checkout still 401 without it).
- Staged source change for a later prod deploy: `landingHtml()` in `/workspace/aifusionone/staged/0.12.12-v2/src/worker.js`. Production rollback if that is later approved: `60201d06-0ed1-4119-b8e6-edb708b41291`.

## Catalog + homepage copy (test only) — 11:29 AM CT Mon Nov 23, 2026

- URL: https://aifusionone-test.allaihq.workers.dev/
- Worker: `aifusionone-test` only. Production was not uploaded.
- Health version: `0.12.16-test` (payments still off)
- CF version id: `8838833c-9647-4eb1-a662-48091292aa9e`
- Deployment id: `31c794ae-c5a4-45dd-b1e2-01ab45460fdc`
- Rollback for this test Worker: version `f5cd344a-102e-4f26-bc8a-08934b0a46f4` (deployment `8172ac9c-9230-4f22-81bb-e3011f721655`)
- Fixes verified: `/v1/services` no longer says Phase A / 402 stubs; `/v1/pricing` status is `live` (not "provisional, not yet enabled"); homepage no longer claims a live MCP 403; footer no longer labels Terms/Privacy as DRAFT.

## Labs tools (ALF-11, test only) — 10:48 PM CT Mon Nov 23, 2026

- URL: https://aifusionone-test.allaihq.workers.dev/v1/labs
- Worker: `aifusionone-test` only. Production `aifusionone` was not uploaded. Payments still off.
- Build: `node scripts/deploy-aifusionone-test-labs.mjs` → user-Cloudflare `execute` with `$file:deploy-aifusionone-test-labs.js`. Same 0.12.24 source as the 5:57 PM CT test deploy, plus `labs-*.js` and a Workers AI binding (`AI`).
- Health version: `0.12.24-test`; labs version `0.1.0-test`
- CF version id: `40bdbf64-9436-4edf-a87e-ece3725b5fbd`, deployment `dbc4c98b-bbc4-436e-af88-a1b33adef199` (supersedes 10:46 PM upload `b198525b-4173-4e07-9a40-ce41c0526a80`, which used a vision model this account cannot access)
- Rollback for this test Worker: version `29343b9a-b156-4ceb-9890-c868dc5cc52a` (deployment `16a1ae1f-95f1-4bc9-9949-d79a4bd8c08e`, 0.12.24-test without labs)
- New: `POST /v1/data/api_to_pdf` (public on test, CPU only), `POST /v1/data/voicemail_digest` and `POST /v1/data/receipt_parse` (test-admin token required, Workers AI), matching MCP tools, synthetic fixtures under `/v1/labs/fixtures/`.
- Live evidence: `node test/labs-live.mjs --evidence /workspace/alfred/aif-labs-live-evidence-2026-11-23.json` → 14/14 pass.
