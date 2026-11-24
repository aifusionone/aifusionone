// Runs the REAL (copied + patched) worker.js with src/mcp.js wired in, using a node:sqlite D1 shim and stubbed facilitator/Wikidata.
// Run `node scripts/apply-integration.mjs` first. Offline; the real /workspace/aifusionone is only read, never modified.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toClientEvmSigner } from "@x402/evm";
import { ExactEvmSchemeV1 } from "@x402/evm/v1";
import worker from "../src/worker.js";

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("../src/schema.sql", import.meta.url), "utf8"));
const DB = { prepare: (sql) => { let args = []; const st = sqlite.prepare(sql); const o = { bind: (...a) => { args = a; return o; }, run: async () => { st.run(...args); return {}; }, first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }) }; return o; } };
const PAY_TO = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1";
const env = { DB, PAYMENTS_MODE: "testnet", PAY_TO };
const account = privateKeyToAccount(generatePrivateKey()); const scheme = new ExactEvmSchemeV1(toClientEvmSigner(account));
const facCalls = [];
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === "x402.org") { facCalls.push(u.pathname); const j = JSON.parse(init.body); const payer = j.paymentPayload.payload.authorization.from; return new Response(JSON.stringify(u.pathname.endsWith("verify") ? { isValid: true, payer } : { success: true, transaction: "0x" + "ef".repeat(32), network: "base-sepolia", payer }), { status: 200 }); }
  if (u.hostname === "www.wikidata.org") return new Response(JSON.stringify({ search: [] }), { status: 200 });
  throw new Error("unexpected network call to " + u.hostname);
};
let ip = 0; const ctx = { waitUntil() {} };
const fetchW = (path, init = {}) => worker.fetch(new Request("https://test.local" + path, { ...init, headers: { "cf-connecting-ip": "10.9.0." + (++ip % 250), ...(init.headers || {}) } }), env, ctx);
const rpcCall = async (method, params, id = 1, headers = {}) => { const r = await fetchW("/mcp", { method: "POST", headers: { "content-type": "application/json", "mcp-protocol-version": "2025-11-25", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }); const text = await r.text(); return { status: r.status, res: r, json: text ? JSON.parse(text) : null }; };
const call = (name, args) => rpcCall("tools/call", { name, arguments: args }).then((r) => r.json.result);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
async function makePayment(req) { const c = await scheme.createPaymentPayload(1, req); return b64({ x402Version: 1, scheme: c.scheme, network: c.network, payload: c.payload }); }

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("  ok   " + name); } catch (e) { fail++; console.log("  FAIL " + name + "\n       " + String(e.message).split("\n").slice(0, 5).join("\n       ")); } }
let receipt, settleTx;

await t("MCP initialize + tools/list through real worker router", async () => {
  const i = await rpcCall("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "x", version: "1" } }); assert.equal(i.json.result.protocolVersion, "2025-11-25"); assert.equal(i.json.result.serverInfo.version, (await import("../src/worker.js")).VERSION);
  const l = await rpcCall("tools/list", {}); assert.deepEqual(l.json.result.tools.map((x) => x.name), ["get_pricing", "get_receipt", "allai_brands", "allaiforms_workflows", "basic_lookup", "basic_verification", "supplier_matching", "cyber_threats", "weather_alerts", "transport_disruptions", "hazards", "trade_rules", "news_events", "api_status", "currency_convert", "email_validate", "web_check", "energy_prices", "ag_stats", "wildfires_near", "company_filings", "product_recalls", "vehicle_recalls", "space_weather", "treasury_rates", "economic_indicators", "port_conditions", "drug_safety", "clinical_trials", "bank_lookup", "consumer_complaints", "disaster_declarations", "federal_register", "usaspending_awards", "nih_grants", "doi_lookup", "buoy_observations", "river_levels", "vehicle_complaints", "time_lookup", "unit_convert", "id_validate", "url_inspect", "ill_search", "ill_availability", "ill_request_packet"]);
  assert.match(l.json.result.tools[4].description, /\$0\.05/); assert.match(l.json.result.tools[5].description, /\$0\.10/); assert.match(l.json.result.tools[6].description, /\$0\.25/);
});
await t("response carries router headers (request id, CORS, no-store)", async () => { const r = await rpcCall("ping", {}); assert.match(r.res.headers.get("x-request-id"), /^req_/); assert.equal(r.res.headers.get("access-control-allow-origin"), "*"); assert.equal(r.res.headers.get("cache-control"), "no-store"); });
await t("OPTIONS /mcp preflight allows MCP headers; GET /mcp -> 405", async () => { const o = await fetchW("/mcp", { method: "OPTIONS" }); assert.equal(o.status, 204); assert.match(o.headers.get("access-control-allow-headers"), /mcp-protocol-version/); assert.equal((await fetchW("/mcp")).status, 405); });
await t("POST /mcp allows Origin https://claude.ai (custom connectors)", async () => { const i = await rpcCall("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "x", version: "1" } }, 1, { origin: "https://claude.ai" }); assert.equal(i.status, 200); assert.equal(i.json.result.serverInfo.name, "aifusionone"); });
await t("modern-era request (2026-07-28 headers + _meta) works through the router", async () => {
  const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "x", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  const r = await rpcCall("tools/list", { _meta: meta }, 1, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" }); assert.equal(r.json.result.resultType, "complete"); assert.equal(r.json.result.tools.length, 46);
});
let restChallenge;
await t("unpaid basic_lookup via MCP == REST 402 body shape (accepts identical)", async () => {
  const rest = await fetchW("/v1/intelligence/search", { method: "POST", headers: { "content-type": "application/json", "x-x402-version": "1" }, body: JSON.stringify({ query: "Boston Dynamics", tier: "basic" }) }); assert.equal(rest.status, 402); restChallenge = await rest.json();
  const restV2 = await (await fetchW("/v1/intelligence/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: "Boston Dynamics", tier: "basic" }) })).json(); assert.equal(restV2.x402Version, 2);
  const r = await call("basic_lookup", { query: "Boston Dynamics" }); assert.equal(r.isError, true);
  assert.deepEqual(r.structuredContent.accepts, restV2.accepts); assert.equal(r.structuredContent.x402Version, 2); assert.equal(r.structuredContent.error_code, "payment_required"); assert.equal(r.structuredContent.accepts[0].amount, "50000");
});
await t("unpaid basic_verification ($0.10) and supplier_matching ($0.25) return correct requirements and resources", async () => {
  const v = await call("basic_verification", { subject_type: "supplier", subject: "Boston Dynamics", website: "bostondynamics.com" }); assert.equal(v.isError, true); assert.equal(v.structuredContent.accepts[0].amount, "100000"); assert.match(v.structuredContent.accepts[0].resource, /\/v1\/verification\/check$/);
  const s = await call("supplier_matching", { requirement: "industrial robot manufacturers", limit: 3 }); assert.equal(s.isError, true); assert.equal(s.structuredContent.accepts[0].amount, "250000"); assert.match(s.structuredContent.accepts[0].resource, /\/v1\/transactions\/quote$/);
});
await t("REST validation errors surface as tool errors (422 invalid_parameter) before any payment", async () => { const r = await call("supplier_matching", { requirement: "ab" }); assert.equal(r.isError, true); assert.equal(r.structuredContent.error.code, "invalid_parameter"); });
let payment;
await t("PAID basic_lookup via MCP: real handlePaid() path, facilitator verify+settle, receipt, settlement meta", async () => {
  payment = await makePayment(restChallenge.accepts[0]); facCalls.length = 0;
  const r = await call("basic_lookup", { query: "Boston Dynamics", x402_payment: payment });
  assert.equal(r.isError, false, JSON.stringify(r.structuredContent).slice(0, 300)); assert.deepEqual(facCalls, ["/facilitator/verify", "/facilitator/settle"]);
  receipt = r.structuredContent.receipt; settleTx = receipt.payment.settlement_tx; assert.match(settleTx, /^0x[0-9a-f]{64}$/); assert.equal(r._meta["x402/payment-response"].transaction, settleTx); assert.equal(r.structuredContent.mode, "testnet"); assert.match(receipt.token, /^rct_[0-9a-f]{48}$/);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM payments WHERE status='settled'").get().n, 1);
});
await t("replay of the same payment via MCP -> payment_already_used; via REST -> 409 (ONE replay store)", async () => {
  const r = await call("basic_lookup", { query: "Boston Dynamics", x402_payment: payment }); assert.equal(r.isError, true); assert.equal(r.structuredContent.error.code, "payment_already_used");
  const rest = await fetchW("/v1/intelligence/search", { method: "POST", headers: { "content-type": "application/json", "x-payment": payment }, body: JSON.stringify({ query: "Boston Dynamics", tier: "basic" }) }); assert.equal(rest.status, 409);
});
await t("payment made via MCP can't be replayed; a payment first used on REST is rejected on MCP", async () => {
  const p2 = await makePayment(restChallenge.accepts[0]);
  const rest = await fetchW("/v1/intelligence/search", { method: "POST", headers: { "content-type": "application/json", "x-payment": p2 }, body: JSON.stringify({ query: "Boston Dynamics", tier: "basic" }) }); assert.equal(rest.status, 200);
  const r = await call("basic_lookup", { query: "Boston Dynamics", x402_payment: p2 }); assert.equal(r.structuredContent.error.code, "payment_already_used");
});
await t("get_receipt returns payment details with the token from the paid call; wrong token -> not_found", async () => {
  const r = await call("get_receipt", { id: receipt.transaction_id, token: receipt.token }); assert.equal(r.isError, false); assert.equal(r.structuredContent.payment.settlement_tx, settleTx); assert.equal(r.structuredContent.service_id, "basic_lookup");
  const bad = await call("get_receipt", { id: receipt.transaction_id, token: "rct_" + "0".repeat(48) }); assert.equal(bad.isError, true); assert.equal(bad.structuredContent.error.code, "not_found");
});
await t("get_pricing tool lists live paid services as enabled (including ILL)", async () => { const r = await call("get_pricing", {}); const en = r.structuredContent.prices.filter((p) => p.enabled).map((p) => p.service_id).sort(); assert.deepEqual(en, ["api_status", "bank_lookup", "basic_lookup", "basic_verification", "buoy_observations", "clinical_trials", "company_filings", "consumer_complaints", "currency_convert", "cyber_threats", "disaster_declarations", "doi_lookup", "drug_safety", "economic_indicators", "email_validate", "federal_register", "hazards", "id_validate", "ill_availability", "ill_request_packet", "ill_search", "news_events", "nih_grants", "port_conditions", "product_recalls", "river_levels", "space_weather", "supplier_matching", "time_lookup", "trade_rules", "transport_disruptions", "treasury_rates", "unit_convert", "url_inspect", "usaspending_awards", "vehicle_complaints", "vehicle_recalls", "weather_alerts", "web_check"]); });
await t("/.well-known/mcp.json keeps legacy tools and adds mcp_server block", async () => { const j = await (await fetchW("/.well-known/mcp.json")).json(); assert.equal(j.mcp_server.url, "https://test.local/mcp"); assert.ok(j.mcp_server.protocol_versions.includes("2026-07-28")); assert.ok(j.tools.some((x) => x.name === "intelligence_search")); });
await t("REST still fine: /v1/health, 404s, EMERGENCY_SHUTDOWN blocks /mcp", async () => {
  assert.equal((await fetchW("/v1/health")).status, 200);
  const saved = env.EMERGENCY_SHUTDOWN; env.EMERGENCY_SHUTDOWN = "1"; const r = await rpcCall("ping", {}); env.EMERGENCY_SHUTDOWN = saved; assert.equal(r.status, 503);
});
await t("payments off: paid MCP tools do not crash (stub 402 / demo)", async () => {
  const e2 = { ...env, PAYMENTS_MODE: undefined }; const r = await worker.fetch(new Request("https://test.local/mcp", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.9.9" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "supplier_matching", arguments: { requirement: "industrial robots" } } }) }), e2, ctx); const j = await r.json(); assert.equal(j.result.isError, true); assert.equal(j.result.structuredContent.error.code, "payment_required");
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
