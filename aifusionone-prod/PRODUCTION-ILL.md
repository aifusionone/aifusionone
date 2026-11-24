# Production ILL rollout (0.12.13-mainnet)

Paid interlibrary loan tools on production AI Fusion One (Worker `aifusionone`, origins https://theaiworldnetwork.com and https://aifusionone.allaihq.workers.dev). Rolled out after the owner's explicit approval at 9:55 PM CT Nov 22, 2026: "Yes, put the interlibrary loan API live as a paid tool."

This directory is a snapshot of the production-integrated files (not the full staged tree). The live source of truth remains `/workspace/aifusionone/staged/0.12.12-v2/`. Generated execute payloads are not in git; they are on disk at that staged path and in `/tmp`.

## Prices (x402 USDC on Base, existing payment flow)

| Tool / route | Price | Atomic amount |
|---|---|---|
| `ill_search` POST `/v1/ill/search` | $0.05 | 50000 |
| `ill_availability` POST `/v1/ill/availability` | $0.05 | 50000 |
| `ill_request_packet` POST `/v1/ill/request-packet` | $0.10 | 100000 |

Search and availability match the existing basic lookup tier. Request-packet is one tier up (same as basic_verification) because it can enrich plus format. GET `/v1/ill` (info/discovery) is free. Other tools' prices, the pay-to address, and payment logic were not changed.

The three tools are listed in `get_pricing`, OpenAPI, and MCP `tools/list`. Packets are never submitted to a library.

## Version and Cloudflare IDs

- App version: `0.12.13-mainnet`
- Production Worker script: `aifusionone`
- New deployment id: `802b13d4-ac21-43f5-a3fa-6c4fd1ef2deb`
- New version id: `4875cabd-43a2-4a84-bcec-c1c9c825b9c5` (100%)
- Immediate rollback target (previous live 0.12.12-mainnet): `926e06d8-e5b2-462b-81f9-edaee9daf007`
- Prior rollback version: `49cd6d47-0690-4d06-99fe-36c102bbf4db`
- Deployed: 10:05 PM CT (America/Chicago), Nov 22, 2026
- Pre-deploy 0.12.12 bundle: `/tmp/deploy-MAINNET.pre-0.12.13.js` and `rollback/deploy-0.12.12-mainnet-MAINNET.js`
- 0.12.13 bundle: `deploy-MAINNET.js` and `rollback/deploy-0.12.13-mainnet-MAINNET.js` (sha256 prefix `6d36472a62683e36`)

The MCP Origin allowlist change (`allowedOrigins: ["*"]`) was **not** included. Mainnet builds strip it to `allowedOrigins: []`. Live `POST /mcp` with `Origin: https://claude.ai` still returns 403 "Origin not allowed".

## Live verification (no real payment)

All checks passed against https://theaiworldnetwork.com (health also checked on the workers.dev alias):

- Health 200, version `0.12.13-mainnet`, `payments_mode` `mainnet`
- Unpaid POST search and availability: 402, amount `50000`, existing pay-to, USDC on Base (`eip155:8453`)
- Unpaid POST request-packet: 402, amount `100000`, same pay-to/asset/network
- GET `/v1/ill/search` is a 402 probe
- GET `/v1/ill` is 200 and free
- `/v1/pricing` and MCP `get_pricing` list the three ILL tools at the prices above; `basic_lookup` still $0.05 and `basic_verification` still $0.10
- MCP `tools/list` (no Origin) has 46 tools including the three ILL tools
- OpenAPI 0.12.13-mainnet includes free GET `/v1/ill` and the three paid POSTs
- Unpaid `basic_lookup` and `basic_verification` still 402 at 50000 and 100000

## Sales page (0.12.14-mainnet)

GET/HEAD `/ill` is live at https://theaiworldnetwork.com/ill after the owner's approval at 10:18 PM CT Nov 22, 2026: "Yes, put the Find the Book page live."

- App version: `0.12.14-mainnet`
- Deployment id: `7146e22e-5b45-45a2-b7ef-15989a1f11f4`
- Version id: `60201d06-0ed1-4119-b8e6-edb708b41291` (100%)
- Rollback target: `4875cabd-43a2-4a84-bcec-c1c9c825b9c5` (0.12.13-mainnet)
- Deployed: 10:20 PM CT (America/Chicago), Nov 22, 2026
- No price, pay-to, payment-logic, or MCP Origin allowlist changes
- HTML source: `ill-sales.html` / `src/ill-sales.js` (no test preview line)


## 0.12.15-mainnet — MCP Origin allowlist + new homepage

The owner approved in his own words at 8:34 AM CT Mon Nov 23, 2026: "Yes, put the Claude/ChatGPT fix and new homepage live."

- App version: `0.12.15-mainnet`
- Production Worker: `aifusionone`
- Deployment id: `8dc66722-5ff3-4fdc-972d-895ae2049af9`
- Version id: `2748b05f-3642-4b76-883e-3097c3d7377a` (100%)
- Rollback target: `60201d06-0ed1-4119-b8e6-edb708b41291` (0.12.14-mainnet)
- Deployed: 8:35 AM CT (America/Chicago), Nov 23, 2026
- Bundle: `/workspace/aifusionone/staged/0.12.12-v2/deploy-MAINNET.js` and `rollback/deploy-0.12.15-mainnet-MAINNET.js` (sha256 prefix `03f3b42375758f37`)
- Shipped: MCP `allowedOrigins: ["*"]` (claude.ai / chatgpt.com no longer 403); new sales homepage; `/v1/services` and `/v1/pricing` status strings corrected to live. No price, pay-to, payment-logic, or billing changes.

Live checks all passed on https://theaiworldnetwork.com (health also on the workers.dev alias). The three unimplemented stubs still return a 402 stub at $0.25 / $0.50 / $2.00 with no pay-to, same as before (they do not accept payment).
