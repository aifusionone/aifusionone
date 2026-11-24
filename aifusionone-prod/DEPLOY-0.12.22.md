# AI Fusion One 0.12.22 — 5:44 PM CT, Mon Nov 23, 2026

Bug-fix release after the owner's 5:34 PM CT order (t729u): audit AI Fusion One and fix everything. No prices, pay-to, or mainnet payment behavior changed. Uploaded via user-Cloudflare `execute` only (never wrangler). Source: `/workspace/aifusionone/prod-source-0.12.22/`.

## Production (`aifusionone` / theaiworldnetwork.com)
- Version string: `0.12.22-mainnet`
- New version id: `ff82a89f-1036-491e-ae62-42c68e4e8f62`
- Deployment id: `e54e4c8b-7942-4a57-a461-aa6a768eac46` (created 2026-11-23T23:44:27Z = 5:44 PM CT)
- Etag: `6efc5e87ea531c6ba963a6ba3a64212460a32475e550d3ba6536a21dacfff0a8`
- Rollback version id: `7c9e5d03-b344-4945-a572-b19f8192741b` (`0.12.21-mainnet`, deployed 3:52 PM CT)
- Rollback deployment id: `3cddd8ef-a798-4cf5-8e77-ff41ef6d9d65`
- Method: PUT `/workers/scripts/aifusionone/content` only (bindings/secrets unchanged)

## Test (`aifusionone-test`) first
- Version string: `0.12.22-test`
- Version id: `694b34c7-8faa-4652-a785-b66c1b9f47b9`
- Deployment id: `eaa19b97-fcbb-4290-b3d6-1af1ad732617` (created 2026-11-23T23:43:47Z = 5:43 PM CT)
- Test rollback version id: `dd2597c6-2240-4b87-afb4-cba8d4896425` (`0.12.21-test`)
- Test rollback deployment: `da17a14c-9449-4bec-a780-76d5a06a88ff`
- Payments remain off on test. Verified before promoting to prod.

## What changed
- Sitemap now includes `/ill` (Find the Book was a public HTML page missing from the sitemap).
- `/docs?credits=success` and `/docs?credits=cancel` now show a confirmation or canceled banner. Live Stripe payment links already redirect here after checkout; the page previously ignored the query and showed only the ordinary quickstart.
- `/pricing`, `/terms`, `/privacy`, and `/health` now 301 to `/v1/pricing`, `/v1/terms`, `/v1/privacy`, and `/v1/health`.
- Pricing HTML labels the three unbuilt stubs as "not implemented" instead of "live". JSON list prices and `enabled` flags are unchanged.
- Credit-pack `max_calls_at_lowest_price` now uses the real cheapest live price of $0.005 (2,000 / 5,000 / 20,000 calls). Pack prices are still $10 / $25 / $100, 1 USD paid = 1 USD credit.
- Canonical links and meta descriptions added on `/docs`, `/docs/try`, `/status`, `/performance`, and the legal HTML pages.

## Verified live after prod deploy
Homepage, /ill, docs banners, sitemap, redirects, packs, pricing, unpaid 402 (pay-to `0x117B9c82E4c51a59E06e23683423Af3Ad746Cf6C`, $0.005 = 5000 atomic), MCP tools/list (51 tools, CORS `*` for claude.ai), health `0.12.22-mainnet` / payments mainnet / D1 ok — on both https://theaiworldnetwork.com and https://aifusionone.allaihq.workers.dev.
