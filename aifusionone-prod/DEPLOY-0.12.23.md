# AI Fusion One 0.12.23 — 5:47 PM CT, Mon Nov 23, 2026

Follow-up to 0.12.22 under the owner's "fix everything" order (t729u): onboarding copy, HTML 404s, Stripe nickname-only updates, and MCP Registry listing 0.12.23. No prices, pay-to, or mainnet payment behavior changed. The three catalog stubs were not built. Uploaded via user-Cloudflare `execute` only (never wrangler). Source: `/workspace/aifusionone/prod-source-0.12.23/`.

## Production (`aifusionone` / theaiworldnetwork.com)
- Version string: `0.12.23-mainnet`
- New version id: `efbdadc7-0fb3-4af9-a7b2-1ad753c845de`
- Deployment id: `cacbe264-b788-4988-9d36-749d032f90fb` (created 2026-11-23T23:47:23Z = 5:47 PM CT)
- Etag: `b70c0c6217dd2ba9283158826973165df2fc249d708794a4f92d640a15f7f465`
- Rollback version id: `ff82a89f-1036-491e-ae62-42c68e4e8f62` (`0.12.22-mainnet`, deployed 5:44 PM CT)
- Rollback deployment id: `e54e4c8b-7942-4a57-a461-aa6a768eac46`
- Method: PUT `/workers/scripts/aifusionone/content` only (bindings/secrets unchanged)

## Test (`aifusionone-test`) first
- Version string: `0.12.23-test`
- Version id: `5229b21b-4205-47d3-b722-6a3cc19c24bc`
- Deployment id: `792204ef-b183-4d93-acb1-9f1a3a7cf74b` (created 2026-11-23T23:46:59Z = 5:46 PM CT)
- Test rollback version id: `694b34c7-8faa-4652-a785-b66c1b9f47b9` (`0.12.22-test`)
- Test rollback deployment: `eaa19b97-fcbb-4290-b3d6-1af1ad732617`
- Payments remain off on test. Verified before promoting to prod.

## What changed
- Homepage `#start` and `/docs` now carry the "Connect your AI in two minutes" Claude/ChatGPT copy (MCP URL, trial sentence, 402 explanation, Find the Book link). No tool-count or registry-claim language that would go stale.
- Browser 404s (`Accept: text/html`) return a simple HTML page with links home, docs, Find the Book, and pricing. API clients still get JSON.
- MCP Registry listing `com.theaiworldnetwork/aifusionone` version `0.12.23` is latest/active, published 5:47 PM CT via `mcp-publisher login http` + existing well-known proof. Remote remains `https://theaiworldnetwork.com/mcp`. Latest: https://registry.modelcontextprotocol.io/v0.1/servers/com.theaiworldnetwork%2Faifusionone/versions/latest
- Stripe live price nicknames only (amounts unchanged at $10 / $25 / $100):
  - `price_1Udfys2c1klI115YEgnJmfXu` unit_amount 1000 → "10 USD credit pack (2,000 calls at $0.005)"
  - `price_1Udfyt2c1klI115YFWynhzRI` unit_amount 2500 → "25 USD credit pack (5,000 calls at $0.005)"
  - `price_1Udfyu2c1klI115YvUDoKX6O` unit_amount 10000 → "100 USD credit pack (20,000 calls at $0.005)"

## Verified live after prod deploy
Health `0.12.23-mainnet`, payments mainnet, D1 ok; homepage and docs copy; HTML vs JSON 404; unpaid 402 pay-to and $0.005 amount; MCP 51 tools + CORS; prior 0.12.22 banners and sitemap `/ill` — on both https://theaiworldnetwork.com and https://aifusionone.allaihq.workers.dev.
