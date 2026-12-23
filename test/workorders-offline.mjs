#!/usr/bin/env node
// Offline unit and integration tests for worker/worker.js using an in-memory D1 mock.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker, { VERSION, scanSecrets, ensureRules } from "../worker/worker.js";

const TEST_TOKEN = "test-workorders-offline-token-value";
const TEST_TOKEN_SHA256 = createHash("sha256").update(TEST_TOKEN).digest("hex");

function makeMockD1() {
  const workOrders = new Map();
  const results = [];
  let queryCount = 0;

  return {
    get queryCount() { return queryCount; },
    resetQueryCount() { queryCount = 0; },
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              queryCount++;
              if (sql.startsWith("INSERT INTO work_orders")) {
                const [id, schema_version, title, goal, scope, inputs_json, acceptance_tests_json, constraints_json, status, links_json, channel, created_at, updated_at] = args;
                workOrders.set(id, { id, schema_version, title, goal, scope, inputs_json, acceptance_tests_json, constraints_json, approver: "owner", status, links_json, channel, created_at, updated_at });
                return { success: true };
              }
              if (sql.startsWith("INSERT INTO work_order_results")) {
                const [id, work_order_id, schema_version, status, summary, branch, pull_request, test_evidence_json, risks_json, approval_needed, approval_needed_for_json, created_at] = args;
                results.push({ id, work_order_id, schema_version, status, summary, branch, pull_request, test_evidence_json, risks_json, approval_needed, approval_needed_for_json, created_at });
                return { success: true };
              }
              if (sql.startsWith("UPDATE work_orders SET status = ?")) {
                const [status, updated_at, id] = args;
                const row = workOrders.get(id);
                if (row) { row.status = status; row.updated_at = updated_at; }
                return { success: true };
              }
              throw new Error("Unexpected run SQL: " + sql);
            },
            async first() {
              queryCount++;
              if (sql.includes("FROM work_orders WHERE id = ?")) {
                return workOrders.get(args[0]) || null;
              }
              if (sql.includes("FROM work_order_results WHERE id = ?")) {
                return results.find((r) => r.id === args[0]) || null;
              }
              if (sql.includes("FROM work_order_results WHERE work_order_id = ?")) {
                const matching = results.filter((r) => r.work_order_id === args[0]).sort((a, b) => b.created_at.localeCompare(a.created_at));
                return matching[0] || null;
              }
              if (sql.includes("UPDATE work_orders SET status = 'in_progress'")) {
                const [ts, id] = args;
                const row = workOrders.get(id);
                if (row && row.status === "open") {
                  row.status = "in_progress";
                  row.updated_at = ts;
                  return { ...row };
                }
                return null;
              }
              throw new Error("Unexpected first SQL: " + sql);
            },
            async all() {
              queryCount++;
              if (sql.includes("FROM work_orders WHERE status = ?")) {
                const [status, limit] = args;
                const rows = [...workOrders.values()].filter((r) => r.status === status).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, limit);
                return { results: rows };
              }
              if (sql.includes("FROM work_orders ORDER BY updated_at DESC")) {
                const [limit] = args;
                const rows = [...workOrders.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, limit);
                return { results: rows };
              }
              if (sql.includes("ROW_NUMBER() OVER (PARTITION BY work_order_id")) {
                const ids = new Set(args);
                const latest = new Map();
                for (const r of [...results].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
                  if (ids.has(r.work_order_id) && !latest.has(r.work_order_id)) latest.set(r.work_order_id, r);
                }
                return { results: [...latest.values()] };
              }
              throw new Error("Unexpected all SQL: " + sql);
            },
          };
        },
      };
    },
  };
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log("PASS " + name);
    passed++;
  } catch (e) {
    console.error("FAIL " + name + " — " + (e && e.stack ? e.stack : e));
    failed++;
  }
}

const req = (path, { method = "GET", body, auth = true } = {}) =>
  new Request("https://workorders-dev.example" + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(auth ? { authorization: "Bearer " + TEST_TOKEN } : {}),
    },
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });

const db = makeMockD1();
const env = { DB: db, TOKEN_SHA256: TEST_TOKEN_SHA256 };

await test("GET /health returns version and rules without auth", async () => {
  const res = await worker.fetch(req("/health", { auth: false }), env);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.ok, true);
  assert.equal(j.version, VERSION);
  assert.equal(j.d1, "bound");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

await test("GET /schemas/* serves v1 schemas without auth", async () => {
  const r1 = await worker.fetch(req("/schemas/work-order/v1.json", { auth: false }), env);
  const r2 = await worker.fetch(req("/schemas/work-order-result/v1.json", { auth: false }), env);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal((await r1.json()).title, "WorkOrder");
  assert.equal((await r2.json()).title, "WorkOrderResult");
});

await test("Unauthenticated and wrong-token calls return 401", async () => {
  const r1 = await worker.fetch(req("/work-orders", { auth: false }), env);
  assert.equal(r1.status, 401);
  const r2 = await worker.fetch(new Request("https://workorders-dev.example/work-orders", { headers: { authorization: "Bearer wrong-token" } }), env);
  assert.equal(r2.status, 401);
});

await test("scanSecrets catches Stripe, GitHub PAT, Slack, AWS, private key, and Bearer tokens", async () => {
  assert.equal(scanSecrets({ k: "sk_live_" + "A".repeat(24) }), true);
  assert.equal(scanSecrets({ k: "ghp_" + "a".repeat(36) }), true);
  assert.equal(scanSecrets({ k: "github_pat_" + "a".repeat(30) }), true);
  assert.equal(scanSecrets({ k: "xoxb-1234567890-abcdef" }), true);
  assert.equal(scanSecrets({ k: "AKIA" + "0".repeat(16) }), true);
  assert.equal(scanSecrets({ k: "Bearer " + "x".repeat(30) }), true);
  assert.equal(scanSecrets({ k: "-----BEGIN " + "OPENSSH PRIVATE KEY-----" }), true);
});

await test("scanSecrets allows multiple /home/box/secrets path references", async () => {
  assert.equal(scanSecrets({ a: "/home/box/secrets/stripe_sk_test_aifusionone and /home/box/secrets/workorders_dev_token" }), false);
});

const baseWO = {
  title: "Audit repo",
  goal: "Fix bugs and add tests",
  scope: "All offline code paths",
  acceptance_tests: ["npm test passes"],
  constraints: ["$0 spend"],
};

let createdId = null;
await test("POST /work-orders creates record and appends mandatory rules", async () => {
  const res = await worker.fetch(req("/work-orders", { method: "POST", body: baseWO }), env);
  assert.equal(res.status, 201);
  const j = await res.json();
  assert.equal(j.ok, true);
  assert.match(j.work_order.id, /^wo_[a-f0-9]{16}$/);
  assert.equal(j.work_order.approver, "owner");
  assert.equal(j.work_order.constraints.length, 5);
  assert.equal(ensureRules(j.work_order.constraints).length, 5);
  createdId = j.work_order.id;
});

await test("POST /work-orders rejects constraints overflow (>30 after mandatory rules)", async () => {
  const tooMany = Array.from({ length: 28 }, (_, i) => "custom constraint " + i);
  const res = await worker.fetch(req("/work-orders", { method: "POST", body: { ...baseWO, constraints: tooMany } }), env);
  assert.equal(res.status, 400);
  const j = await res.json();
  assert.equal(j.error.code, "invalid_constraints");
});

await test("POST /work-orders rejects oversized body with 413", async () => {
  const res = await worker.fetch(req("/work-orders", { method: "POST", body: JSON.stringify({ ...baseWO, scope: "x".repeat(70000) }) }), env);
  assert.equal(res.status, 413);
  const j = await res.json();
  assert.equal(j.error.code, "payload_too_large");
});

await test("POST /work-orders/:id/claim enforces single claim", async () => {
  const r1 = await worker.fetch(req(`/work-orders/${createdId}/claim`, { method: "POST" }), env);
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).work_order.status, "in_progress");

  const r2 = await worker.fetch(req(`/work-orders/${createdId}/claim`, { method: "POST" }), env);
  assert.equal(r2.status, 409);
  assert.equal((await r2.json()).error.code, "already_claimed");
});

await test("POST /work-orders/:id/result enforces owner approval flag and updates status", async () => {
  const bad = await worker.fetch(req(`/work-orders/${createdId}/result`, {
    method: "POST",
    body: { status: "completed", summary: "Done", approval_needed: false, approval_needed_for: ["production_deploy"] },
  }), env);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "approval_required");

  const good = await worker.fetch(req(`/work-orders/${createdId}/result`, {
    method: "POST",
    body: { status: "completed", summary: "All checks green", branch: "audit-upgrade-1223", test_evidence: ["npm test"] },
  }), env);
  assert.equal(good.status, 201);
  const j = await good.json();
  assert.equal(j.work_order.status, "done");
  assert.equal(j.work_order.latest_result.branch, "audit-upgrade-1223");
});

await test("GET /work-orders avoids N+1 queries (batches latest results in 2 total queries)", async () => {
  // Create 3 more work orders so we have 4 total
  for (let i = 0; i < 3; i++) {
    await worker.fetch(req("/work-orders", { method: "POST", body: { ...baseWO, title: "Batch WO " + i } }), env);
  }
  db.resetQueryCount();
  const res = await worker.fetch(req("/work-orders?limit=10"), env);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.work_orders.length, 4);
  assert.equal(db.queryCount, 2, `expected 2 batched queries, got ${db.queryCount}`);
});

await test("GET /work-orders rejects invalid limit and unknown status", async () => {
  const r1 = await worker.fetch(req("/work-orders?limit=999"), env);
  assert.equal(r1.status, 400);
  const r2 = await worker.fetch(req("/work-orders?status=bogus"), env);
  assert.equal(r2.status, 400);
});

await test("Unexpected D1 failure returns structured JSON 500", async () => {
  const brokenEnv = {
    TOKEN_SHA256: TEST_TOKEN_SHA256,
    DB: { prepare() { throw new Error("boom"); } },
  };
  const res = await worker.fetch(req("/work-orders"), brokenEnv);
  assert.equal(res.status, 500);
  const j = await res.json();
  assert.equal(j.error.code, "internal_error");
});

console.log(`\nWORKORDERS OFFLINE RESULTS: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
