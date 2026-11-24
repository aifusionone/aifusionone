# AI Fusion One 0.12.21-mainnet — 3:52 PM CT, Mon Nov 23, 2026

Approved by the owner in his own words at 3:43 PM CT: footer Terms/Privacy/Pricing HTML pages, and publish the MCP Registry listing.

## Production
- Version string: `0.12.21-mainnet`
- New version id: `7c9e5d03-b344-4945-a572-b19f8192741b`
- Deployment id: `3cddd8ef-a798-4cf5-8e77-ff41ef6d9d65` (created 2026-11-23T21:52:23Z = 3:52 PM CT)
- Rollback version id (the 100% live version immediately before this upload): `9128f1a0-39f7-4d7c-a883-09447a64279b` (`0.12.20-mainnet`, deployed 11:30 AM CT)
- Older id named in the brief: `7623ee61-745f-4a48-ad2b-71968f09a08d` (`0.12.19-mainnet`, 11:18 AM CT). Do not use this as the first rollback of 0.12.21; it would also undo 0.12.20.
- Uploaded via user-Cloudflare `execute` PUT `/workers/scripts/aifusionone/content` only (bindings/secrets unchanged). Never wrangler.
- Source was pulled from live 0.12.20 and patched; kept at `/workspace/aifusionone/prod-source-0.12.21/`.

## What changed
- `Accept: text/html` on `/v1/terms`, `/v1/privacy`, `/v1/pricing` now returns a readable HTML page. Default, `*/*`, and `Accept: application/json` still return the same JSON.
- Privacy retention text was already in effect on 0.12.20 (no "DRAFT" line in that source) and was left unchanged.
- `/.well-known/mcp-registry-auth` was already live on 0.12.20 (HTTP domain proof). Unchanged.

## Test first
- `https://aifusionone-test.allaihq.workers.dev` — `0.12.21-test`
- Version id: `dd2597c6-2240-4b87-afb4-cba8d4896425`
- Deployment: `da17a14c-9449-4bec-a780-76d5a06a88ff`
- Test rollback: `8838833c-9647-4eb1-a662-48091292aa9e` (`0.12.16-test`)
- Payments remain off on test.

## MCP Registry
- Namespace: `com.theaiworldnetwork/aifusionone` version `0.12.21` (latest, active)
- Published 3:53 PM CT via `mcp-publisher login http` + HTTP well-known proof (no DNS change, no spending)
- Latest: https://registry.modelcontextprotocol.io/v0.1/servers/com.theaiworldnetwork%2Faifusionone/versions/latest
- This version: https://registry.modelcontextprotocol.io/v0.1/servers/com.theaiworldnetwork%2Faifusionone/versions/0.12.21
- Remote: `https://theaiworldnetwork.com/mcp`
- Description: "Pay-per-call tools for AI agents. Live x402 APIs paid in USDC on Base."
