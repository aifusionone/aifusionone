#!/usr/bin/env node
// Live tests against workorders-dev. Reads the token from the secrets file and never prints it.
import { readFileSync } from "node:fs";
import { Ajv2020 } from "/workspace/aifusionone/factory/node_modules/ajv/dist/2020.js";
import addFormats from "/workspace/aifusionone/factory/node_modules/ajv-formats/dist/index.js";

const BASE = process.env.WORKORDERS_URL || "https://workorders-dev.allaihq.workers.dev";
const TOKEN = readFileSync("/home/box/secrets/workorders_dev_token", "utf8").trim();
const woSchema = JSON.parse(readFileSync(new URL("../schemas/work-order.schema.json", import.meta.url), "utf8"));
const resultSchema = JSON.parse(readFileSync(new URL("../schemas/work-order-result.schema.json", import.meta.url), "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(resultSchema);
const validateWo = ajv.compile(woSchema);
const validateResult = ajv.compile(resultSchema);

let passed = 0;
let failed = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) {
    passed++;
    console.log("  ok  " + name);
  } else {
    failed++;
    failures.push({ name, detail });
    console.log("  FAIL " + name + (detail ? " — " + detail : ""));
  }
}

async function req(method, path, { token = TOKEN, body, raw } = {}) {
  const headers = { accept: "application/json" };
  if (token !== null) headers.authorization = "Bearer " + token;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : raw,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const sample = {
  title: "WO-2 isolated aifusionone-test environment",
  goal: "Stand up a test Worker and test D1 without touching mainnet.",
  scope: "Copy of staged/0.12.12-v2 with payments off or testnet-only. No custom domain, live Payment Links, or mainnet keys.",
  inputs: { source: "/workspace/aifusionone/staged/0.12.12-v2/", stripe_key: "/home/box/secrets/stripe_sk_test_aifusionone" },
  acceptance_tests: [
    "GET /v1/health is ok on the test Worker",
    "All 16 offline npm test suites pass against it",
    "Production aifusionone version and CF version id are unchanged",
  ],
  constraints: ["Dev/test only", "No production deploy without owner approval"],
  links: ["https://theaiworldnetwork.com/v1/health"],
  channel: "api",
};

const t0 = Date.now();
console.log("workorders-dev tests  " + BASE);

const health = await req("GET", "/health", { token: null });
ok("GET /health is public and ok", health.status === 200 && health.json?.ok === true && ["1.0.0","1.1.0"].includes(health.json.version) && health.json.environment === "dev/test", String(health.status));
ok("GET /health names the owner as approver", health.json?.approver === "owner");

const schemaWo = await req("GET", "/schemas/work-order/v1.json", { token: null });
ok("GET work-order schema is public", schemaWo.status === 200 && schemaWo.json?.$id?.includes("work-order/v1.json"));

const noTok = await req("POST", "/work-orders", { token: null, body: sample });
ok("POST /work-orders without token is 401", noTok.status === 401);

const badTok = await req("POST", "/work-orders", { token: "not-the-token", body: sample });
ok("POST /work-orders with a bad token is 401", badTok.status === 401);

const created = await req("POST", "/work-orders", { body: sample });
ok("POST /work-orders returns 201", created.status === 201 && created.json?.ok === true, String(created.status));
const wo = created.json?.work_order;
ok("created work order matches schema", wo && validateWo(wo), wo && !validateWo(wo) ? ajv.errorsText(validateWo.errors) : "");
ok("approver is owner and rules are attached", wo?.approver === "owner" && created.json?.rules?.length >= 4);
ok("hard-limit constraints were merged in", wo?.constraints?.some((c) => c.toLowerCase().includes("credentials")) && wo?.constraints?.some((c) => c.toLowerCase().includes("pull request")));
ok("path-only credential reference is accepted", wo?.inputs?.stripe_key?.startsWith("/home/box/secrets/"));

const got = await req("GET", "/work-orders/" + wo.id);
ok("GET /work-orders/:id returns the record", got.status === 200 && got.json?.work_order?.id === wo.id && validateWo(got.json.work_order));

const listed = await req("GET", "/work-orders?status=open");
ok("GET /work-orders?status=open includes the new item", listed.status === 200 && Array.isArray(listed.json?.work_orders) && listed.json.work_orders.some((x) => x.id === wo.id));

const badStatus = await req("GET", "/work-orders?status=nope");
ok("GET /work-orders?status=nope is 400", badStatus.status === 400);

const missing = await req("GET", "/work-orders/wo_0000000000000000");
ok("GET unknown id is 404", missing.status === 404);

const badApprover = await req("POST", "/work-orders", { body: { ...sample, title: "bad approver", approver: "alfred" } });
ok("non-owner approver is rejected", badApprover.status === 400 && badApprover.json?.error?.code === "invalid_approver");

const leaked = await req("POST", "/work-orders", {
  body: { ...sample, title: "leaked key", inputs: { key: "sk_live_" + "A".repeat(24) } },
});
ok("pasted secret values are rejected", leaked.status === 400 && leaked.json?.error?.code === "secrets_not_allowed");


const claimOpen = await req("POST", "/work-orders/" + wo.id + "/claim");
ok("POST /work-orders/:id/claim moves open to in_progress", claimOpen.status === 200 && claimOpen.json?.work_order?.status === "in_progress", String(claimOpen.status));
const claimAgain = await req("POST", "/work-orders/" + wo.id + "/claim");
ok("claiming an in_progress work order is 409", claimAgain.status === 409 && claimAgain.json?.error?.code === "already_claimed");
const claimMissing = await req("POST", "/work-orders/wo_0000000000000000/claim");
ok("claiming an unknown id is 404", claimMissing.status === 404);

const resultBody = {
  status: "completed",
  summary: "Interface is live on workorders-dev. No production deploy, no live charges, no mainnet changes.",
  branch: "phase1/work-order-interface",
  pull_request: null,
  test_evidence: ["test/test.mjs against https://workorders-dev.allaihq.workers.dev"],
  risks: ["The business GitHub repo does not exist yet, so this change is local-only."],
  approval_needed: false,
};
const posted = await req("POST", "/work-orders/" + wo.id + "/result", { body: resultBody });
ok("POST /work-orders/:id/result returns 201", posted.status === 201 && posted.json?.ok === true, String(posted.status));
ok("result matches schema", posted.json?.result && validateResult(posted.json.result), posted.json?.result && !validateResult(posted.json.result) ? ajv.errorsText(validateResult.errors) : "");
ok("completed result without approval marks the work order done", posted.json?.work_order?.status === "done" && posted.json?.result?.approval_needed === false);

const after = await req("GET", "/work-orders/" + wo.id);
ok("GET after result includes latest_result", after.json?.work_order?.latest_result?.id === posted.json?.result?.id && after.json.work_order.status === "done" && validateWo(after.json.work_order));

const listedDone = await req("GET", "/work-orders?status=done");
ok("GET /work-orders?status=done includes it", listedDone.json?.work_orders?.some((x) => x.id === wo.id));

const needs = await req("POST", "/work-orders", { body: { ...sample, title: "Needs owner approval example" } });
const flagged = await req("POST", "/work-orders/" + needs.json.work_order.id + "/result", {
  body: {
    status: "needs_approval",
    summary: "Would touch mainnet billing. Stopped for owner approval.",
    branch: "phase1/work-order-interface",
    pull_request: null,
    test_evidence: [],
    risks: ["This is a fixture; nothing was deployed."],
    approval_needed: true,
    approval_needed_for: ["billing", "mainnet"],
  },
});
ok("result that needs approval moves the work order to needs_approval", flagged.status === 201 && flagged.json?.work_order?.status === "needs_approval" && flagged.json?.result?.approval_needed === true);

const denied = await req("POST", "/work-orders/" + needs.json.work_order.id + "/result", {
  body: {
    status: "completed",
    summary: "Attempting to skip approval while naming a billing category.",
    branch: "phase1/work-order-interface",
    approval_needed: false,
    approval_needed_for: ["billing"],
    test_evidence: [],
    risks: [],
  },
});
ok("approval_needed=false with a billing category is rejected", denied.status === 400 && denied.json?.error?.code === "approval_required");

const unauthGet = await req("GET", "/work-orders/" + wo.id, { token: null });
ok("GET /work-orders/:id without a token is 401", unauthGet.status === 401);

console.log("");
console.log(failed === 0 ? `PASS  ${passed} checks in ${Date.now() - t0}ms` : `FAIL  ${passed} passed, ${failed} failed in ${Date.now() - t0}ms`);
if (failures.length) {
  for (const f of failures) console.log("  - " + f.name + (f.detail ? ": " + f.detail : ""));
  process.exit(1);
}
