// Usage: node test/run.mjs            (offline: Worker module + node:sqlite D1 shim + stubbed Wikidata)
//        node test/run.mjs --live [BASE_URL]   (hits the deployed Worker and real Wikidata)
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { SERVICES, verifyReport, supplierMatch, requirementTerms, parseHost, registrable, gtinCheck, normName, costActual } from "../src/worker.js";

const live = process.argv.includes("--live");
const BASE = process.argv.find((a) => a.startsWith("http")) || "https://theaiworldnetwork.com";
let pass = 0, fail = 0; const failures = [];
const t = async (name, fn) => { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; failures.push(name); console.log("FAIL", name, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const td = (name, fn) => (live ? Promise.resolve() : t(name, fn)); // demo-mode-only tests (the deployed Worker is in testnet payment mode)
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

let env = {}, call;
if (live) {
  call = async (method, path, body, headers = {}) => {
    const r = await fetch(BASE + path, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, headers: r.headers };
  };
} else {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../src/schema.sql", import.meta.url), "utf8"));
  env.DB = { prepare: (sql) => { let args = []; const st = sqlite.prepare(sql); const o = { bind: (...a) => { args = a; return o; }, run: async () => { st.run(...args); return {}; }, first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }) }; return o; } };
  const realFetch = globalThis.fetch;
  var webCalls = [], offCalls = [], sparqlCalls = [], facCalls = [], facStub = () => new Response("{}");
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname === "x402.org") { facCalls.push(u.pathname); return facStub(u.pathname, JSON.parse(init.body)); }
    if (u.hostname === "cloudflare-dns.com") { const nm = u.searchParams.get("name"), ty = u.searchParams.get("type"); const J = (o) => new Response(JSON.stringify(o), { status: 200 }); if (nm === "nxdomain.com") return J({ Status: 3 }); if (ty === "MX") return J({ Status: 0, Answer: nm === "private.com" ? [] : [{ type: 15, data: "10 mail." + nm }] }); return J({ Status: 0, Answer: [{ type: 1, data: nm === "private.com" ? "10.0.0.5" : "93.184.216.34" }] }); }
    if (u.hostname === "bostondynamics.com" || u.hostname.endsWith(".stub-https.com")) { webCalls.push(u.hostname); return new Response(null, { status: 301, headers: { location: "https://bostondynamics.com/en", "strict-transport-security": "max-age=1" } }); }
    if (u.hostname === "rdap.org") return new Response(JSON.stringify({ ldhName: "X", status: ["client transfer prohibited"], events: [{ eventAction: "registration", eventDate: "2000-03-28T22:59:34Z" }, { eventAction: "expiration", eventDate: "2031-03-28T21:59:34Z" }] }), { status: 200 });
    if (u.hostname === "api.gleif.org") { if (u.pathname.endsWith("/fuzzycompletions")) { const q = u.searchParams.get("q"); const nm = q.startsWith("Siemens") ? "SIEMENS AS" : q.startsWith("Boston") ? "Boston Dynamics, Inc." : null; return new Response(JSON.stringify({ data: nm ? [{ attributes: { value: nm }, relationships: { "lei-records": { data: { id: "5493001KJTIIGC8Y1R12" } } } }] : [] }), { status: 200 }); } return new Response(JSON.stringify({ data: { attributes: { entity: { legalName: { name: "Boston Dynamics, Inc." }, status: "ACTIVE", jurisdiction: "US-DE", legalAddress: { country: "US" } }, registration: { status: "ISSUED", lastUpdateDate: "2026-01-01" } } } }), { status: 200 }); }
    if (u.hostname.includes("fact") && u.hostname.endsWith("facts.org")) { offCalls.push(u.hostname); const ok = u.pathname.includes("3017620422003") && u.hostname === "world.openfoodfacts.org"; return new Response(JSON.stringify(ok ? { status: 1, product: { code: "3017620422003", product_name: "Nutella", brands: "Ferrero, Nutella" } } : { status: 0 }), { status: 200 }); }
    if (u.hostname === "query.wikidata.org") { const q = u.searchParams.get("query"); const row = (id, n, items, site) => ({ co: { value: "http://www.wikidata.org/entity/" + id }, coLabel: { value: n }, ...(items ? { n: { value: String(items) } } : {}), ...(site ? { site: { value: site } } : {}), country: { value: "Germany" } }); sparqlCalls.push(q); return new Response(JSON.stringify({ results: { bindings: q.includes("P176") ? [row("Q1", "KUKA", 7, "https://www.kuka.com/"), row("Q2", "Acme Arms", 1)] : [row("Q1", "KUKA", 0, "https://www.kuka.com/"), row("Q3", "Festo", 0, "https://www.festo.com")] } }), { status: 200 }); }
    if (u.hostname === "www.wikidata.org" && u.searchParams.get("action") === "wbsearchentities") { const sq = u.searchParams.get("search"); if (sq === "industrial robot") return new Response(JSON.stringify({ search: [{ id: "Q1128980", label: "industrial robot", description: "robot used in manufacturing", match: { type: "label", text: "industrial robot" } }] }), { status: 200 }); if (sq === "drone") return new Response(JSON.stringify({ search: [{ id: "Q20025", label: "Dronero", description: "Italian comune", match: { type: "label", text: "drone" } }, { id: "Q484000", label: "unmanned aerial vehicle", description: "aircraft without crew", match: { type: "alias", text: "drone" } }] }), { status: 200 }); if (/^(xyzzy|gizmo)/.test(sq)) return new Response(JSON.stringify({ search: [] }), { status: 200 }); }
    if (u.hostname !== "www.wikidata.org") return realFetch(url);
    const a = u.searchParams.get("action"), j = (o) => new Response(JSON.stringify(o), { status: 200 });
    if (u.searchParams.get("search") === "zzzznoresult") return j({ search: [] });
    if (u.searchParams.get("search") === "upstreamfail") return new Response("x", { status: 500 });
    if (a === "wbsearchentities") return j({ search: [{ id: "Q2298325", label: "Boston Dynamics", description: "engineering and robotics design company", match: { type: "label", text: "Boston Dynamics" } }] });
    if (u.searchParams.get("props") === "labels") return j({ entities: { Q1: { labels: { en: { value: "Waltham" } } } } });
    return j({ entities: { Q2298325: { labels: { en: { value: "Boston Dynamics" } }, descriptions: { en: { value: "robotics company" } }, claims: { P856: [{ mainsnak: { datavalue: { type: "string", value: "https://bostondynamics.com" } } }], P159: [{ mainsnak: { datavalue: { type: "wikibase-entityid", value: { id: "Q1" } } } }] } } } });
  };
  let n = 0;
  call = async (method, path, body, headers = {}) => {
    const req = new Request("https://test.local" + path, { method, headers: { "cf-connecting-ip": `10.0.${Math.floor(n / 250)}.${n++ % 250}`, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) });
    const pending = []; const r = await worker.fetch(req, env, { waitUntil: (p) => pending.push(p) }); await Promise.all(pending);
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, headers: r.headers };
  };
}
const errCode = (r, status, code) => { eq(r.status, status, "status"); eq(r.json?.error?.code, code, "error.code"); ok(r.json.error.request_id, "request_id"); };

await t("GET /v1/health ok + payments flag matches mode", async () => { const r = await call("GET", "/v1/health"); eq(r.status, 200); eq(r.json.status, "ok"); eq(r.json.payments_enabled, live); eq(r.json.storage.d1, "ok"); });
await t("GET /v1/services catalog has 45 services", async () => { const r = await call("GET", "/v1/services"); eq(r.status, 200); eq(r.json.services.length, 45); ok(r.json.discovery.openapi); eq(r.json.payments_enabled, live); });
await t("GET /v1/pricing provisional prices", async () => {
  const r = await call("GET", "/v1/pricing"); eq(r.status, 200);
  const m = Object.fromEntries(r.json.prices.map((p) => [p.service_id, p])); const exp = { basic_lookup: "0.05", advanced_lookup: "0.25", basic_verification: "0.10", advanced_verification: "0.50", supplier_matching: "0.25", quote_preparation: "2.00" };
  for (const [k, v] of Object.entries(exp)) { eq(m[k].amount, v, k); eq(m[k].status, "provisional, not yet enabled"); eq(m[k].enabled, live && ["basic_lookup", "basic_verification", "supplier_matching", "cyber_threats", "weather_alerts", "transport_disruptions", "hazards", "trade_rules", "news_events", "api_status"].includes(k)); }
});
await t("GET /openapi.json is 3.1 and covers all paths", async () => { const r = await call("GET", "/openapi.json"); eq(r.status, 200); eq(r.json.openapi, "3.1.0"); for (const p of ["/v1/health", "/v1/services", "/v1/pricing", "/v1/intelligence/search", "/v1/verification/check", "/v1/transactions/quote", "/v1/transactions/{id}"]) ok(r.json.paths[p], p); });
await t("GET /.well-known/service-catalog.json", async () => { const r = await call("GET", "/.well-known/service-catalog.json"); eq(r.status, 200); eq(r.json.services.length, SERVICES.length); });
await t("GET /.well-known/mcp.json tool descriptions", async () => { const r = await call("GET", "/.well-known/mcp.json"); eq(r.status, 200); ok(r.json.tools.some((x) => x.name === "intelligence_search")); ok(r.json.tools.every((x) => x.inputSchema)); });

let receipt;
await td("lookup: basic search returns attributed, timestamped, non-invented result", async () => {
  const r = await call("POST", "/v1/intelligence/search", { query: "Boston Dynamics", limit: 2 }); eq(r.status, 200);
  const j = r.json; eq(j.mode, "demo"); ok(j.results.length >= 1, "results");
  ok(!Number.isNaN(Date.parse(j.retrieved_at)), "retrieved_at"); ok(j.sources.every((s) => s.url.startsWith("https://www.wikidata.org/") && s.retrieved_at), "sources");
  for (const x of j.results) { ok(/^https:\/\/www\.wikidata\.org\/wiki\/Q\d+$/.test(x.source_url), "source_url"); ok(x.verification_status, "verification_status"); ok(x.confidence && x.confidence.level && typeof x.confidence.score === "number", "confidence"); ok(/^Q\d+$/.test(x.entity_id)); }
  ok(j.restrictions.length && j.missing_information.length); eq(j.receipt.charged.amount, "0.00"); ok(j.receipt.token.startsWith("rct_")); ok(j.request_id);
  receipt = j.receipt;
});
await td("lookup: Boston Dynamics top hit is Boston Dynamics (real data check)", async () => { const r = await call("POST", "/v1/intelligence/search", { query: "Boston Dynamics", limit: 1 }); eq(r.json.results[0].label, "Boston Dynamics"); });
await td("lookup: no results -> empty, status no_results, no fabricated data", async () => { const r = await call("POST", "/v1/intelligence/search", { query: "zzzznoresult" }); eq(r.status, 200); eq(r.json.result_count, 0); eq(r.json.verification_status, "no_results"); });
await t("search: advanced tier -> 402 payment_required with machine-readable price", async () => { const r = await call("POST", "/v1/intelligence/search", { query: "lidar sensor", tier: "advanced" }); errCode(r, 402, "payment_required"); eq(r.json.error.payment.price.amount, "0.25"); eq(r.json.error.payment.enabled, false); eq(r.json.error.payment.price.status, "provisional, not yet enabled"); eq(r.headers.get("x-aifusion-payment-status"), "not_enabled"); });
await t("search: payment header supplied is NOT accepted (402 verification unavailable)", async () => { const r = await call("POST", "/v1/intelligence/search", { query: "lidar sensor", tier: "advanced" }, { "x-payment": "fake" }); errCode(r, 402, "payment_verification_unavailable"); });
await t("search: invalid json -> 400", async () => errCode(await call("POST", "/v1/intelligence/search", "{nope"), 400, "invalid_json"));
await t("search: non-object json -> 400", async () => errCode(await call("POST", "/v1/intelligence/search", "[1]"), 400, "invalid_json"));
await t("search: missing query -> 422", async () => errCode(await call("POST", "/v1/intelligence/search", {}), 422, "invalid_parameter"));
await t("search: short query -> 422", async () => errCode(await call("POST", "/v1/intelligence/search", { query: "ab" }), 422, "invalid_parameter"));
await t("search: bad tier -> 422", async () => errCode(await call("POST", "/v1/intelligence/search", { query: "abc", tier: "gold" }), 422, "invalid_parameter"));
await t("search: bad limit -> 422", async () => errCode(await call("POST", "/v1/intelligence/search", { query: "abc", limit: 99 }), 422, "invalid_parameter"));
await t("search: oversized body -> 413", async () => errCode(await call("POST", "/v1/intelligence/search", { query: "x".repeat(9000) }), 413, "payload_too_large"));
await t("search: GET -> 405 with Allow", async () => { const r = await call("GET", "/v1/intelligence/search"); errCode(r, 405, "method_not_allowed"); eq(r.headers.get("allow"), "POST"); });
if (!live) await t("search: upstream failure -> 502 upstream_error", async () => errCode(await call("POST", "/v1/intelligence/search", { query: "upstreamfail" }), 502, "upstream_error"));
await td("verification: basic -> 402 $0.10", async () => { const r = await call("POST", "/v1/verification/check", { subject_type: "supplier", subject: "Acme Robotics" }); errCode(r, 402, "payment_required"); eq(r.json.error.payment.price.amount, "0.10"); });
await td("verification: advanced -> 402 $0.50", async () => { const r = await call("POST", "/v1/verification/check", { subject_type: "product", subject: "Acme R1", tier: "advanced" }); eq(r.json.error.payment.price.amount, "0.50"); });
await t("verification: bad subject_type -> 422", async () => errCode(await call("POST", "/v1/verification/check", { subject_type: "x", subject: "abc" }), 422, "invalid_parameter"));
await t("verification: invalid json -> 400", async () => errCode(await call("POST", "/v1/verification/check", "x"), 400, "invalid_json"));
await td("quote: supplier_matching -> 402 $0.25", async () => { const r = await call("POST", "/v1/transactions/quote", { service: "supplier_matching", requirement: "50 industrial drones" }); errCode(r, 402, "payment_required"); eq(r.json.error.payment.price.amount, "0.25"); });
await td("quote: quote_preparation -> 402 $2.00", async () => { const r = await call("POST", "/v1/transactions/quote", { service: "quote_preparation", requirement: "50 industrial drones" }); eq(r.json.error.payment.price.amount, "2.00"); });
await t("quote: bad service -> 422", async () => errCode(await call("POST", "/v1/transactions/quote", { service: "buy", requirement: "abc" }), 422, "invalid_parameter"));
await t("quote: missing requirement -> 422", async () => errCode(await call("POST", "/v1/transactions/quote", { service: "supplier_matching" }), 422, "invalid_parameter"));
await td("transactions/{id}: valid token -> record", async () => { const r = await call("GET", `/v1/transactions/${receipt.transaction_id}`, undefined, { authorization: `Bearer ${receipt.token}` }); eq(r.status, 200); eq(r.json.transaction_id, receipt.transaction_id); eq(r.json.charged.amount, "0.00"); eq(r.json.mode, "demo"); ok(!JSON.stringify(r.json).includes(receipt.token), "token not echoed"); });
await td("transactions/{id}: no token -> 401", async () => errCode(await call("GET", `/v1/transactions/${receipt.transaction_id}`), 401, "unauthorized"));
await td("transactions/{id}: wrong token -> 404 (no leak)", async () => errCode(await call("GET", `/v1/transactions/${receipt.transaction_id}`, undefined, { authorization: "Bearer rct_" + "0".repeat(48) }), 404, "not_found"));
await t("transactions/{id}: unknown id -> 404", async () => errCode(await call("GET", "/v1/transactions/txn_doesnotexist", undefined, { authorization: "Bearer rct_" + "0".repeat(48) }), 404, "not_found"));
await t("transactions/{id}: POST -> 405", async () => errCode(await call("POST", "/v1/transactions/txn_x", {}), 405, "method_not_allowed"));
await t("unknown route -> 404 JSON", async () => errCode(await call("GET", "/v1/nope"), 404, "not_found"));
await t("security headers + CORS present", async () => { const r = await call("GET", "/v1/health"); eq(r.headers.get("x-content-type-options"), "nosniff"); eq(r.headers.get("access-control-allow-origin"), "*"); });
if (!live) {
  await t("audit: request_log + transactions rows written", async () => { const a = await env.DB.prepare("SELECT COUNT(*) AS n FROM request_log").first(); ok(a.n > 10, "request_log rows " + a.n); const b = await env.DB.prepare("SELECT COUNT(*) AS n FROM transactions").first(); ok(b.n >= 2); const c = await env.DB.prepare("SELECT token_hash FROM transactions LIMIT 1").first(); ok(!c.token_hash.startsWith("rct_"), "token stored hashed"); });
  await t("rate limit: >30/min from one IP -> 429 with Retry-After", async () => { let last; for (let i = 0; i < 32; i++) { const req = new Request("https://test.local/v1/health", { headers: { "cf-connecting-ip": "203.0.113.9" } }); last = await worker.fetch(req, env, { waitUntil() {} }); } eq(last.status, 429); ok(last.headers.get("retry-after")); });
  await t("emergency shutdown -> 503 service_disabled (health still up)", async () => { const e2 = { ...env, EMERGENCY_SHUTDOWN: "1" }; const r1 = await worker.fetch(new Request("https://test.local/v1/services"), e2, { waitUntil() {} }); eq(r1.status, 503); eq((await r1.json()).error.code, "service_disabled"); const r2 = await worker.fetch(new Request("https://test.local/v1/health"), e2, { waitUntil() {} }); eq(r2.status, 200); });
}

// ---------- Phase B: x402 testnet payments (offline: facilitator stubbed) ----------
if (!live) {
  const PAY_TO = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1", PAYER = "0x0D261F5e6aC7488741df29F574e84458234347F6";
  let pn = 0;
  const penv = { ...env, PAYMENTS_MODE: "testnet", PAY_TO };
  const pcall = async (body, headers = {}, e = penv, path = "/v1/intelligence/search") => {
    const req = new Request("https://test.local" + path, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.9.${Math.floor(pn / 250)}.${pn++ % 250}`, ...headers }, body: JSON.stringify(body) });
    const pending = []; const r = await worker.fetch(req, e, { waitUntil: (p) => pending.push(p) }); await Promise.all(pending);
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, headers: r.headers };
  };
  const nonceOf = (i) => "0x" + i.toString(16).padStart(64, "0");
  const mkPay = (nonce, over = {}, top = {}) => { const now = Math.floor(Date.now() / 1000); const p = { x402Version: 1, scheme: "exact", network: "base-sepolia", payload: { signature: "0x" + "ab".repeat(65), authorization: { from: PAYER, to: PAY_TO, value: "50000", validAfter: String(now - 600), validBefore: String(now + 60), nonce, ...over } }, ...top }; return Buffer.from(JSON.stringify(p)).toString("base64"); };
  const Q = { query: "Boston Dynamics" };
  const okFac = (path) => new Response(JSON.stringify(path === "/facilitator/verify" ? { isValid: true, payer: PAYER } : { success: true, transaction: "0x" + "cd".repeat(32), network: "base-sepolia", payer: PAYER }), { status: 200 });
  let paidReceipt;
  await t("pay: health shows payments_mode testnet", async () => { const req = new Request("https://test.local/v1/health"); const res = await worker.fetch(req, penv, { waitUntil() {} }); const j = await res.json(); eq(j.payments_mode, "testnet"); eq(j.payments_enabled, true); eq(j.payment_protocols.x402, "testnet"); eq(j.payment_protocols.mpp, "planned"); });
  await t("pay: health payments_mode off without config", async () => { const res = await worker.fetch(new Request("https://test.local/v1/health"), env, { waitUntil() {} }); const j = await res.json(); eq(j.payments_mode, "off"); eq(j.payments_enabled, false); });
  await t("pay: no X-PAYMENT -> x402 v2 402 (body = header) with outputSchema, description and bazaar schemas", async () => {
    const r = await pcall(Q); eq(r.status, 402); eq(r.json.x402Version, 2); const a = r.json.accepts[0]; eq(a.amount, "50000"); eq(a.network, "eip155:84532"); ok(a.description && a.resource && a.mimeType === "application/json");
    ok(a.outputSchema.input.type === "http" && a.outputSchema.input.method === "POST" && a.outputSchema.input.bodyFields.query.required === true && a.outputSchema.input.bodyFields.query.type === "string" && a.outputSchema.output.service_id && a.outputSchema.outputExample);
    ok(r.json.extensions.bazaar.info.input.body && r.json.extensions.bazaar.schema.properties.input.properties.body && r.json.extensions.bazaar.info.output.example);
    { const hh = JSON.parse(Buffer.from(r.headers.get("payment-required"), "base64").toString()).accepts[0]; for (const k of new Set([...Object.keys(a), ...Object.keys(hh)])) if (JSON.stringify(a[k]) !== JSON.stringify(hh[k])) throw new Error("accept field differs: " + k + " " + JSON.stringify(a[k]).slice(0, 150) + " vs " + JSON.stringify(hh[k]).slice(0, 150)); } eq(r.json.error_code, "payment_required"); ok(r.json.request_id);
    for (const h of [{ "x-x402-version": "1" }, { "x-payment": "!!notbase64" }]) { const v = await pcall(Q, h); eq(v.status, 402); eq(v.json.x402Version, 1); ok(v.json.accepts[0].maxAmountRequired); }
  });
  await t("pay: no X-PAYMENT -> legacy v1 body (opt-in) with accepts", async () => {
    const r = await pcall(Q, { "x-x402-version": "1" }); eq(r.status, 402); eq(r.json.x402Version, 1); ok(typeof r.json.error === "string"); const a = r.json.accepts[0];
    eq(a.scheme, "exact"); eq(a.network, "base-sepolia"); eq(a.maxAmountRequired, "50000"); eq(a.payTo, PAY_TO); eq(a.asset, "0x036CbD53842c5426634e7929541eC2318f3dCF7e"); eq(a.resource, "https://test.local/v1/intelligence/search"); eq(a.extra.name, "USDC"); eq(a.extra.version, "2"); ok(a.maxTimeoutSeconds > 0); ok(a.mimeType && a.description);
    eq(facCalls.length, 0, "no facilitator call for unpaid request");
  });
  await t("pay: malformed X-PAYMENT -> 402 invalid header", async () => { const r = await pcall(Q, { "x-payment": "!!notbase64" }); eq(r.status, 402); eq(r.json.error, "invalid_x_payment_header"); });
  await t("pay: wrong network in payment -> 402", async () => { const r = await pcall(Q, { "x-payment": mkPay(nonceOf(1), {}, { network: "base" }) }); eq(r.status, 402); eq(r.json.error, "invalid_x_payment_header"); });
  await t("pay: wrong recipient -> 402 before facilitator", async () => { facCalls.length = 0; const r = await pcall(Q, { "x-payment": mkPay(nonceOf(2), { to: "0x" + "11".repeat(20) }) }); eq(r.status, 402); ok(/recipient/.test(r.json.error)); eq(facCalls.length, 0); });
  await t("pay: underpaid amount -> 402 before facilitator", async () => { facCalls.length = 0; const r = await pcall(Q, { "x-payment": mkPay(nonceOf(3), { value: "49999" }) }); eq(r.status, 402); ok(/value/.test(r.json.error)); eq(facCalls.length, 0); });
  await t("pay: expired authorization -> 402", async () => { const r = await pcall(Q, { "x-payment": mkPay(nonceOf(4), { validBefore: "100" }) }); eq(r.status, 402); ok(/valid_before/.test(r.json.error)); });
  await t("pay: facilitator says underfunded -> 402, no record, no settle, no data", async () => {
    facCalls.length = 0; facStub = () => new Response(JSON.stringify({ isValid: false, invalidReason: "invalid_exact_evm_insufficient_balance", payer: PAYER }), { status: 200 });
    const before = (await env.DB.prepare("SELECT COUNT(*) AS n FROM payments").first()).n;
    const r = await pcall(Q, { "x-payment": mkPay(nonceOf(5)) }); eq(r.status, 402); eq(r.json.error, "invalid_exact_evm_insufficient_balance"); ok(r.json.accepts.length === 1); eq(r.json.results, undefined);
    eq(facCalls.join(","), "/facilitator/verify"); eq((await env.DB.prepare("SELECT COUNT(*) AS n FROM payments").first()).n, before);
  });
  await t("pay: facilitator unreachable at verify -> 503, nothing recorded", async () => { facStub = () => { throw new Error("net"); }; const r = await pcall(Q, { "x-payment": mkPay(nonceOf(6)) }); errCode(r, 503, "payment_verification_unavailable"); });
  await t("pay: valid payment -> verify, settle, then 200 + X-PAYMENT-RESPONSE + receipt", async () => {
    facCalls.length = 0; facStub = okFac;
    const r = await pcall(Q, { "x-payment": mkPay(nonceOf(10)) }); eq(r.status, 200); eq(facCalls.join(","), "/facilitator/verify,/facilitator/settle");
    const xr = JSON.parse(Buffer.from(r.headers.get("x-payment-response"), "base64").toString()); eq(xr.success, true); eq(xr.transaction, "0x" + "cd".repeat(32)); eq(xr.network, "base-sepolia"); eq(xr.payer, PAYER);
    eq(r.json.mode, "testnet"); ok(r.json.results.length === 1); ok(r.json.sources.length); eq(r.json.receipt.payment.settlement_tx, xr.transaction); eq(r.json.receipt.payment.amount_atomic, "50000"); eq(r.json.receipt.charged.real_money, false); ok(r.json.receipt.token.startsWith("rct_"));
    paidReceipt = r.json.receipt; (globalThis.__paidBodies ||= []).push(r.json);
    const row = await env.DB.prepare("SELECT * FROM payments WHERE tx_id=?").bind(paidReceipt.transaction_id).first(); eq(row.status, "settled"); eq(row.settle_tx, xr.transaction); eq(row.payer, PAYER.toLowerCase());
    const tx = await env.DB.prepare("SELECT status,mode,charged_usd,token_hash FROM transactions WHERE id=?").bind(paidReceipt.transaction_id).first(); eq(tx.status, "completed"); eq(tx.mode, "testnet"); eq(tx.charged_usd, "0.05"); ok(tx.token_hash !== paidReceipt.token);
  });
  await t("pay: receipt readable via GET /v1/transactions/{id} with payment details", async () => { const r = await call("GET", `/v1/transactions/${paidReceipt.transaction_id}`, undefined, { authorization: `Bearer ${paidReceipt.token}` }); const res = await worker.fetch(new Request(`https://test.local/v1/transactions/${paidReceipt.transaction_id}`, { headers: { authorization: `Bearer ${paidReceipt.token}`, "cf-connecting-ip": "10.8.0.1" } }), penv, { waitUntil() {} }); const j = await res.json(); eq(res.status, 200); eq(j.status, "completed"); eq(j.payment.settlement_tx, "0x" + "cd".repeat(32)); eq(j.payment.status, "settled"); });
  await t("pay: REPLAY of the same payment -> 409, no facilitator call, no data", async () => { facCalls.length = 0; const r = await pcall(Q, { "x-payment": mkPay(nonceOf(10)) }); errCode(r, 409, "payment_already_used"); eq(facCalls.length, 0); eq(r.json.results, undefined); });
  await t("pay: replay with different casing of nonce/from still blocked", async () => { const r = await pcall(Q, { "x-payment": mkPay(nonceOf(10).toUpperCase().replace("0X", "0x"), { from: PAYER.toLowerCase() }) }); errCode(r, 409, "payment_already_used"); });
  await t("pay: concurrent identical payments -> exactly one settles", async () => {
    facCalls.length = 0; facStub = okFac; const h = { "x-payment": mkPay(nonceOf(11)) };
    const rs = await Promise.all([pcall(Q, h), pcall(Q, h), pcall(Q, h)]); const st = rs.map((r) => r.status).sort().join(",");
    eq(st, "200,409,409"); eq(facCalls.filter((c) => c.endsWith("settle")).length, 1, "settle calls");
  });
  await t("pay: settle failure -> 402, result withheld, row failed; same payment may retry", async () => {
    facStub = (p) => p.endsWith("verify") ? okFac(p) : new Response(JSON.stringify({ success: false, errorReason: "insufficient_funds" }), { status: 200 });
    const h = { "x-payment": mkPay(nonceOf(12)) };
    const r = await pcall(Q, h); eq(r.status, 402); eq(r.json.error, "insufficient_funds"); eq(r.json.results, undefined);
    const row = await env.DB.prepare("SELECT status FROM payments WHERE replay_key LIKE ?").bind("%" + nonceOf(12)).first(); eq(row.status, "failed");
    facStub = okFac; const r2 = await pcall(Q, h); eq(r2.status, 200);
  });
  await t("pay: settle outcome unknown (facilitator down) -> 503, replay stays blocked", async () => {
    facStub = (p) => { if (p.endsWith("verify")) return okFac(p); throw new Error("net"); };
    const h = { "x-payment": mkPay(nonceOf(13)) };
    const r = await pcall(Q, h); errCode(r, 503, "payment_settlement_unknown"); eq(r.json.results, undefined);
    facStub = okFac; const r2 = await pcall(Q, h); errCode(r2, 409, "payment_already_used");
    eq((await env.DB.prepare("SELECT status FROM transactions WHERE id=?").bind(r.json.error.transaction_id).first()).status, "settle_unknown");
  });
  await t("pay: upstream (Wikidata) failure before settle -> 502, NOT settled, payer not charged", async () => {
    facCalls.length = 0; facStub = okFac;
    const r = await pcall({ query: "upstreamfail" }, { "x-payment": mkPay(nonceOf(14)) }); errCode(r, 502, "upstream_error"); eq(facCalls.join(","), "/facilitator/verify");
    const row = await env.DB.prepare("SELECT status FROM payments WHERE replay_key LIKE ?").bind("%" + nonceOf(14)).first(); eq(row.status, "failed");
  });
  await t("pay: invalid request params -> 422 before any payment handling", async () => { facCalls.length = 0; const r = await pcall({ query: "ab" }, { "x-payment": mkPay(nonceOf(15)) }); errCode(r, 422, "invalid_parameter"); eq(facCalls.length, 0); });
  await t("pay: advanced_lookup stays a stub (no payment accepted for unbuilt services)", async () => { facCalls.length = 0; const r = await pcall({ query: "abc", tier: "advanced" }, { "x-payment": mkPay(nonceOf(16)) }); eq(r.status, 402); eq(r.json.error.code, "payment_verification_unavailable"); eq(facCalls.length, 0); });
  await t("pay: catalog and pricing advertise x402 testnet for basic_lookup", async () => {
    const res = await worker.fetch(new Request("https://test.local/v1/pricing", { headers: { "cf-connecting-ip": "10.8.0.2" } }), penv, { waitUntil() {} }); const j = await res.json();
    const b = j.prices.find((x) => x.service_id === "basic_lookup"); eq(b.enabled, true); eq(b.payment.protocols[0].network, "base-sepolia"); eq(b.payment.protocols[0].amount_atomic, "50000"); eq(j.prices.find((x) => x.service_id === "advanced_lookup").enabled, false);
  });
  await t("pay: no plaintext receipt token or private key material in D1", async () => { const rows = await env.DB.prepare("SELECT facilitator_json FROM payments").all(); ok(!JSON.stringify(rows).includes("rct_")); });
  await t("pay: usdToAtomic exact", async () => { const m = await import("../src/worker.js"); eq(m.usdToAtomic("0.05"), "50000"); eq(m.usdToAtomic("2.00"), "2000000"); eq(m.usdToAtomic("0.10"), "100000"); });
}


// ---------- Phase C: verification + supplier matching ----------
if (!live) {
  await t("units: parseHost / registrable / normName", async () => {
    eq(parseHost("https://www.Example.com/path?x=1"), "example.com"); eq(parseHost("http://127.0.0.1"), null); eq(parseHost("localhost"), null); eq(parseHost("a.b.internal"), null); eq(parseHost("user@evil.com"), null); eq(parseHost("evil.com:8080"), null); eq(parseHost("10.0.0.1"), null); eq(parseHost("nodot"), null); eq(parseHost("-bad-.com"), null);
    eq(registrable("shop.example.co.uk"), "example.co.uk"); eq(registrable("a.b.example.com"), "example.com"); eq(normName("Siemens AG"), "siemens"); eq(normName("Boston Dynamics, Inc."), "boston dynamics");
  });
  await t("units: GTIN check digit (valid/invalid/length)", async () => { eq(gtinCheck("3017620422003").valid, true); eq(gtinCheck("3017620422004").valid, false); eq(gtinCheck("3017620422004").expected_check_digit, 3); eq(gtinCheck("0 12345 67890 5").valid, true); eq(gtinCheck("12345").valid, false); eq(gtinCheck("12a45678").valid, false); });
  const M = () => ({ t0: Date.now(), calls: [] });
  await t("verify supplier: all checks verified with source+timestamp, no authenticity claim", async () => {
    const m = M(); const r = await verifyReport({ subject_type: "supplier", subject: "Boston Dynamics", website: "https://bostondynamics.com" }, m);
    const by = Object.fromEntries(r.checks.map((c) => [c.id, c])); for (const id of ["wikidata_entity", "website_consistency", "gleif", "dns", "https", "rdap"]) eq(by[id]?.status, "verified", id);
    for (const c of r.checks) { ok(c.source?.url && !Number.isNaN(Date.parse(c.retrieved_at)) && c.claim, "source/ts/claim " + c.id); }
    eq(r.overall_assessment, "corroborated_by_multiple_sources"); ok(r.restrictions.some((x) => /not a guarantee/i.test(x))); ok(r.missing_information.length); ok(m.calls.length >= 8); eq(by.rdap.evidence.registered, "2000-03-28T22:59:34Z"); eq(by.https.evidence.hsts, true);
    ok(!/authentic|fraud-proof|guarantee(d)? genuine/i.test(JSON.stringify(r.checks)), "no authenticity claim in checks");
  });
  await t("verify supplier: website differing from Wikidata -> contradictory", async () => { const r = await verifyReport({ subject_type: "supplier", subject: "Boston Dynamics", website: "evil-bd.stub-https.com" }, M()); const c = r.checks.find((x) => x.id === "website_consistency"); eq(c.status, "contradictory"); eq(r.overall_assessment, "contradictions_found"); });
  await t("verify supplier: NXDOMAIN -> dns contradictory, https skipped (no fetch)", async () => { webCalls.length = 0; const r = await verifyReport({ subject_type: "supplier", subject: "Ghost Co", website: "nxdomain.com" }, M()); eq(r.checks.find((x) => x.id === "dns").status, "contradictory"); eq(r.checks.find((x) => x.id === "https").status, "unverified"); eq(webCalls.length, 0); });
  await t("verify supplier: private-IP resolution never fetched (SSRF guard)", async () => { webCalls.length = 0; const r = await verifyReport({ subject_type: "supplier", subject: "Internal Co", website: "private.com" }, M()); ok(/non-public/.test(r.checks.find((x) => x.id === "https").detail)); eq(webCalls.length, 0); });
  await t("verify supplier: GLEIF never matches across legal forms (Siemens AG vs SIEMENS AS)", async () => { const r = await verifyReport({ subject_type: "supplier", subject: "Siemens AG" }, M()); const g = r.checks.find((x) => x.id === "gleif"); eq(g.status, "unverified"); eq(g.evidence.similar_names[0].name, "SIEMENS AS"); });
  await t("verify supplier: domain-only subject skips name checks and says so", async () => { const r = await verifyReport({ subject_type: "supplier", subject: "bostondynamics.com" }, M()); ok(!r.checks.some((x) => x.id === "gleif")); ok(r.missing_information.some((x) => /No company name/.test(x))); eq(r.checks.find((x) => x.id === "dns").status, "verified"); });
  await t("verify product: valid GTIN found in open DB, brand consistent; bad checksum -> contradictory w/o DB calls", async () => {
    offCalls.length = 0; const r = await verifyReport({ subject_type: "product", subject: "3017620422003", brand: "Ferrero" }, M()); eq(r.checks.find((x) => x.id === "gtin_check_digit").status, "verified"); eq(r.checks.find((x) => x.id === "open_product_db").status, "verified"); eq(r.checks.find((x) => x.id === "brand_consistency").status, "verified"); eq(offCalls.length, 3);
    offCalls.length = 0; const r2 = await verifyReport({ subject_type: "product", subject: "3017620422004" }, M()); eq(r2.checks.find((x) => x.id === "gtin_check_digit").status, "contradictory"); eq(offCalls.length, 0); eq(r2.overall_assessment, "contradictions_found");
    const r3 = await verifyReport({ subject_type: "product", subject: "3017620422003", brand: "Acme" }, M()); eq(r3.checks.find((x) => x.id === "brand_consistency").status, "contradictory");
    const r4 = await verifyReport({ subject_type: "product", subject: "0012345678905" }, M()); eq(r4.checks.find((x) => x.id === "open_product_db").status, "unverified");
  });
  await t("supplier matching: exact class -> sourced candidates, no prices/stock invented", async () => {
    sparqlCalls.length = 0; const r = await supplierMatch({ requirement: "need 50 industrial robots", limit: 5 }, M());
    eq(r.matched_class.wikidata_id, "Q1128980"); eq(r.matched_class.generalized, false); ok(r.candidate_count >= 2); const k = r.candidates.find((x) => x.name === "KUKA"); ok(k && k.source_url === "https://www.wikidata.org/wiki/Q1"); eq(k.confidence.level, "medium"); eq(k.website, "https://www.kuka.com/");
    for (const c of r.candidates) { ok(c.missing_information.includes("pricing")); ok(!("price" in c) && !("inventory" in c) && !("stock" in c)); eq(c.verification_status, "source_reported_unverified"); }
    ok(r.missing_information.some((x) => /No prices/.test(x))); ok(r.sources.length >= 2 && r.sources.every((x) => x.retrieved_at)); eq(sparqlCalls.length, 2);
  });
  await t("supplier matching: generalized class is flagged and confidence-capped; junk comune hit skipped", async () => { const r = await supplierMatch({ requirement: "100 industrial drones" }, M()); eq(r.matched_class.wikidata_id, "Q484000"); eq(r.matched_class.generalized, true); ok(r.matched_class.generalization_note); ok(r.candidates.every((c) => c.confidence.score <= 0.3)); eq(r.confidence.level, "low"); });
  await t("supplier matching: unmatched requirement -> no_candidates, nothing guessed", async () => { sparqlCalls.length = 0; const r = await supplierMatch({ requirement: "xyzzy gizmo" }, M()); eq(r.verification_status, "no_candidates"); eq(r.candidate_count, 0); eq(sparqlCalls.length, 0); eq(r.confidence.level, "none"); });
  await t("supplier matching: requirementTerms strips quantities/filler", async () => { eq(requirementTerms("Need 50 industrial robots")[0], "industrial robots"); eq(requirementTerms("robotic arms for welding")[0], "robotic arms"); eq(requirementTerms("1000 pcs")?.length, 0); });
  await t("costActual: margin = price - estimate, prospective fee shown separately", async () => { const m = { t0: Date.now() - 1500, calls: [{ name: "x", status: 200, ms: 5 }] }; const c = costActual(m, "0.10"); ok(c.wall_ms >= 1500); eq(c.upstream_calls, 1); ok(Number(c.est_cost_usd) > 0 && Number(c.est_cost_usd) < 0.0001); ok(Number(c.contribution_margin_usd) < 0.10 && Number(c.contribution_margin_usd) > 0.0999); ok(Number(c.margin_after_prospective_facilitator_fee_usd) < Number(c.contribution_margin_usd)); eq(c.actual_billed_usd, "0.00000000"); });

  // paid flow for the new services
  {
    let pn2 = 0; const PAY_TO = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1", PAYER = "0x0D261F5e6aC7488741df29F574e84458234347F6";
    const penv = { ...env, PAYMENTS_MODE: "testnet", PAY_TO };
    const pc = async (path, body, headers = {}, e = penv) => { const req = new Request("https://test.local" + path, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.7.${Math.floor(pn2 / 250)}.${pn2++ % 250}`, ...headers }, body: JSON.stringify(body) }); const pending = []; const r = await worker.fetch(req, e, { waitUntil: (p) => pending.push(p) }); await Promise.all(pending); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, headers: r.headers }; };
    const mk = (i, value) => { const now = Math.floor(Date.now() / 1000); return Buffer.from(JSON.stringify({ x402Version: 1, scheme: "exact", network: "base-sepolia", payload: { signature: "0x" + "ab".repeat(65), authorization: { from: PAYER, to: PAY_TO, value, validAfter: String(now - 600), validBefore: String(now + 60), nonce: "0x" + (1000 + i).toString(16).padStart(64, "0") } } })).toString("base64"); };
    const okFac = (path) => new Response(JSON.stringify(path.endsWith("verify") ? { isValid: true, payer: PAYER } : { success: true, transaction: "0x" + "ef".repeat(32), network: "base-sepolia", payer: PAYER }), { status: 200 });
    const V = { subject_type: "supplier", subject: "Boston Dynamics", website: "bostondynamics.com" }, Qs = { service: "supplier_matching", requirement: "industrial robots", limit: 3 };
    await t("pay/verify: no payment -> x402 402 for $0.10 with endpoint resource", async () => { const r = await pc("/v1/verification/check", V); eq(r.status, 402); eq(r.json.x402Version, 2); eq(r.json.accepts[0].amount, "100000"); eq(r.json.accepts[0].resource, "https://test.local/v1/verification/check"); ok(r.json.accepts[0].outputSchema.input.method === "POST" && r.json.accepts[0].description); });
    await t("pay/verify: underpaying ($0.05 for a $0.10 service) rejected before facilitator", async () => { facCalls.length = 0; const r = await pc("/v1/verification/check", V, { "x-payment": mk(1, "50000") }); eq(r.status, 402); ok(/value/.test(r.json.error)); eq(facCalls.length, 0); });
    let vr;
    await t("pay/verify: paid -> report + cost_actual + receipt; row in request_costs", async () => {
      facCalls.length = 0; facStub = okFac; const r = await pc("/v1/verification/check", V, { "x-payment": mk(2, "100000") }); eq(r.status, 200); eq(facCalls.join(","), "/facilitator/verify,/facilitator/settle");
      ok(r.headers.get("x-payment-response")); eq(r.json.service_id, "basic_verification"); eq(r.json.overall_assessment, "corroborated_by_multiple_sources"); const c = r.json.receipt.cost_actual; ok(c.wall_ms >= 0); ok(c.upstream_calls >= 10, "calls " + c.upstream_calls); ok(c.upstream.some((u) => u.name === "facilitator_settle")); ok(Number(c.contribution_margin_usd) > 0.099);
      eq(r.json.receipt.payment.amount_atomic, "100000"); eq(r.json.receipt.charged.amount, "0.10"); vr = r.json.receipt; (globalThis.__paidBodies ||= []).push(r.json);
      const rc = await env.DB.prepare("SELECT * FROM request_costs WHERE tx_id=?").bind(vr.transaction_id).first(); eq(rc.service_id, "basic_verification"); eq(rc.upstream_calls, c.upstream_calls); eq(rc.price_usd, "0.10");
      eq((await env.DB.prepare("SELECT est_cost_usd FROM transactions WHERE id=?").bind(vr.transaction_id).first()).est_cost_usd, c.est_cost_usd);
    });
    await t("pay/verify: replay -> 409, no re-run", async () => { webCalls.length = 0; const r = await pc("/v1/verification/check", V, { "x-payment": mk(2, "100000") }); errCode(r, 409, "payment_already_used"); eq(webCalls.length, 0); });
    await t("pay/verify: validation errors happen before payment handling (offer, bad website, advanced stub)", async () => {
      facCalls.length = 0; const h = { "x-payment": mk(3, "100000") };
      errCode(await pc("/v1/verification/check", { subject_type: "offer", subject: "Some offer" }, h), 422, "invalid_parameter"); errCode(await pc("/v1/verification/check", { ...V, website: "http://127.0.0.1:8080" }, h), 422, "invalid_parameter");
      const a = await pc("/v1/verification/check", { ...V, tier: "advanced" }, h); eq(a.status, 402); eq(a.json.error.payment.enabled, false); eq(facCalls.length, 0);
    });
    await t("pay/verify: verification in demo mode (payments off) stays a stub, never free", async () => { const r = await pc("/v1/verification/check", V, {}, env); eq(r.status, 402); eq(r.json.error.payment.enabled, false); });
    await t("pay/supplier: no payment -> x402 402 for $0.25 on the quote endpoint", async () => { const r = await pc("/v1/transactions/quote", Qs); eq(r.status, 402); eq(r.json.x402Version, 2); eq(r.json.accepts[0].amount, "250000"); eq(r.json.accepts[0].resource, "https://test.local/v1/transactions/quote"); });
    let sr;
    await t("pay/supplier: paid -> candidates + cost_actual; replay -> 409", async () => {
      facStub = okFac; const h = { "x-payment": mk(4, "250000") }; const r = await pc("/v1/transactions/quote", Qs, h); eq(r.status, 200); eq(r.json.service_id, "supplier_matching"); ok(r.json.candidates.length >= 2); eq(r.json.receipt.cost_actual.upstream_calls >= 2, true); ok(Number(r.json.receipt.contribution_margin_usd) > 0.249); sr = r.json.receipt; (globalThis.__paidBodies ||= []).push(r.json);
      errCode(await pc("/v1/transactions/quote", Qs, h), 409, "payment_already_used");
    });
    await t("pay/supplier: upstream SPARQL failure -> 502 before settle, payer not charged", async () => {
      const real = globalThis.fetch; facCalls.length = 0; facStub = okFac;
      globalThis.fetch = async (url, init) => { if (new URL(String(url)).hostname === "query.wikidata.org") return new Response("x", { status: 500 }); return real(url, init); };
      try { const r = await pc("/v1/transactions/quote", Qs, { "x-payment": mk(5, "250000") }); errCode(r, 502, "upstream_error"); eq(facCalls.join(","), "/facilitator/verify"); } finally { globalThis.fetch = real; }
    });
    await t("pay/quote_preparation stays a stub; limit validation", async () => { const r = await pc("/v1/transactions/quote", { service: "quote_preparation", requirement: "50 drones" }, { "x-payment": mk(6, "2000000") }); eq(r.status, 402); eq(r.json.error.payment.enabled, false); errCode(await pc("/v1/transactions/quote", { ...Qs, limit: 99 }), 422, "invalid_parameter"); });
    await t("pay: pricing shows measured cost per service and 13 enabled services", async () => {
      const res = await worker.fetch(new Request("https://test.local/v1/pricing", { headers: { "cf-connecting-ip": "10.6.0.1" } }), penv, { waitUntil() {} }); const j = await res.json();
      eq(j.prices.filter((x) => x.enabled).map((x) => x.service_id).sort().join(","), "api_status,bank_lookup,basic_lookup,basic_verification,buoy_observations,clinical_trials,company_filings,consumer_complaints,currency_convert,cyber_threats,disaster_declarations,doi_lookup,drug_safety,economic_indicators,email_validate,federal_register,hazards,id_validate,ill_availability,ill_request_packet,ill_search,news_events,nih_grants,port_conditions,product_recalls,river_levels,space_weather,supplier_matching,time_lookup,trade_rules,transport_disruptions,treasury_rates,unit_convert,url_inspect,usaspending_awards,vehicle_complaints,vehicle_recalls,weather_alerts,web_check"); ok(j.prices.find((x) => x.service_id === "basic_verification").measured.avg_wall_ms >= 0 && !("paid_requests_measured" in j.prices.find((x) => x.service_id === "basic_verification").measured)); ok(Number(j.prices.find((x) => x.service_id === "supplier_matching").measured.avg_contribution_margin_usd) > 0.249);
    });
    await t("pay: receipts for new services readable via GET /v1/transactions/{id}", async () => { for (const rc of [vr, sr]) { const res = await worker.fetch(new Request(`https://test.local/v1/transactions/${rc.transaction_id}`, { headers: { authorization: `Bearer ${rc.token}`, "cf-connecting-ip": "10.6.0.2" } }), penv, { waitUntil() {} }); const j = await res.json(); eq(res.status, 200); eq(j.payment.status, "settled"); eq(j.status, "completed"); } });
    await t("v0.4 contract: every paid response carries verification_status, sources, retrieved_at, limitations, disclaimer, legal links, refund note", async () => {
      const bodies = globalThis.__paidBodies || []; eq(bodies.length >= 3, true, "paid bodies captured " + bodies.length);
      for (const b of bodies) { ok(typeof b.verification_status === "string" && b.verification_status, "vs " + b.service_id); ok(Array.isArray(b.sources) && b.sources.length, "sources " + b.service_id); ok(b.sources.every((x) => x.url && x.retrieved_at), "source url+retrieved_at " + b.service_id); ok(!isNaN(Date.parse(b.retrieved_at)), "retrieved_at"); ok(Array.isArray(b.limitations) && b.limitations.length >= 2); ok(/without warranty/.test(b.disclaimer) && /not legal, financial/.test(b.disclaimer)); ok(/\/v1\/terms$/.test(b.legal.terms) && /\/v1\/privacy$/.test(b.legal.privacy)); ok(/DRAFT/.test(b.legal.status)); ok(b.receipt.refund && /refund/i.test(b.receipt.refund.summary) && b.receipt.refund.reference.settlement_tx); }
      ok(bodies.some((b) => b.service_id === "basic_verification" && /^evidence_/.test(b.verification_status)), "verification status derived from overall_assessment");
    });
    await t("openapi/mcp/catalog describe Phase C services", async () => {
      const res = await worker.fetch(new Request("https://test.local/openapi.json", { headers: { "cf-connecting-ip": "10.6.0.3" } }), penv, { waitUntil() {} }); const o = await res.json(); ok(o.info.description.includes("basic_verification")); ok(o.paths["/v1/verification/check"].post.requestBody.content["application/json"].schema.properties.website); ok(o.paths["/v1/transactions/quote"].post.parameters[0].name === "X-PAYMENT");
      const m = await (await worker.fetch(new Request("https://test.local/.well-known/mcp.json", { headers: { "cf-connecting-ip": "10.6.0.4" } }), penv, { waitUntil() {} })).json(); ok(/x402-gated/.test(m.tools.find((x) => x.name === "verification_check").description));
      const c = await (await worker.fetch(new Request("https://test.local/v1/services", { headers: { "cf-connecting-ip": "10.6.0.5" } }), penv, { waitUntil() {} })).json(); eq(c.services.filter((x) => x.availability === "x402_testnet").length, 39);
    });
  }
}

console.log(`\n${live ? "LIVE" : "OFFLINE"} RESULTS: ${pass} passed, ${fail} failed`); if (fail) console.log("Failed:", failures.join("; ")); process.exit(fail ? 1 : 0);
