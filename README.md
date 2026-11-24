# Claude Code Phase 1 — work-order interface

Dev/test-only shared work orders for Claude Code and Alfred. This does not replace AI Fusion One, alfred-inbox, or any production Worker.

- **Dev URL:** https://workorders-dev.allaihq.workers.dev
- **Schemas:** `schemas/work-order.schema.json`, `schemas/work-order-result.schema.json` (v1.0.0), also served at `/schemas/work-order/v1.json` and `/schemas/work-order-result/v1.json`
- **Write (and read) auth:** `Authorization: Bearer` token at `/home/box/secrets/workorders_dev_token` (mode 600; never print it)
- **Channel:** GitHub issues on the business `aifusionone` repo once it exists. Until then, post the same JSON to this Worker, or put the same JSON in an alfred-inbox message body (do not change the alfred-inbox Worker).

## Endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | no | Version, rules, approver=owner |
| GET | `/schemas/work-order/v1.json` | no | |
| GET | `/schemas/work-order-result/v1.json` | no | |
| POST | `/work-orders` | yes | Create |
| GET | `/work-orders/:id` | yes | Read, includes `latest_result` |
| POST | `/work-orders/:id/result` | yes | Attach a result; may move status to `done`, `blocked`, `in_progress`, or `needs_approval` |
| GET | `/work-orders?status=` | yes | Filter by work-order status |

## Rules (always applied)

1. The owner is the only approver for production deploys, spending, billing, and mainnet changes.
2. Credentials are referenced by name or path only.
3. Every code change lands as a branch plus a pull request.
4. This interface is dev/test only unless the owner explicitly approves otherwise.

Pasted secret values are rejected. `approval_needed_for` cannot be set with `approval_needed: false`.

## Local repo

Branch: `phase1/work-order-interface`. Do not push and do not create the GitHub repo yet (queued after the Mon Nov 23, 10:18 PM CT reset). Issue and PR templates are in `.github/`.

## Tests

```bash
node test/test.mjs
```

Runs against the live dev Worker. Uses the token file; never prints it.

## Deploy

Use `scripts/deploy.mjs` to generate a Cloudflare `execute` payload, then run it with the `user-Cloudflare` `execute` tool (`$file:…`). Never wrangler. Creates or reuses only the `workorders-dev` D1 database and the `workorders-dev` Worker.
