#!/usr/bin/env node
// Live smoke against aifusionone-test only. Never targets production.
import { readFileSync } from "node:fs";

const BASE = process.env.AFO_TEST_URL || "https://aifusionone-test.allaihq.workers.dev";
const PROD = "https://theaiworldnetwork.com";
const TOKEN = readFileSync("/home/box/secrets/aifusionone_test_token", "utf8").trim();

let passed = 0, failed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { passed++; console.log("  ok  " + name); }
  else { failed++; failures.push({ name, detail }); console.log("  FAIL " + name + (detail ? " — " + detail : "")); }
}

async function req(method, path, { url = BASE, token, body, headers = {}, origin } = {}) {
  const h = { accept: "application/json", ...headers };
  if (token) h.authorization = "Bearer " + token;
  if (origin) h.origin = origin;
  if (body !== undefined) h["content-type"] = "application/json";
  const res = await fetch(url + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
async function mcp(method, params = {}, { origin, id = 1 } = {}) {
  return req("POST", "/mcp", { origin, body: { jsonrpc: "2.0", id, method, params } });
}

const t0 = Date.now();
console.log("aifusionone-test smoke  " + BASE);

const health = await req("GET", "/v1/health");
ok("GET /v1/health is ok", health.status === 200 && health.json?.status === "ok", String(health.status));
ok("health version is 0.12.12-test (not mainnet)", health.json?.version === "0.12.12-test");
ok("payments are off / not mainnet", health.json?.payments_mode === "off" && health.json?.payments_enabled === false && health.json?.mode === "demo");
ok("x-afo-environment: test", health.headers.get("x-afo-environment") === "test");
ok("emergency shutdown is off", health.json?.emergency_shutdown === false);
ok("D1 is bound", health.json?.storage?.d1 === "ok");

const prod = await req("GET", "/v1/health", { url: PROD });
ok("production health is unchanged (still 0.12.12-mainnet)", prod.status === 200 && prod.json?.version === "0.12.12-mainnet" && prod.json?.payments_mode === "mainnet", prod.json?.version + " " + prod.json?.payments_mode);

const init = await mcp("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "afo-test-smoke", version: "1" } });
ok("MCP initialize", init.status === 200 && init.json?.result?.serverInfo?.version === "0.12.12-test", String(init.status));

const listed = await mcp("tools/list", {});
const tools = listed.json?.result?.tools?.map((t) => t.name) || [];
ok("MCP tools/list returns 43 tools including free ones", tools.length === 43 && tools.includes("get_pricing") && tools.includes("allai_brands") && tools.includes("allaiforms_workflows"), "count=" + tools.length);

const originInit = await mcp("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-origin", version: "1" } }, { origin: "https://claude.ai" });
ok("MCP initialize with Origin https://claude.ai is not 403", originInit.status === 200 && originInit.json?.result?.serverInfo, "status=" + originInit.status + " err=" + JSON.stringify(originInit.json?.error || null));

const pricing = await mcp("tools/call", { name: "get_pricing", arguments: {} });
ok("free tool get_pricing works", pricing.status === 200 && !pricing.json?.error && (pricing.json?.result?.structuredContent || pricing.json?.result), "status=" + pricing.status);

const brands = await mcp("tools/call", { name: "allai_brands", arguments: {} });
ok("free tool allai_brands works", brands.status === 200 && !brands.json?.error, "status=" + brands.status);

const forms = await mcp("tools/call", { name: "allaiforms_workflows", arguments: {} });
ok("free tool allaiforms_workflows works", forms.status === 200 && !forms.json?.error, "status=" + forms.status);

const noTok = await req("POST", "/v1/signup", { body: { email: "test@example.com" } });
ok("POST /v1/signup without token is 401", noTok.status === 401);

const badTok = await req("POST", "/v1/billing/reconcile", { token: "not-the-token", body: {} });
ok("POST /v1/billing/reconcile with a bad token is 401", badTok.status === 401);

ok("POST /v1/signup 401 is the test-admin gate", noTok.json?.error?.code === "unauthorized" && /test-admin/.test(noTok.json?.error?.message || ""));
const withTok = await req("POST", "/v1/billing/checkout", { token: TOKEN, body: { pack: "10" } });
const gate = withTok.json?.error?.message && /test-admin/.test(withTok.json.error.message);
ok("POST /v1/billing/checkout with admin token passes the test-admin gate", !gate, "status=" + withTok.status + " body=" + JSON.stringify(withTok.json||{}).slice(0,200));

console.log("");
console.log(failed === 0 ? `PASS  ${passed} checks in ${Date.now() - t0}ms` : `FAIL  ${passed} passed, ${failed} failed in ${Date.now() - t0}ms`);
if (failures.length) {
  for (const f of failures) console.log("  - " + f.name + (f.detail ? ": " + f.detail : ""));
  process.exit(1);
}
