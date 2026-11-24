# aifusionone-test (dev/test only)

Isolated copy of `/workspace/aifusionone/staged/0.12.12-v2/` for Claude Code Phase 1 Step 3.

- **URL:** https://aifusionone-test.allaihq.workers.dev
- **Worker / D1 name:** `aifusionone-test` (new D1, not the production `aifusionone` database)
- **Payments:** `PAYMENTS_MODE=off`, no `PAY_TO`, no mainnet confirm, no Stripe bindings, no wallet keys
- **Card billing:** off
- **MCP Origin allowlist:** the staged `allowedOrigins: ["*"]` fix is included on this Worker only (not deployed to production)
- **Write/admin token:** `/home/box/secrets/aifusionone_test_token` (mode 600; never print). Required for `/v1/signup`, `/v1/signup/verify`, `/signup/verify`, `/v1/keys/revoke`, `/v1/billing/checkout|webhook|reconcile`
- **Rate-limit namespaces:** 5101–5104 (production uses 4101–4104)
- **Entry module:** `test-gate.js` (wrapper). Staged `src/` is not modified.

Deploy with `node /workspace/claude-code-phase1/scripts/deploy-aifusionone-test.mjs`, then the `user-Cloudflare` `execute` tool and `$file:…/deploy-aifusionone-test.js`. Never wrangler. Never target the `aifusionone` Worker.

Live smoke: `node /workspace/claude-code-phase1/test/aifusionone-test-smoke.mjs`

Offline suites still run in-process from the staged tree: `npm test` in `/workspace/aifusionone/staged/0.12.12-v2`.

## Interlibrary loan (free, this Worker only)

See `ILL.md`. Endpoints: `GET /v1/ill/search`, `GET /v1/ill/availability`, `POST /v1/ill/request-packet`. MCP tools: `ill_search`, `ill_availability`, `ill_request_packet`. Staged production source is not modified.

Offline ILL tests: `node /workspace/claude-code-phase1/test/ill-offline.mjs`
Live ILL tests: `node /workspace/claude-code-phase1/test/ill-live.mjs`

## Labs tools (ALF-11, this Worker only)

`GET /v1/labs` lists them. `POST /v1/data/api_to_pdf` (JSON or HTML → PDF, CPU only, no auth on test), `POST /v1/data/voicemail_digest` (audio URL → transcript, extractive summary, action items; Workers AI `@cf/openai/whisper-large-v3-turbo`), `POST /v1/data/receipt_parse` (image/PDF URL → structured JSON; Workers AI toMarkdown for PDFs, `@cf/meta/llama-4-scout-17b-16e-instruct` for images). The two Workers AI tools require the test-admin token on this Worker so nobody else can run up model usage. No prices are set; nothing is deployed to production.

Offline: `node test/labs-offline.mjs`. Live: `node test/labs-live.mjs` (≤2 model calls + 1 PDF conversion).
