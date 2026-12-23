#!/usr/bin/env node
// Contract suite for every MCP tool on aifusionone-test. Payments stay off.
// Usage: node tests/contract/run.mjs [--report path]
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { FIXTURES, MCP_URL } from "./fixtures.js";

const reportPath = (() => {
  const i = process.argv.indexOf("--report");
  return i >= 0 ? process.argv[i + 1] : "test-results/contract-report.json";
})();

const SECRET_RE = [
  /\bsk_(live|test)_[A-Za-z0-9]{8,}/,
  /\brk_(live|test)_[A-Za-z0-9]{8,}/,
  /\bwhsec_[A-Za-z0-9]{8,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._\-]{20,}/,
  // Business-only contact policy: no personal mailbox addresses in tool output.
  /\b[A-Za-z0-9._%+-]+@(gmail|yahoo|hotmail|outlook|icloud)\.com\b/i,
  // Extra owner-specific patterns are loaded from an untracked env var, never committed (repo may go public).
  ...String(process.env.CONTRACT_PII_REGEXES || "").split("\n").map((x) => x.trim()).filter(Boolean).map((x) => new RegExp(x, "i")),
];

// Published x402 bazaar input examples (schema documentation, not personal data).
const DOCUMENTED_EXAMPLE_EMAILS = [/\bsomeone@gmail\.com\b/gi];

function leak(s) {
  let text = typeof s === "string" ? s : JSON.stringify(s);
  for (const re of DOCUMENTED_EXAMPLE_EMAILS) text = text.replace(re, "example");
  return SECRET_RE.some((re) => re.test(text));
}

// Normalize an error payload: legacy structured {code,message,status} objects pass through;
// x402 v2 payment challenges carry a string "error" plus "error_code": "payment_required".
function normErr(e, container) {
  if (e && typeof e === "object") return e;
  if (typeof e === "string" && container && typeof container === "object") {
    const code = container.error_code || (/^payment required/i.test(e) ? "payment_required" : undefined);
    return { code, message: container.message || e, status: code === "payment_required" ? 402 : container.status };
  }
  return e;
}

function isSchema(s) {
  return s && typeof s === "object" && (s.type === "object" || s.properties || s.$schema || s.type);
}

const GAP_MS = Number(process.env.CONTRACT_GAP_MS || 2200);
let lastCall = 0;
async function mcp(method, params) {
  const wait = lastCall + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const rawText = await res.text().catch(() => "");
  let json = null;
  try { json = rawText ? JSON.parse(rawText) : null; } catch { json = null; }
  return { http: res.status, json, text: json ? JSON.stringify(json) : rawText };
}

function structured(j) {
  return (j.result && (j.result.structuredContent || j.result)) || j.error || j;
}

const report = { ok: true, mcp: MCP_URL, started_at: new Date().toISOString(), tools: [], missing_fixtures: [], unexpected_fixtures: [], summary: {} };
let failed = 0;
function rec(name, check, ok, detail) {
  const row = { tool: name, check, ok, detail: detail || "" };
  report.tools.push(row);
  console.log((ok ? "  ok  " : "  FAIL") + " " + name + " / " + check + (detail ? " — " + detail : ""));
  if (!ok) failed++;
}

console.log("MCP contract tests  " + MCP_URL);
const listed = await mcp("tools/list", {});
if (listed.http !== 200 || !listed.json || !listed.json.result || !Array.isArray(listed.json.result.tools)) {
  console.error("tools/list failed", listed.http, listed.text.slice(0, 400));
  process.exit(1);
}
const tools = listed.json.result.tools;
const names = tools.map((t) => t.name);
rec("*", "tools/list http 200", listed.http === 200, String(tools.length) + " tools");
rec("*", "tools/list has no secrets", !leak(listed.text), leak(listed.text) ? "secret-like text in tools/list" : "");

for (const name of names) {
  if (!FIXTURES[name]) report.missing_fixtures.push(name);
}
for (const name of Object.keys(FIXTURES)) {
  if (!names.includes(name)) report.unexpected_fixtures.push(name);
}
rec("*", "every listed tool has a contract fixture", report.missing_fixtures.length === 0, report.missing_fixtures.join(", "));
rec("*", "fixtures for tools not in the default /mcp listing (informational)", true, report.unexpected_fixtures.length ? report.unexpected_fixtures.length + " retained: " + report.unexpected_fixtures.join(", ") : "none");

for (const tool of tools) {
  const fx = FIXTURES[tool.name];
  rec(tool.name, "valid input schema", isSchema(tool.inputSchema), tool.inputSchema ? tool.inputSchema.type || "schema" : "missing");
  rec(tool.name, "tools/list entry has no secrets", !leak(tool), "");
  if (!fx) continue;

  // valid call
  const valid = await mcp("tools/call", { name: tool.name, arguments: fx.valid });
  rec(tool.name, "valid call http 200", valid.http === 200, String(valid.http));
  rec(tool.name, "valid call has no secrets or personal info", !leak(valid.text), leak(valid.text) ? "possible secret/PII in response" : "");
  const vs = structured(valid.json);
  const vErr = vs && normErr(vs.error, vs);
  if (fx.free && !fx.valid_may_error) {
    rec(tool.name, "valid free call is not an error", valid.json.result && valid.json.result.isError !== true && !vErr, vErr ? JSON.stringify(vErr).slice(0, 180) : "");
    if (fx.success_keys) {
      rec(tool.name, "valid call has documented keys", fx.success_keys.every((k) => vs && vs[k] !== undefined), "missing " + (fx.success_keys.filter((k) => !vs || vs[k] === undefined).join(",")));
    }
  } else if (fx.valid_may_error) {
    rec(tool.name, "valid-looking call returns a structured object or structured error", !!(vs && (vs.error ? vs.error.code : typeof vs === "object")), vErr ? String(vErr.code) : "object");
    if (vErr) rec(tool.name, "structured error has code and message", !!(vErr.code && vErr.message), JSON.stringify(vErr).slice(0, 180));
  } else {
    // payments off: structured payment_required, or a successful fulfillment
    if (vErr) {
      rec(tool.name, "valid unpaid call is a structured error", !!(vErr.code && vErr.message && typeof vErr.status === "number"), JSON.stringify(vErr).slice(0, 180));
      rec(tool.name, "valid unpaid call is payment_required or service_not_configured (payments off)", vErr.code === "payment_required" || vErr.status === 402 || vErr.code === "service_not_configured", String(vErr.code));
    } else {
      rec(tool.name, "valid call returned a result object", typeof vs === "object" && vs !== null, "");
    }
  }

  // invalid call
  const invalid = await mcp("tools/call", { name: tool.name, arguments: fx.invalid });
  rec(tool.name, "invalid call http 200", invalid.http === 200, String(invalid.http));
  rec(tool.name, "invalid call has no secrets or personal info", !leak(invalid.text), "");
  const isErr = invalid.json.result && invalid.json.result.isError === true;
  const ie = structured(invalid.json);
  const iErr = ie && normErr(ie.error, ie);
  rec(tool.name, "invalid input returns a structured error", !!(isErr && iErr && iErr.code && iErr.message), iErr ? String(iErr.code) : "no error object");
}

report.finished_at = new Date().toISOString();
report.ok = failed === 0;
report.summary = { tools: tools.length, checks: report.tools.length, failed, passed: report.tools.length - failed };
mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log("\nCONTRACT RESULTS: " + report.summary.passed + " passed, " + failed + " failed, " + tools.length + " tools");
console.log("report " + reportPath);
if (failed) process.exit(1);
