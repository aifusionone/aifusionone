// Offline tests for the config-flagged Base MAINNET mode. No network, no real money: facilitator + Wikidata are stubbed.
// Usage: node test/mainnet-config.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { paymentsMode, mainnetConfigProblems, NETWORKS, MAINNET_CONFIRM_PHRASE, __resetIsolateState } from "../src/worker.js";

let pass = 0, fail = 0; const failures = [];
const t = async (name, fn) => { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; failures.push(name); console.log("FAIL", name, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

const RECV = "0x117B9c82E4c51a59E06e23683423Af3Ad746Cf6C", PAYER = "0x27bf8dE0B490c01b004fB4afbc0CB5f91148Bf39";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", TEST_RECV = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1", PAYAI = "https://facilitator.payai.network";
const MAINNET = { PAYMENTS_MODE: "mainnet", PAY_TO: RECV, FACILITATOR_URL: PAYAI, MAINNET_CONFIRM: MAINNET_CONFIRM_PHRASE, MAINNET_COPY_REVIEWED: "1" };

const db = new DatabaseSync(":memory:"); db.exec(readFileSync(new URL("../src/schema.sql", import.meta.url), "utf8"));
const DB = { prepare: (sql) => { let args = []; const st = db.prepare(sql); const o = { bind: (...a) => { args = a; return o; }, run: async () => { st.run(...args); return {}; }, first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }) }; return o; } };
const facCalls = []; let facMode = "ok";
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === "facilitator.payai.network" || u.hostname === "x402.org") {
    const body = JSON.parse(init.body); facCalls.push({ url: String(url), reqNetwork: body.paymentRequirements.network, asset: body.paymentRequirements.asset });
    if (u.pathname.endsWith("/verify")) return new Response(JSON.stringify(facMode === "underfunded" ? { isValid: false, invalidReason: "invalid_exact_evm_insufficient_balance", payer: PAYER } : { isValid: true, payer: PAYER }), { status: 200 });
    return new Response(JSON.stringify({ success: true, transaction: "0x" + "ab".repeat(32), network: "base", payer: PAYER }), { status: 200 });
  }
  if (u.hostname === "www.wikidata.org") {
    const a = u.searchParams.get("action");
    if (a === "wbsearchentities") return new Response(JSON.stringify({ search: [{ id: "Q2298325", label: "Boston Dynamics", description: "robotics company", match: { type: "label", text: "Boston Dynamics" } }] }), { status: 200 });
    if (u.searchParams.get("props") === "labels") return new Response(JSON.stringify({ entities: {} }), { status: 200 });
    return new Response(JSON.stringify({ entities: { Q2298325: { labels: { en: { value: "Boston Dynamics" } }, descriptions: { en: { value: "robotics company" } }, claims: {} } } }), { status: 200 });
  }
  throw new Error("unexpected network call in offline test: " + u.hostname);
};
let ipn = 0;
const call = async (path, body, env, headers = {}, method = "POST") => {
  const req = new Request("https://test.local" + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), "cf-connecting-ip": `10.55.${Math.floor(ipn / 250)}.${ipn++ % 250}`, ...headers }, body: body ? JSON.stringify(body) : undefined });
  const pend = []; const r = await worker.fetch(req, { DB, ...env }, { waitUntil: (p) => pend.push(p) }); await Promise.all(pend);
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, headers: r.headers, text };
};
let nn = 5000;
const xpay = (o = {}, top = {}) => { const now = Math.floor(Date.now() / 1000); return Buffer.from(JSON.stringify({ x402Version: 1, scheme: "exact", network: "base", payload: { signature: "0x" + "cd".repeat(65), authorization: { from: PAYER, to: RECV, value: "50000", validAfter: String(now - 600), validBefore: String(now + 60), nonce: "0x" + (nn++).toString(16).padStart(64, "0"), ...o } }, ...top })).toString("base64"); };
const Q = { query: "Boston Dynamics", limit: 1 };

await t("constants: Base mainnet network, Circle USDC address is the real 42-char address", async () => {
  eq(NETWORKS.mainnet.network, "base"); eq(NETWORKS.mainnet.chainId, 8453); eq(NETWORKS.mainnet.asset, USDC_BASE); eq(NETWORKS.mainnet.asset.length, 42); ok(/^0x[0-9a-fA-F]{40}$/.test(NETWORKS.mainnet.asset)); eq(NETWORKS.mainnet.eip712.name, "USD Coin"); eq(NETWORKS.mainnet.eip712.version, "2");
  eq(NETWORKS.testnet.network, "base-sepolia"); eq(NETWORKS.testnet.asset, "0x036CbD53842c5426634e7929541eC2318f3dCF7e");
});
await t("mode gating: testnet unchanged; mainnet only with ALL flags; everything else fails closed to 'off'", async () => {
  eq(paymentsMode({ PAYMENTS_MODE: "testnet", PAY_TO: TEST_RECV }), "testnet"); eq(paymentsMode({ PAYMENTS_MODE: "testnet" }), "off"); eq(paymentsMode({}), "off");
  eq(paymentsMode(MAINNET), "mainnet"); eq(mainnetConfigProblems(MAINNET).length, 0);
  for (const [k, v] of [["MAINNET_CONFIRM", undefined], ["MAINNET_CONFIRM", "yes"], ["MAINNET_COPY_REVIEWED", undefined], ["MAINNET_COPY_REVIEWED", "0"], ["FACILITATOR_URL", undefined], ["FACILITATOR_URL", "http://insecure.example"], ["FACILITATOR_URL", "https://x402.org/facilitator"], ["PAY_TO", undefined], ["PAY_TO", "0x123"], ["PAY_TO", TEST_RECV], ["PAY_TO", "0x0D261F5e6aC7488741df29F574e84458234347F6"], ["PAY_TO", PAYER], ["PAYMENTS_MODE", "MAINNET"], ["PAYMENTS_MODE", "live"]]) {
    const e = { ...MAINNET }; if (v === undefined) delete e[k]; else e[k] = v; eq(paymentsMode(e), "off", `${k}=${v}`);
  }
});
await t("misconfigured mainnet: health lists problems, paid endpoint is a stub that accepts no payment", async () => {
  const bad = { ...MAINNET, MAINNET_COPY_REVIEWED: undefined }; delete bad.MAINNET_COPY_REVIEWED; facCalls.length = 0;
  const h = await call("/v1/health", null, bad, {}, "GET"); eq(h.json.payments_mode, "off"); eq(h.json.payments_enabled, false); ok(h.json.mainnet_config_problems.some((x) => /MAINNET_COPY_REVIEWED/.test(x)));
  const before = db.prepare("SELECT COUNT(*) AS n FROM payments").get().n; const r = await call("/v1/intelligence/search", Q, bad, { "x-payment": xpay() }); eq(r.json.mode, "demo"); eq(facCalls.length, 0); eq(db.prepare("SELECT COUNT(*) AS n FROM payments").get().n, before); // falls back to the free demo: nothing charged, facilitator never called
  const v = await call("/v1/verification/check", { subject_type: "supplier", subject: "Acme Robotics" }, bad, { "x-payment": xpay({ value: "100000" }) }); eq(v.status, 402); eq(v.json.error.payment.enabled, false); eq(facCalls.length, 0);
});
await t("mainnet 402 challenge: network base, Circle USDC on Base, USD Coin domain, new receiver, price, resource", async () => {
  const r = await call("/v1/intelligence/search", Q, MAINNET); eq(r.status, 402); eq(r.json.x402Version, 2); const a = r.json.accepts[0];
  eq(a.scheme, "exact"); eq(a.network, "eip155:8453"); eq(a.asset, USDC_BASE); eq(a.payTo, RECV); eq(a.amount, "50000"); eq(a.resource, "https://test.local/v1/intelligence/search"); eq(a.extra.name, "USD Coin"); eq(a.extra.version, "2");
  eq(r.json.payments_mode, "mainnet"); ok(r.json.payment_notice && !r.json.testnet_notice); ok(!/no real value|testnet|sepolia/i.test(JSON.stringify(a)), "no testnet wording in a mainnet challenge");
});
await t("mainnet health/pricing/services report mainnet and enabled paid services", async () => {
  const h = await call("/v1/health", null, MAINNET, {}, "GET"); eq(h.json.payments_mode, "mainnet"); eq(h.json.mode, "mainnet"); eq(h.json.payments_enabled, true); eq(h.json.payment_protocols.x402, "mainnet"); eq(h.json.mainnet_config_problems, undefined);
  const p = await call("/v1/pricing", null, MAINNET, {}, "GET"); const b = p.json.prices.find((x) => x.service_id === "basic_lookup"); eq(b.enabled, true); eq(b.payment.mode, "mainnet"); eq(b.payment.protocols[0].network, "base"); eq(b.payment.protocols[0].asset, USDC_BASE); eq(b.payment.protocols[0].facilitator, PAYAI); ok(!/no real value/i.test(b.payment.note));
});
await t("mainnet rejects base-sepolia payments; testnet mode rejects base payments (no cross-network replay)", async () => {
  facCalls.length = 0; const r = await call("/v1/intelligence/search", Q, MAINNET, { "x-payment": xpay({}, { network: "base-sepolia" }) }); eq(r.status, 402); eq(r.json.error, "invalid_x_payment_header");
  const r2 = await call("/v1/intelligence/search", Q, { PAYMENTS_MODE: "testnet", PAY_TO: TEST_RECV }, { "x-payment": xpay() }); eq(r2.status, 402); eq(r2.json.error, "invalid_x_payment_header"); eq(facCalls.length, 0);
});
await t("mainnet precheck: wrong recipient, underpay, OVERPAY, expired and too-long-lived authorizations all rejected before the facilitator", async () => {
  facCalls.length = 0; const now = Math.floor(Date.now() / 1000);
  for (const [o, re] of [[{ to: "0x" + "22".repeat(20) }, /recipient/], [{ to: TEST_RECV }, /recipient/], [{ value: "49999" }, /value/], [{ value: "50001" }, /value/], [{ value: "5000000" }, /value/], [{ validBefore: String(now - 5) }, /valid_before/], [{ validBefore: String(now + 86400) }, /valid_before/], [{ validAfter: String(now + 600) }, /valid_after/]]) {
    const r = await call("/v1/intelligence/search", Q, MAINNET, { "x-payment": xpay(o) }); eq(r.status, 402); ok(re.test(r.json.error), JSON.stringify(o) + " -> " + r.json.error);
  }
  eq(facCalls.length, 0);
});
await t("mainnet underfunded payment: facilitator verdict relayed, nothing recorded, no data", async () => {
  facMode = "underfunded"; facCalls.length = 0; const before = db.prepare("SELECT COUNT(*) AS n FROM payments").get().n;
  const r = await call("/v1/intelligence/search", Q, MAINNET, { "x-payment": xpay() }); eq(r.status, 402); eq(r.json.error, "invalid_exact_evm_insufficient_balance"); eq(r.json.results, undefined);
  eq(facCalls.length, 1); ok(facCalls[0].url.startsWith(PAYAI + "/verify")); eq(db.prepare("SELECT COUNT(*) AS n FROM payments").get().n, before); facMode = "ok";
});
let rc, hdr;
await t("mainnet paid flow: verify+settle at PayAI, base/USDC requirements, then data + receipt + X-PAYMENT-RESPONSE", async () => {
  facCalls.length = 0; hdr = xpay(); const r = await call("/v1/intelligence/search", Q, MAINNET, { "x-payment": hdr }); eq(r.status, 200, r.text.slice(0, 200));
  eq(facCalls.map((c) => c.url.replace(PAYAI, "")).join(","), "/verify,/settle"); ok(facCalls.every((c) => c.reqNetwork === "base" && c.asset === USDC_BASE));
  const xr = JSON.parse(Buffer.from(r.headers.get("x-payment-response"), "base64").toString()); eq(xr.success, true); eq(xr.network, "base"); eq(xr.transaction, "0x" + "ab".repeat(32));
  eq(r.json.mode, "mainnet"); ok(r.json.results.length === 1); rc = r.json.receipt; const pay = rc.payment;
  eq(pay.mode, "mainnet"); eq(pay.network, "base"); eq(pay.asset, USDC_BASE); eq(pay.asset_symbol, "USDC"); eq(pay.pay_to, RECV); eq(pay.amount_atomic, "50000"); eq(pay.explorer_url, "https://basescan.org/tx/0x" + "ab".repeat(32)); eq(pay.facilitator, PAYAI);
  eq(rc.charged.currency, "USDC"); eq(rc.charged.real_money, true); eq(rc.refund.testnet_note, undefined); ok(r.json.restrictions.some((x) => /^PAID: paid with USDC on Base/.test(x))); ok(!r.json.restrictions.some((x) => /TESTNET: paid/.test(x)));
  const row = db.prepare("SELECT * FROM payments WHERE tx_id=?").get(rc.transaction_id); eq(row.network, "base"); eq(row.asset, USDC_BASE); eq(row.status, "settled"); eq(row.pay_to, RECV); ok(row.replay_key.startsWith("base:"), row.replay_key);
  const tx = db.prepare("SELECT mode,status,charged_usd FROM transactions WHERE id=?").get(rc.transaction_id); eq(tx.mode, "mainnet"); eq(tx.status, "completed"); eq(tx.charged_usd, "0.05");
  eq(db.prepare("SELECT mode FROM request_costs WHERE tx_id=?").get(rc.transaction_id).mode, "mainnet");
});
await t("mainnet replay: same authorization -> 409 payment_already_used, no facilitator call; receipt readable with its token", async () => {
  facCalls.length = 0; const r = await call("/v1/intelligence/search", Q, MAINNET, { "x-payment": hdr }); eq(r.status, 409); eq(r.json.error.code, "payment_already_used"); eq(facCalls.length, 0); eq(r.json.results, undefined);
  const g = await call(`/v1/transactions/${rc.transaction_id}`, null, MAINNET, { authorization: `Bearer ${rc.token}` }, "GET"); eq(g.status, 200); eq(g.json.payment.network, "base"); eq(g.json.payment.settlement_tx, "0x" + "ab".repeat(32)); ok(g.json.payment.explorer_url.startsWith("https://basescan.org/tx/"));
});
await t("mainnet replay key is network-scoped: same payer+nonce on testnet is a different key", async () => {
  const mainKey = db.prepare("SELECT replay_key FROM payments WHERE tx_id=?").get(rc.transaction_id).replay_key; ok(!mainKey.startsWith("base-sepolia:"));
});
await t("mainnet verification ($0.10) and supplier matching ($0.25) challenge with their own atomic price on base", async () => {
  const v = await call("/v1/verification/check", { subject_type: "supplier", subject: "Acme Robotics" }, MAINNET); eq(v.status, 402); eq(v.json.accepts[0].amount, "100000"); eq(v.json.accepts[0].network, "eip155:8453"); eq(v.json.accepts[0].asset, USDC_BASE);
  const s = await call("/v1/transactions/quote", { service: "supplier_matching", requirement: "industrial robots" }, MAINNET); eq(s.status, 402); eq(s.json.accepts[0].amount, "250000"); eq(s.json.accepts[0].resource, "https://test.local/v1/transactions/quote");
  const q = await call("/v1/transactions/quote", { service: "quote_preparation", requirement: "robots" }, MAINNET, { "x-payment": xpay({ value: "2000000" }) }); eq(q.status, 402); eq(q.json.error.payment.enabled, false); // unbuilt service never takes money, even on mainnet
});
await t("testnet default is unchanged byte-for-byte in the challenge shape", async () => {
  const r = await call("/v1/intelligence/search", Q, { PAYMENTS_MODE: "testnet", PAY_TO: TEST_RECV }); const a = r.json.accepts[0]; eq(a.network, "eip155:84532"); eq(a.asset, "0x036CbD53842c5426634e7929541eC2318f3dCF7e"); eq(a.extra.name, "USDC"); eq(r.json.payments_mode, "testnet"); ok(r.json.testnet_notice); ok(/TESTNET/.test(a.description));
});
await t("v0.10.4 daily safety cap: at the cap a valid mainnet payment gets 503 daily_payment_cap_reached before any facilitator call; below it settles", async () => {
  const n = db.prepare("SELECT COUNT(*) n FROM payments WHERE network='base' AND ts>=? AND status IN ('claimed','settled','settle_unknown')").get(new Date().toISOString().slice(0, 10)).n; ok(n >= 1);
  facCalls.length = 0; const r = await call("/v1/intelligence/search", Q, { ...MAINNET, MAINNET_DAILY_MAX_SETTLEMENTS: String(n) }, { "x-payment": xpay() }); eq(r.status, 503); eq(r.json.error.code, "daily_payment_cap_reached"); eq(facCalls.length, 0); eq(r.json.results, undefined);
  const r2 = await call("/v1/intelligence/search", Q, { ...MAINNET, MAINNET_DAILY_MAX_SETTLEMENTS: String(n + 1) }, { "x-payment": xpay() }); eq(r2.status, 200, r2.text.slice(0, 200));
  const t4 = await call("/v1/intelligence/search", Q, { ...MAINNET }, { "x-payment": xpay() }); eq(t4.status, 200); // default cap 5000
});
await t("v0.12.3 settlement cap counts only settled/settle_unknown/fresh claims, never failed or stale claimed rows", async () => {
  const day = new Date().toISOString().slice(0, 10), real = db.prepare("SELECT COUNT(*) n FROM payments WHERE network='base' AND ts>=? AND status IN ('settled','settle_unknown')").get(day).n;
  const old = new Date(Math.max(Date.parse(day + "T00:00:01Z"), Date.now() - 600000)).toISOString();
  for (const [i, st] of [[1, "failed"], [2, "failed"], [3, "claimed"]]) db.prepare("INSERT INTO payments (id,replay_key,ts,tx_id,service_id,protocol,network,asset,payer,pay_to,amount_atomic,status,facilitator_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run("pay_cap" + i, "base:cap" + i, old, "txn_cap" + i, "basic_lookup", "x402", "base", USDC_BASE, "0x1", "0x2", "50000", st, "{}");
  const r = await call("/v1/intelligence/search", Q, { ...MAINNET, MAINNET_DAILY_MAX_SETTLEMENTS: String(real + 1) }, { "x-payment": xpay() }); eq(r.status, 200, r.text.slice(0, 200));
  const r2 = await call("/v1/intelligence/search", Q, { ...MAINNET, MAINNET_DAILY_MAX_SETTLEMENTS: String(real + 1) }, { "x-payment": xpay() }); eq(r2.status, 503); eq(r2.json.error.code, "daily_payment_cap_reached");
});
await t("v0.10.4 kill switch off: payments off, nothing charged, free trial still works", async () => {
  facCalls.length = 0; const r = await call("/v1/intelligence/search", Q, { ...MAINNET, PAYMENTS_KILL_SWITCH: "off" }, { "x-payment": xpay() }); ok(r.status !== 200 || (r.json.mode === "demo" && !(r.json.receipt && r.json.receipt.payment)), "no paid receipt"); eq(facCalls.length, 0);
  const h = await call("/v1/health", null, { ...MAINNET, PAYMENTS_KILL_SWITCH: "off" }, {}, "GET"); eq(h.json.payments_mode, "off");
  const tr = await call("/v1/intelligence/search", { ...Q, trial: true }, { ...MAINNET, PAYMENTS_KILL_SWITCH: "off" }); ok(tr.status === 200, "trial/demo works: " + tr.status);
});
await t("v0.10.4 kill switch testnet: challenge flips to base-sepolia, test USDC, testnet payTo, x402.org", async () => {
  const r = await call("/v1/intelligence/search", Q, { ...MAINNET, PAYMENTS_KILL_SWITCH: "testnet", TESTNET_PAY_TO: TEST_RECV }); eq(r.status, 402); const a = r.json.accepts[0]; eq(a.network, "eip155:84532"); eq(a.payTo, TEST_RECV); eq(a.asset, "0x036CbD53842c5426634e7929541eC2318f3dCF7e");
  const r2 = await call("/v1/intelligence/search", Q, { ...MAINNET, PAYMENTS_KILL_SWITCH: "testnet" }); ok(r2.status !== 402 || r2.json.accepts[0].network !== "base", "missing TESTNET_PAY_TO must never stay mainnet");
});
await t("v0.10.4 settlement mismatch (wrong network) withholds result as settle_unknown", async () => {
  const saved = globalThis.fetch; globalThis.fetch = async (url, init) => { const u = new URL(String(url)); if (u.pathname.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0x" + "ef".repeat(32), network: "base-sepolia", payer: PAYER }), { status: 200 }); return saved(url, init); };
  const r = await call("/v1/intelligence/search", Q, { ...MAINNET }, { "x-payment": xpay() }); globalThis.fetch = saved; eq(r.status, 503); eq(r.json.error.code, "payment_settlement_unknown"); eq(r.json.results, undefined);
});
await t("v0.10.6 GET/HEAD on paid routes = mainnet 402 (no facilitator call); /.well-known/x402 lists resources; 402index verify is plain text; openapi x-payment-info", async () => {
  facCalls.length = 0; const g = await call("/v1/data/hazards", null, MAINNET, {}, "GET"); eq(g.status, 402); eq(g.json.accepts[0].network, "eip155:8453"); eq(g.json.accepts[0].payTo, RECV); eq(g.json.accepts[0].asset, USDC_BASE); eq(facCalls.length, 0);
  const h = await call("/v1/intelligence/search", null, MAINNET, {}, "HEAD"); eq(h.status, 402); eq(h.text, "");
  const w = await call("/.well-known/x402", null, MAINNET, {}, "GET"); eq(w.status, 200); eq(w.json.version, 1); eq(w.json.resources.length, 39); ok(w.json.resources.every((u) => u.startsWith("https://theaiworldnetwork.com/v1/")));
  const v = await call("/.well-known/402index-verify.txt", null, MAINNET, {}, "GET"); eq(v.status, 200); ok(/^text\/plain/.test(v.headers.get("content-type"))); ok(/^[0-9a-f]{64}$/.test(v.text));
  const o = await call("/openapi.json", null, MAINNET, {}, "GET"); const pi = o.json.paths["/v1/data/hazards"].post["x-payment-info"]; eq(pi.price.amount, "0.05"); eq(pi.price.mode, "fixed"); eq(pi.price.currency, "USD"); ok(pi.protocols[0].x402); eq(o.json.paths["/v1/transactions/quote"].post["x-payment-info"].price.amount, "0.25"); eq(o.json.paths["/v1/verification/check"].post["x-payment-info"].price.amount, "0.10"); ok(o.json.info["x-guidance"].length > 50);
});
const xpay2 = (o = {}, acc = {}) => { const now = Math.floor(Date.now() / 1000); return Buffer.from(JSON.stringify({ x402Version: 2, accepted: { scheme: "exact", network: "eip155:8453", amount: "50000", asset: USDC_BASE, payTo: RECV, maxTimeoutSeconds: 60, extra: { name: "USD Coin", version: "2" }, ...acc }, payload: { signature: "0x" + "cd".repeat(65), authorization: { from: PAYER, to: RECV, value: "50000", validAfter: String(now - 600), validBefore: String(now + 60), nonce: "0x" + (nn++).toString(16).padStart(64, "0"), ...o } } })).toString("base64"); };
await t("v0.10.8 402 carries v1 body (outputSchema) + v2 PAYMENT-REQUIRED header (eip155:8453, USDC, payTo, bazaar)", async () => {
  const r = await call("/v1/data/hazards", { days: 2 }, MAINNET); eq(r.status, 402); const a = r.json.accepts[0]; eq(a.network, "eip155:8453"); ok(a.outputSchema && a.outputSchema.input && a.outputSchema.input.method === "POST" && a.outputSchema.input.example, "outputSchema.input"); ok("output" in a.outputSchema);
  const v2 = JSON.parse(Buffer.from(r.headers.get("payment-required"), "base64").toString()); eq(v2.x402Version, 2); const b = v2.accepts[0]; eq(b.network, "eip155:8453"); eq(b.asset, USDC_BASE); eq(b.payTo, RECV); eq(b.amount, "50000"); ok(v2.extensions && v2.extensions.bazaar, "bazaar ext"); eq(v2.resource.url, "https://test.local/v1/data/hazards");
  for (const [path, amt] of [["/v1/intelligence/search", "50000"], ["/v1/verification/check", "100000"], ["/v1/transactions/quote", "250000"]]) { const g = await call(path, null, MAINNET, {}, "GET"); eq(g.status, 402); const w = JSON.parse(Buffer.from(g.headers.get("payment-required"), "base64").toString()); eq(w.accepts[0].amount, amt); ok(g.json.accepts[0].outputSchema, "outputSchema " + path); }
  const e = await call("/v1/data/hazards", null, MAINNET, { "content-length": "0" }, "POST"); eq(e.status, 402);
});
await t("v0.10.8 v2 PAYMENT-SIGNATURE pays via PayAI with x402Version 2 body built from OUR requirements; PAYMENT-RESPONSE header; replay 409", async () => {
  facCalls.length = 0; const hdr = xpay2(); const r = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": hdr }); eq(r.status, 200, r.text.slice(0, 300)); ok(r.headers.get("payment-response")); ok(r.headers.get("x-payment-response")); eq(facCalls.length, 2); eq(facCalls[0].reqNetwork, "eip155:8453"); eq(facCalls[0].asset, USDC_BASE); ok(facCalls.every((c) => c.url.startsWith(PAYAI)));
  const pr = JSON.parse(Buffer.from(r.headers.get("payment-response"), "base64").toString()); eq(pr.network, "eip155:8453");
  const rr = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": hdr }); eq(rr.status, 409);
});
await t("v0.10.8 v2 rejects wrong payTo/amount/network before any facilitator call", async () => {
  facCalls.length = 0;
  const a = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": xpay2({}, { payTo: TEST_RECV }) }); eq(a.status, 402);
  const b = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": xpay2({ value: "10000" }, { amount: "10000" }) }); eq(b.status, 402);
  const c = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": xpay2({}, { network: "eip155:84532" }) }); eq(c.status, 402);
  const d = await call("/v1/intelligence/search", Q, MAINNET, { "payment-signature": xpay2({ to: TEST_RECV }) }); eq(d.status, 402);
  eq(facCalls.length, 0);
});
globalThis.fetch = realFetch;
console.log(`\nMAINNET-CONFIG RESULTS: ${pass} passed, ${fail} failed`); if (fail) console.log("Failed:", failures.join("; ")); process.exit(fail ? 1 : 0);
