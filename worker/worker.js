// workorders-dev v1.0.0 — shared work-order interface (DEV/TEST ONLY).
// Do not bind this Worker to a production domain or to AIF / alfred-inbox / Stripe.
export const VERSION = "1.1.0";
export const SCHEMA_VERSION = "1.0.0";

const WO_STATUSES = ["draft", "open", "in_progress", "needs_approval", "approved", "blocked", "done", "cancelled"];
const RESULT_STATUSES = ["completed", "failed", "blocked", "needs_approval", "partial"];
const CHANNELS = ["github_issue", "alfred_inbox", "api"];
const APPROVAL_FOR = ["production_deploy", "spend", "billing", "mainnet", "other"];
const RULES = [
  "The owner is the only approver for production deploys, spending, billing, and mainnet changes.",
  "Credentials are referenced by name or path only; never paste secret values.",
  "Every code change lands as a branch plus a pull request.",
  "This interface is dev/test only unless the owner explicitly approves otherwise.",
];
const SECRET_RE = /\b(sk_live_|sk_test_|rk_live_|rk_test_|whsec_)[A-Za-z0-9]{16,}\b|BEGIN (?:OPENSSH |RSA |EC |ENCRYPTED )?PRIVATE KEY|\bAKIA[0-9A-Z]{16}\b/;
const PATH_OK_RE = /\/home\/box\/secrets\/[A-Za-z0-9_.-]+/;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
};
const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cache-control": "no-store",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...SECURITY },
  });
}
function error(status, code, message) {
  return json({ ok: false, error: { code, message } }, status);
}
function newId(prefix) {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return prefix + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function nowIso() {
  return new Date().toISOString();
}
async function sha256hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
async function authorized(request, env) {
  const hdr = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(\S+)$/i.exec(hdr);
  if (!m || !env.TOKEN_SHA256) return false;
  const got = await sha256hex(m[1]);
  return timingSafeEq(got, String(env.TOKEN_SHA256).toLowerCase());
}
function scanSecrets(value) {
  const hits = [];
  const walk = (v) => {
    if (typeof v === "string") {
      const stripped = v.replace(PATH_OK_RE, "");
      if (SECRET_RE.test(stripped)) hits.push("credential_value");
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return hits.length > 0;
}
function str(v, max) {
  return typeof v === "string" && v.trim().length > 0 && v.length <= max ? v.trim() : null;
}
function strList(v, maxItems, maxLen, minItems = 0) {
  if (!Array.isArray(v)) return null;
  if (v.length < minItems || v.length > maxItems) return null;
  const out = [];
  for (const item of v) {
    if (typeof item !== "string" || !item.trim() || item.length > maxLen) return null;
    out.push(item.trim());
  }
  return out;
}
function ensureRules(constraints) {
  const have = new Set(constraints.map((c) => c.toLowerCase()));
  const missing = RULES.filter((r) => ![...have].some((h) => h.includes(r.slice(0, 24).toLowerCase())));
  return [...constraints, ...missing];
}
function detectApprovalFor(obj) {
  // Explicit field only. Do not infer from prose (e.g. "no production deploy").
  const listed = Array.isArray(obj.approval_needed_for) ? obj.approval_needed_for : [];
  return [...new Set(listed.filter((x) => APPROVAL_FOR.includes(x)))];
}
function rowToWorkOrder(row, result) {
  return {
    id: row.id,
    schema_version: row.schema_version,
    title: row.title,
    goal: row.goal,
    scope: row.scope,
    inputs: JSON.parse(row.inputs_json),
    acceptance_tests: JSON.parse(row.acceptance_tests_json),
    constraints: JSON.parse(row.constraints_json),
    approver: row.approver,
    status: row.status,
    links: JSON.parse(row.links_json),
    channel: row.channel,
    created_at: row.created_at,
    updated_at: row.updated_at,
    latest_result: result || null,
  };
}
function rowToResult(row) {
  return {
    id: row.id,
    work_order_id: row.work_order_id,
    schema_version: row.schema_version,
    status: row.status,
    summary: row.summary,
    branch: row.branch,
    pull_request: row.pull_request,
    test_evidence: JSON.parse(row.test_evidence_json),
    risks: JSON.parse(row.risks_json),
    approval_needed: !!row.approval_needed,
    approval_needed_for: JSON.parse(row.approval_needed_for_json),
    created_at: row.created_at,
  };
}
async function latestResult(env, woId) {
  const r = await env.DB.prepare(
    "SELECT * FROM work_order_results WHERE work_order_id = ? ORDER BY created_at DESC LIMIT 1"
  ).bind(woId).first();
  return r ? rowToResult(r) : null;
}

async function createWorkOrder(env, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: [400, "invalid_body", "JSON object required"] };
  if (scanSecrets(body)) return { error: [400, "secrets_not_allowed", "Credentials must be referenced by name or path only"] };
  if (body.approver != null && body.approver !== "owner") return { error: [400, "invalid_approver", "approver must be 'owner'"] };
  const title = str(body.title, 200);
  const goal = str(body.goal, 2000);
  const scope = str(body.scope, 4000);
  if (!title || !goal || !scope) return { error: [400, "invalid_fields", "title, goal, and scope are required"] };
  const acceptance = strList(body.acceptance_tests, 20, 500, 1);
  if (!acceptance) return { error: [400, "invalid_acceptance_tests", "acceptance_tests must be a non-empty string array"] };
  let constraints = strList(body.constraints ?? [], 30, 400, 0);
  if (!constraints) return { error: [400, "invalid_constraints", "constraints must be a string array"] };
  constraints = ensureRules(constraints);
  const inputs = body.inputs == null ? {} : body.inputs;
  if (typeof inputs !== "object" || Array.isArray(inputs)) return { error: [400, "invalid_inputs", "inputs must be an object"] };
  const links = body.links == null ? [] : strList(body.links, 20, 500, 0);
  if (!links) return { error: [400, "invalid_links", "links must be a string array"] };
  const status = body.status == null ? "open" : body.status;
  if (!WO_STATUSES.includes(status)) return { error: [400, "invalid_status", "unknown status"] };
  const channel = body.channel == null ? "api" : body.channel;
  if (!CHANNELS.includes(channel)) return { error: [400, "invalid_channel", "channel must be github_issue, alfred_inbox, or api"] };
  const id = newId("wo_");
  const ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO work_orders (id, schema_version, title, goal, scope, inputs_json, acceptance_tests_json, constraints_json, approver, status, links_json, channel, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?)`
  ).bind(id, SCHEMA_VERSION, title, goal, scope, JSON.stringify(inputs), JSON.stringify(acceptance), JSON.stringify(constraints), status, JSON.stringify(links), channel, ts, ts).run();
  const row = await env.DB.prepare("SELECT * FROM work_orders WHERE id = ?").bind(id).first();
  return { work_order: rowToWorkOrder(row, null) };
}

async function postResult(env, woId, body) {
  if (!/^wo_[a-f0-9]{16}$/.test(woId)) return { error: [400, "invalid_id", "malformed work-order id"] };
  const wo = await env.DB.prepare("SELECT * FROM work_orders WHERE id = ?").bind(woId).first();
  if (!wo) return { error: [404, "not_found", "work order not found"] };
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: [400, "invalid_body", "JSON object required"] };
  if (scanSecrets(body)) return { error: [400, "secrets_not_allowed", "Credentials must be referenced by name or path only"] };
  if (!RESULT_STATUSES.includes(body.status)) return { error: [400, "invalid_status", "unknown result status"] };
  const summary = str(body.summary, 4000);
  if (!summary) return { error: [400, "invalid_summary", "summary is required"] };
  const branch = body.branch == null || body.branch === "" ? null : str(body.branch, 200);
  if (body.branch != null && body.branch !== "" && !branch) return { error: [400, "invalid_branch", "branch is too long"] };
  const pull_request = body.pull_request == null || body.pull_request === "" ? null : str(body.pull_request, 500);
  if (body.pull_request != null && body.pull_request !== "" && !pull_request) return { error: [400, "invalid_pull_request", "pull_request is too long"] };
  const test_evidence = body.test_evidence == null ? [] : strList(body.test_evidence, 30, 500, 0);
  if (!test_evidence) return { error: [400, "invalid_test_evidence", "test_evidence must be a string array"] };
  const risks = body.risks == null ? [] : strList(body.risks, 20, 500, 0);
  if (!risks) return { error: [400, "invalid_risks", "risks must be a string array"] };
  let neededFor = body.approval_needed_for == null ? [] : body.approval_needed_for;
  if (!Array.isArray(neededFor) || neededFor.some((x) => !APPROVAL_FOR.includes(x))) {
    return { error: [400, "invalid_approval_needed_for", "approval_needed_for must be a known category array"] };
  }
  neededFor = [...new Set([...neededFor, ...detectApprovalFor(body)])];
  let approval_needed = body.approval_needed === true || neededFor.length > 0 || body.status === "needs_approval";
  if (neededFor.length && body.approval_needed === false) {
    return { error: [400, "approval_required", "production, spend, billing, or mainnet work requires owner approval"] };
  }
  const id = newId("wor_");
  const ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO work_order_results (id, work_order_id, schema_version, status, summary, branch, pull_request, test_evidence_json, risks_json, approval_needed, approval_needed_for_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, woId, SCHEMA_VERSION, body.status, summary, branch, pull_request, JSON.stringify(test_evidence), JSON.stringify(risks), approval_needed ? 1 : 0, JSON.stringify(neededFor), ts).run();
  let newStatus = wo.status;
  if (approval_needed || body.status === "needs_approval") newStatus = "needs_approval";
  else if (body.status === "completed") newStatus = "done";
  else if (body.status === "failed" || body.status === "blocked") newStatus = "blocked";
  else if (body.status === "partial") newStatus = "in_progress";
  await env.DB.prepare("UPDATE work_orders SET status = ?, updated_at = ? WHERE id = ?").bind(newStatus, ts, woId).run();
  const row = await env.DB.prepare("SELECT * FROM work_order_results WHERE id = ?").bind(id).first();
  const wo2 = await env.DB.prepare("SELECT * FROM work_orders WHERE id = ?").bind(woId).first();
  return { result: rowToResult(row), work_order: rowToWorkOrder(wo2, rowToResult(row)) };
}


async function claimWorkOrder(env, woId) {
  if (!/^wo_[a-f0-9]{16}$/.test(woId)) return { error: [400, "invalid_id", "malformed work-order id"] };
  const ts = nowIso();
  const row = await env.DB.prepare(
    "UPDATE work_orders SET status = 'in_progress', updated_at = ? WHERE id = ? AND status = 'open' RETURNING *"
  ).bind(ts, woId).first();
  if (row) return { work_order: rowToWorkOrder(row, await latestResult(env, woId)) };
  const existing = await env.DB.prepare("SELECT * FROM work_orders WHERE id = ?").bind(woId).first();
  if (!existing) return { error: [404, "not_found", "work order not found"] };
  if (existing.status === "in_progress") {
    return { error: [409, "already_claimed", "work order is already in progress"] };
  }
  return { error: [409, "not_claimable", "only open work orders can be claimed; status is " + existing.status] };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, ...SECURITY } });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && path === "/health") {
      return json({
        ok: true,
        service: "workorders-dev",
        version: VERSION,
        schema_version: SCHEMA_VERSION,
        environment: "dev/test",
        rules: RULES,
        approver: "owner",
        d1: env.DB ? "bound" : "missing",
      });
    }
    if (request.method === "GET" && path === "/schemas/work-order/v1.json") {
      return json(WORK_ORDER_SCHEMA);
    }
    if (request.method === "GET" && path === "/schemas/work-order-result/v1.json") {
      return json(RESULT_SCHEMA);
    }

    if (!(await authorized(request, env))) return error(401, "unauthorized", "Bearer token required");
    if (!env.DB) return error(500, "misconfigured", "D1 binding missing");

    if (request.method === "POST" && path === "/work-orders") {
      let body;
      try { body = await request.json(); } catch { return error(400, "invalid_json", "JSON body required"); }
      const out = await createWorkOrder(env, body);
      if (out.error) return error(...out.error);
      return json({ ok: true, work_order: out.work_order, rules: RULES }, 201);
    }

    const one = /^\/work-orders\/(wo_[a-f0-9]{16})$/.exec(path);
    if (one && request.method === "GET") {
      const row = await env.DB.prepare("SELECT * FROM work_orders WHERE id = ?").bind(one[1]).first();
      if (!row) return error(404, "not_found", "work order not found");
      const latest = await latestResult(env, one[1]);
      return json({ ok: true, work_order: rowToWorkOrder(row, latest), rules: RULES });
    }

    const resPath = /^\/work-orders\/(wo_[a-f0-9]{16})\/result$/.exec(path);
    if (resPath && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return error(400, "invalid_json", "JSON body required"); }
      const out = await postResult(env, resPath[1], body);
      if (out.error) return error(...out.error);
      return json({ ok: true, result: out.result, work_order: out.work_order, rules: RULES }, 201);
    }


    const claimPath = /^\/work-orders\/(wo_[a-f0-9]{16})\/claim$/.exec(path);
    if (claimPath && request.method === "POST") {
      const out = await claimWorkOrder(env, claimPath[1]);
      if (out.error) return error(...out.error);
      return json({ ok: true, work_order: out.work_order, rules: RULES });
    }

    if (request.method === "GET" && path === "/work-orders") {
      const status = url.searchParams.get("status");
      if (status && !WO_STATUSES.includes(status)) return error(400, "invalid_status", "unknown status");
      const q = status
        ? env.DB.prepare("SELECT * FROM work_orders WHERE status = ? ORDER BY updated_at DESC LIMIT 100").bind(status)
        : env.DB.prepare("SELECT * FROM work_orders ORDER BY updated_at DESC LIMIT 100");
      const { results } = await q.all();
      const items = [];
      for (const row of results || []) items.push(rowToWorkOrder(row, await latestResult(env, row.id)));
      return json({ ok: true, work_orders: items, rules: RULES });
    }

    return error(404, "not_found", "unknown route");
  },
};

// Minimal schema copies served from the Worker so clients can fetch them without the repo.
const WORK_ORDER_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://workorders-dev.allaihq.workers.dev/schemas/work-order/v1.json",
  title: "WorkOrder",
  type: "object",
  additionalProperties: false,
  required: ["id", "schema_version", "title", "goal", "scope", "inputs", "acceptance_tests", "constraints", "approver", "status", "links", "created_at", "updated_at"],
  properties: {
    id: { type: "string", pattern: "^wo_[a-f0-9]{16}$" },
    schema_version: { type: "string", const: "1.0.0" },
    title: { type: "string", minLength: 1, maxLength: 200 },
    goal: { type: "string", minLength: 1, maxLength: 2000 },
    scope: { type: "string", minLength: 1, maxLength: 4000 },
    inputs: { type: "object" },
    acceptance_tests: { type: "array", minItems: 1, maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    constraints: { type: "array", minItems: 1, maxItems: 30, items: { type: "string", minLength: 1, maxLength: 400 } },
    approver: { type: "string", const: "owner" },
    status: { type: "string", enum: WO_STATUSES },
    links: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    channel: { type: "string", enum: CHANNELS },
    created_at: { type: "string", format: "date-time" },
    updated_at: { type: "string", format: "date-time" },
    latest_result: { type: ["object", "null"] },
  },
};
const RESULT_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://workorders-dev.allaihq.workers.dev/schemas/work-order-result/v1.json",
  title: "WorkOrderResult",
  type: "object",
  additionalProperties: false,
  required: ["id", "work_order_id", "schema_version", "status", "summary", "branch", "pull_request", "test_evidence", "risks", "approval_needed", "created_at"],
  properties: {
    id: { type: "string", pattern: "^wor_[a-f0-9]{16}$" },
    work_order_id: { type: "string", pattern: "^wo_[a-f0-9]{16}$" },
    schema_version: { type: "string", const: "1.0.0" },
    status: { type: "string", enum: RESULT_STATUSES },
    summary: { type: "string", minLength: 1, maxLength: 4000 },
    branch: { type: ["string", "null"], maxLength: 200 },
    pull_request: { type: ["string", "null"], maxLength: 500 },
    test_evidence: { type: "array", maxItems: 30, items: { type: "string", minLength: 1, maxLength: 500 } },
    risks: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    approval_needed: { type: "boolean" },
    approval_needed_for: { type: "array", items: { type: "string", enum: APPROVAL_FOR } },
    created_at: { type: "string", format: "date-time" },
  },
};
