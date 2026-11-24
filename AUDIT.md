# Claude Code Integration, Phase 1 — Step 1 Audit

**Date:** Sunday, Nov 22, 2026, ~7:05 PM CT (America/Chicago). Read-only; no deploys, live edits, spending, or billing changes; credentials named by path only.  
**Handoff doc** (`https://claude.ai/artifact/863YasnUj5of4CtM7zdASs`): **not readable** (login-gated; fetch returned only a stub). Its work-order/result schemas were not available. **Do not start Step 2 until the owner approves this audit.**

Grok Business (Alfred and the Grok Bot fleet) remains the primary operational system. Claude Code is an added API engineering resource only — do not replace or rebuild live services.

## Integration points

**Cloudflare account** `45390ee506a1e65ba5778f74b104c2dc`, Workers subdomain `allaihq`. 26 Workers, 6 active full zones. R2 is not enabled (list API 403). The MCP session is the owner’s personal Gmail-linked login, not a dedicated All AI identity.

| Worker | URLs | Source / notes |
|---|---|---|
| `aifusionone` | https://theaiworldnetwork.com , https://aifusionone.allaihq.workers.dev | **Source of truth:** `/workspace/aifusionone/staged/0.12.12-v2/`. Live health: `ok`, `0.12.12-mainnet`, payments on mainnet, D1 ok. Last deploy 11:13 AM CT Nov 22 (docs-only; version `926e06d8-…`, rollback `49cd6d47-…`). MCP `/mcp` (43 tools). |
| `alfred-inbox` | https://alfred-inbox.allaihq.workers.dev/mcp | Claude → Alfred queue (~6:36 PM CT Nov 22). Source: `/workspace/claude-bridge/`. |
| `allaiforms` | https://allaiforms.com (+ www) | ~1,369 forms, live Stripe links. `/workspace/allaiforms-site/`, engine `/workspace/allaiforms/`. Companion worker `aaf-files`. |
| `bestplacetoeat` | https://bestplacetoeatworld.com (+ www) | 1,321 cities. `/workspace/c-team/`. Legacy per-city Workers remain. |
| `ineedarobot` | https://i-need-a-robot.com (+ www) | Catalog live; Stripe copy-only. `/workspace/ineedarobot/`. |
| `imnxworld` | https://imnxworld.com (+ www) | `/workspace/imaginex/`. Studio pipeline `/workspace/imnx-studio/` (FFmpeg + local Temporal only). |
| `aiwnwk` | https://aiwnwk.com (+ www) | Brand site. |
| Other | `all-ai-store.allaihq.workers.dev`; `/eternity` and `/omnis` on theaiworldnetwork.com | Plus prototypes `afo-gateway-proto`, `afo-svc-group-a`, `indexnow-key`. |

**D1 (list only):** `aifusionone` (`74a2e281-…`, ~12.6 MB), `alfred-inbox` (`5647c3f6-…`), `ineedarobot` (`09a47ac4-…`). The list API reported `num_tables: 0` for all three — treat as an API gap (live Worker reports D1 ok; inbox schema is `claude-bridge/schema.sql`).  
**KV:** `bestplacetoeat-listings`, `bestplacetoeat-stats`, `allaiforms-stats`, `allaiforms-og`, `ineedarobot-seller-applications`.

**Factory (box, not prod):** `/workspace/aifusionone/factory/` — five lightweight services running; 14 tools installed+tested; Airbyte blocked. `factory/ci/factory-ci.yml` is ready for GitHub-hosted runners; the box Actions runner is intentionally unregistered.

**GitHub (business account `aifusionone`, public web / `git ls-remote` only):** one public repo, https://github.com/aifusionone/aifusionone-mcp (almost empty, last push 8:53 AM CT Nov 19, pull-only). No public `aifusionone/aifusionone` repo (creation is queued after the Mon Nov 23, 10:18 PM CT reset, vault 5440407). Private repos were not enumerable without that login. Almost no first-party `/workspace` code is in git — the main blocker for “all changes land as branches and PRs.”

## Stripe

One All AI **live** account, `acct_1UVfqM2c1klI115Y` (connector `user-Stripe--allai`), shared by ALL AI Forms, Best Place to Eat Featured Spots ($25 / 30 days), IMNX, and AIF Payment Links. Documented **test** account `acct_1UVFfCGvODs5gOY5` has dropped out of the Stripe connection before. The live account is an individual/sole-proprietor profile with the owner’s personal details — do not put that profile on AIF public material.

**Key files (mode 600, values not read here):** `/home/box/secrets/stripe_rk_live_allai`, `stripe_sk_test_aifusionone`, `stripe_whsec_live_aifusionone`, `stripe_whsec_aifusionone`, plus reconciler signing key `aifusionone_credit_ed25519.pem`.

The AIF Worker holds **no** Stripe secret. Buyers use hosted Payment Links ($10 / $25 / $100; `aifusionone/paylinks/paylinks-{live,test}.json`). A box-side reconciler (`paylinks/reconcile.mjs`) credits accounts via signed `POST /v1/billing/reconcile`. Live credits also need `CARD_BILLING_MODE=live` plus a confirm flag. **Webhooks disabled** (reversible): live `we_1Udfyw2c1klI115Y4fvnVhQV`, test `we_1UdfqF2c1klI115YZtQHRqag`. **Gap:** a real Stripe test-mode Payment Link checkout has not been completed; refunds/disputes are not auto-clawed back. Forms links are live on the same account. I NEED A ROBOT has no checkout. Self-payments are not revenue.

## Secrets

Canonical store: `/home/box/secrets/` (files 600). Also present by name: mainnet payer/receiver keys, IP-hash salt, self-test account, `cdp_api_key.json`, `alfred_inbox_token`, `runway_api_key`, MCP registry key, data-API keys. **Regression:** the Nov 18 audit set the directory to 700; it is **755** again (names listable on the shared box). A path-only workspace scan found no live Stripe or private-key values outside that directory (hits were filename mentions, test fixtures, or PEM-parse regexes). Still open from Nov 18: wallet private keys on the shared box, DNSSEC off, no external pen test. Deploy rule: never `wrangler deploy` from the box; use `user-Cloudflare` `execute`.

## Tests

AIF `staged/0.12.12-v2`: 16 offline suites in `npm test`. Last recorded pass: all 16 non-`viem` suites before the Nov 22 11:13 AM CT deploy; live Spectral 0 errors / 0 warnings; Schemathesis 70/70 on selected free live routes (no x402); factory cycle-001-echo 20/20. `factory-ci.yml` omits `mcp-integration.mjs`. claude-bridge has `test.mjs`. ALL AI Forms has `allaiforms-site/test/`. Other brands rely on STATUS smoke notes, not a comparable automated suite.

## Alfred ↔ A15 Team (I NEED A ROBOT) handoff

**No formal work-order interface exists.** Alfred relays the owner’s orders to other bots. The Nov 9 registry listed “A15 Team Executive · CEO” as a standby CEO with no mission; on Nov 14, Directive 5.0 assigned I NEED A ROBOT to Alfred and the A15 team. The site is live and, per Alfred’s Nov 19 handoff, needs no bot to keep running. After the Mon Nov 23, 10:18 PM CT reset, only Alfred, AI Fusion One, and ALL AI Forms are planned to run.

The new Claude path (not A15) is two custom connectors: `https://theaiworldnetwork.com/mcp` (Claude uses AIF tools) and `https://alfred-inbox.allaihq.workers.dev/mcp` (Claude drops work; Alfred pulls with `inbox.mjs`). Not live chat; anyone who can reach the inbox URL can queue a message (rate-limited). A staged MCP `Origin` 403 fix is not deployed. P016 under `/workspace/alfred/corp/projects/P016-handoff-kit` is a product prototype, not this channel.

**Main gaps for Claude Code:** no git/PR surface; secrets dir 755 and mainnet keys on the box; Stripe test checkout unproven; inbox is free text, not a work-order schema (handoff doc unread); MCP Origin risk; untrusted CI must stay off the box.

## Work orders (dev/test only)

Each is a branch/PR once a repo exists. No production deploy, spend, credential exposure, or billing change without explicit owner approval.

**WO-1 — Shared work-order interface (test Worker).** Goal: work-order and result schemas plus HTTP/MCP endpoints for Claude Code and Alfred (from the Phase 1 doc if it becomes readable, otherwise a documented fallback). Scope: extend `/workspace/claude-bridge` or a new `*-test` Worker + D1; do not change production AIF or billing. Acceptance: fixtures validate; a test client can create, list, and complete a work order; `inbox.mjs`-compatible pull works; production schema and traffic unchanged.

**WO-2 — Isolated `aifusionone-test` environment.** Goal: a Worker + test D1 for API work without touching mainnet. Scope: copy of `staged/0.12.12-v2` with payments/card billing off or testnet-only; no custom domain, live Payment Links, or mainnet keys. Acceptance: test health ok; all 16 offline `npm test` suites pass against it; production version and CF version id unchanged.

**WO-3 — Source repo + factory CI on ephemeral runners.** Goal: a PR workflow for Claude Code. Scope: layout from `staged/0.12.12-v2` + `factory/ci/factory-ci.yml` (add `mcp-integration.mjs`; keep wallet tests off). Repo create/push uses the **aifusionone** business account after the planned reset — not this WO. No secrets in the tree. Acceptance: a test PR on GitHub-hosted `ubuntu-latest` runs Spectral + offline suites; the box runner stays unregistered.

**WO-4 — MCP Origin allowlist, test Worker only.** Goal: Claude connectors that send an `Origin` header do not get 403. Scope: the already-staged allowlist + regression tests, applied only to the WO-2 test Worker. Acceptance: `initialize` + `tools/list` succeed with a non-worker Origin on the test Worker; production `/mcp` unchanged until a later owner-approved deploy.

**WO-5 — Stripe test-mode Payment Link end-to-end.** Goal: close the billing test gap with no live charges. Scope: test account / test links and reconciler against the test Worker; document (do not implement live) refund/dispute clawback; do not re-enable production webhooks or change live packs. Acceptance: one test-mode Checkout Session, signed reconcile, idempotent replay, and a test-credit debit; zero live charges or live credit mints.

## Open decisions for the owner

1. **Work-order channel (GitHub issues vs task queue).** Recommendation: GitHub issues on the forthcoming business `aifusionone` repo (labels + the WO-1 schema in the issue body), because Steps 2–3 already require branches/PRs and Claude Code works there naturally. Until the repo exists, keep intake on `alfred-inbox` but require the same schema. A D1-only queue without git leaves no PR surface.

2. **Approvers besides the owner.** None are documented. Recommendation: the owner stays the sole approver for production deploys, spending, billing, and mainnet/wallet changes. Alfred may triage and review PRs but is not a substitute approver for those changes.
