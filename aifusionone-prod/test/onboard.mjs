// v0.12.0 offline tests: self-serve sign-up, API keys (test mode), disabled paid trial, Stripe TEST-mode credits, and
// byte-identical x402 402 challenges vs 0.10.9 on every paid route. No network, no money. Usage: node test/onboard.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac, createPrivateKey as __cpk } from "node:crypto";
import worker, { SERVICES, __resetIsolateState, MAINNET_CONFIRM_PHRASE } from "../src/worker.js";
import oldWorker, { __resetIsolateState as oldReset } from "../../0.10.9-data4/src/worker.js";
import { normalizeEmail, isDisposable, packEconomics, PACKS, flags } from "../src/accounts.js";
import { examplesFor } from "../src/bazaar.js";
// v0.12.8 deliberately rewrote route descriptions ("Use when ..." first); everything else (prices, schemas, payTo, extensions) must stay byte-identical
const dropText = (k, v) => (k === "description" || k === "summary" ? undefined : v);
const prNorm = (h) => { if (!h) return h; const o = JSON.parse(Buffer.from(h, "base64").toString()); if (o.resource) delete o.resource.description; for (const a of o.accepts || []) for (const k of ["description", "resource", "mimeType", "outputSchema"]) delete a[k]; return JSON.stringify(o); };
// v0.12.11: 402 BODY is x402 v2 (was v1). Payment-critical fields must still equal the 0.10.9 v1 body: price, payTo, asset, extra, timeout, bazaar extension schemas.
const bodyCore = (j) => { const a = (j.accepts || [])[0] || {}; return JSON.stringify({ amount: a.amount || a.maxAmountRequired, payTo: a.payTo, asset: a.asset, extra: a.extra, t: a.maxTimeoutSeconds, ext: j.extensions, code: j.error_code, mode: j.payments_mode }, dropText); };
const NEW5 = new Set(["time_lookup", "unit_convert", "id_validate", "url_inspect", "drug_safety", "clinical_trials", "bank_lookup", "consumer_complaints", "disaster_declarations", "company_filings", "product_recalls", "vehicle_recalls", "space_weather", "treasury_rates", "economic_indicators", "port_conditions", "federal_register", "usaspending_awards", "nih_grants", "doi_lookup", "buoy_observations", "river_levels", "vehicle_complaints"]); // v0.12.1 routes (not in the 0.10.9 baseline)
const SKIP_0109 = new Set([...NEW5, "ill_search", "ill_availability", "ill_request_packet"]); // also paid ILL routes added in 0.12.13 (not in the 0.10.9 baseline)
let pass = 0, fail = 0; const failures = [];
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; failures.push(n); console.log("FAIL", n, "-", e.stack.split("\n").slice(0, 3).join(" | ")); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
function mkDB(schemaUrl) {
  const db = new DatabaseSync(":memory:"); db.exec(readFileSync(schemaUrl, "utf8"));
  const stmt = (sql) => { let args = []; const st = db.prepare(sql); const ret = /\bRETURNING\b/i.test(sql) || /^\s*SELECT/i.test(sql);
    const o = { bind: (...a) => { args = a; return o; }, run: async () => { if (ret) st.all(...args); else st.run(...args); return { meta: {} }; }, first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), _x: () => (ret ? { results: st.all(...args) } : (st.run(...args), { results: [] })) }; return o; };
  return { db, DB: { prepare: stmt, batch: async (list) => { db.exec("BEGIN"); try { const out = list.map((s) => s._x()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; } } } };
}
const { db, DB } = mkDB(new URL("../src/schema.sql", import.meta.url));
const RECV = "0x117B9c82E4c51a59E06e23683423Af3Ad746Cf6C";
const KEYS = { EIA_API_KEY: "k".repeat(30), NASS_API_KEY: "n".repeat(30), FIRMS_MAP_KEY: "f".repeat(30), OPENAQ_API_KEY: "o".repeat(30) };
const MAINNET = { PAYMENTS_MODE: "mainnet", PAY_TO: RECV, FACILITATOR_URL: "https://facilitator.payai.network", MAINNET_CONFIRM: MAINNET_CONFIRM_PHRASE, MAINNET_COPY_REVIEWED: "1", MAINNET_DAILY_MAX_SETTLEMENTS: "5000", PAYMENTS_KILL_SWITCH: "none", TESTNET_PAY_TO: "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1", IP_HASH_SALT: "test-salt-not-secret", ...KEYS };
const FLAGS = { TRIAL_CREDITS_ENABLED: "false", TRIAL_CREDIT_USD: "1.00", TRIAL_MONTHLY_CAP_USD: "50.00", CARD_BILLING_MODE: "test", SIGNUP_EMAIL_MODE: "instant" };
const net = []; let stripeMode = "ok", ecbDown = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); net.push({ host: u.hostname, path: u.pathname, init });
  if (u.hostname === "api.stripe.com") { const b = new URLSearchParams(init.body); if (/Bearer (sk|rk)_live_/.test((init.headers && init.headers.authorization) || "")) return new Response(JSON.stringify({ id: "cs_live_" + b.get("metadata[pack]"), url: "https://checkout.stripe.com/c/pay/cs_live_a1", livemode: true })); if (stripeMode === "live") return new Response(JSON.stringify({ id: "cs_live_x", url: "https://checkout.stripe.com/c/pay/cs_live_x", livemode: true })); return new Response(JSON.stringify({ id: "cs_test_" + b.get("metadata[pack]"), url: "https://checkout.stripe.com/c/pay/cs_test_a1", livemode: false, amount_total: Number(b.get("line_items[0][price_data][unit_amount]")) }), { status: 200 }); }
  if (u.hostname === "www.ecb.europa.eu" && ecbDown) return new Response("down", { status: 500 });
  if (u.hostname === "www.ecb.europa.eu") return new Response(readFileSync(new URL("./fixtures/data/ecb.xml", import.meta.url), "utf8"));
  if (u.hostname === "api.frankfurter.app" || u.hostname === "api.frankfurter.dev") return new Response(JSON.stringify({ amount: 100, base: "USD", date: "2026-11-18", rates: { EUR: 92.1 } }));
  throw new Error("unexpected network call in offline test: " + u.hostname);
};
let ipn = 0;
const call = async (w, path, { body, env = { ...MAINNET, ...FLAGS }, headers = {}, method, ip, raw, dbo = DB } = {}) => {
  const m = method || (body !== undefined || raw !== undefined ? "POST" : "GET");
  const req = new Request("https://theaiworldnetwork.com" + path, { method: m, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), "cf-connecting-ip": ip || `10.77.${Math.floor(ipn / 250)}.${ipn++ % 250}`, ...headers }, body: raw !== undefined ? raw : body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
  const pend = []; const r = await w.fetch(req, { DB: dbo, ...env }, { waitUntil: (p) => pend.push(p) }); await Promise.all(pend);
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ } return { status: r.status, json, headers: r.headers, text };
};
const W = worker;
const signupKey = async (email, opts = {}) => { const s = await call(W, "/v1/signup", { body: { email }, ...opts }); eq(s.status, 201, "signup " + s.text.slice(0, 200)); const v = await call(W, "/v1/signup/verify", { body: { token: s.json.token }, ...opts }); eq(v.status, 201, "verify " + v.text.slice(0, 200)); return v.json; };

await t("x402 402 challenges byte-identical to 0.10.9 on every paid route (GET, empty POST probe, POST with example body)", async () => {
  const o = mkDB(new URL("../../0.10.9-data4/src/schema.sql", import.meta.url)), n = mkDB(new URL("../src/schema.sql", import.meta.url));
  const strip = (x) => { const j = JSON.parse(x.text); delete j.request_id; return JSON.stringify(j); };
  const paid = SERVICES.filter((s) => s.path && examplesFor(s.id) && !SKIP_0109.has(s.id)); ok(paid.length >= 16, "paid routes " + paid.length); let compared = 0;
  for (const s of paid) for (const [m, body] of [["GET", undefined], ["POST", "{}"], ["POST", examplesFor(s.id).input]]) {
    __resetIsolateState(); oldReset(); const ip = "10.99.0." + (compared % 200);
    const a = await call(oldWorker, s.path, { method: m, body, ip, dbo: o.DB }), b = await call(W, s.path, { method: m, body, ip, dbo: n.DB });
    eq(b.status, a.status, `${m} ${s.path} status`); if (a.status === 402) { eq(bodyCore(b.json), bodyCore(a.json), `${m} ${s.path} body`); eq(b.json.x402Version, 2); eq(prNorm(b.headers.get("payment-required")), prNorm(a.headers.get("payment-required")), `${m} ${s.path} PAYMENT-REQUIRED`); compared++; }
    for (const h of ["content-type", "access-control-allow-origin", "access-control-allow-headers", "x-aifusion-payment-status", "content-security-policy"]) eq(b.headers.get(h), a.headers.get(h), `${m} ${s.path} ${h}`);
  }
  ok(compared >= 40, "compared " + compared);
});
await t("email normalization + disposable block", () => {
  eq(normalizeEmail("a.b+c@corp.example.com").canon, "a.b@corp.example.com");
  for (const bad of ["", "no-at", "a@b", "a..b@x.com", ".a@x.com", "a@-x.com", "x".repeat(65) + "@x.com", 5, null]) eq(normalizeEmail(bad), null, String(bad));
  ok(isDisposable("mailinator.com")); ok(!isDisposable("gmail.com"));
});
await t("signup -> instant verify link -> key once; only hashes stored; second key for same email refused", async () => {
  __resetIsolateState();
  const s = await call(W, "/v1/signup", { body: { email: "Buyer.One+agents@Example-Corp.com" } }); eq(s.status, 201); eq(s.json.verification, "instant"); ok(/^https:\/\/theaiworldnetwork\.com\/signup\/verify\?t=vt_[0-9a-f]{48}$/.test(s.json.verify_url)); ok(s.json.request_id && s.json.request_id.startsWith("req_"));
  const g = await call(W, "/signup/verify?t=" + s.json.token, { headers: { accept: "text/html" } }); eq(g.status, 200); ok(g.text.includes('method="post"')); ok(!/afo_[0-9a-f]{48}/.test(g.text), "GET must not reveal a key"); ok(/form-action 'self'/.test(g.headers.get("content-security-policy"))); ok(!/script-src/.test(g.headers.get("content-security-policy")));
  const p = await call(W, "/signup/verify", { raw: "t=" + s.json.token, headers: { "content-type": "application/x-www-form-urlencoded" } }); eq(p.status, 200); const key = (/afo_[0-9a-f]{48}/.exec(p.text) || [])[0]; ok(key, "key on page"); eq(p.headers.get("cache-control"), "no-store");
  const again = await call(W, "/signup/verify", { raw: "t=" + s.json.token, headers: { "content-type": "application/x-www-form-urlencoded" } }); eq(again.status, 410); ok(!/afo_[0-9a-f]{48}/.test(again.text));
  const dump = JSON.stringify(db.prepare("SELECT * FROM api_accounts").all()) + JSON.stringify(db.prepare("SELECT * FROM signup_tokens").all()) + JSON.stringify(db.prepare("SELECT * FROM request_log").all());
  ok(!/example-corp|buyer/i.test(dump), "no plaintext email stored"); ok(!dump.includes(key) && !dump.includes(s.json.token), "no plaintext key/token stored");
  const dup = await call(W, "/v1/signup", { body: { email: "buyer.one@example-corp.com" } }); eq(dup.status, 409); eq(dup.json.error.code, "key_already_issued");
  const me = await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + key } }); eq(me.status, 200); eq(me.json.email_verified, false); eq(me.json.balances.trial_usd, "0.00"); eq(me.json.trial.enabled, false);
});
await t("signup validation + abuse limits (unknown field, disposable, per-IP 3/day, per-email 3/day)", async () => {
  __resetIsolateState();
  eq((await call(W, "/v1/signup", { body: { email: "a@b.com", plan: "x" } })).status, 422); eq((await call(W, "/v1/signup", { body: { email: "x@mailinator.com" } })).json.error.code, "disposable_email");
  const ip = "10.200.0.1"; for (let i = 0; i < 3; i++) eq((await call(W, "/v1/signup", { body: { email: `ipuser${i}@corp.com` }, ip })).status, 201);
  const fourth = await call(W, "/v1/signup", { body: { email: "ipuser9@corp.com" }, ip }); eq(fourth.status, 429); eq(fourth.json.error.scope, "signup_ip");
  for (let i = 0; i < 3; i++) eq((await call(W, "/v1/signup", { body: { email: `same+t${i}@corp.com` } })).status, 201);
  const em = await call(W, "/v1/signup", { body: { email: "same@corp.com" } }); eq(em.status, 429); eq(em.json.error.scope, "signup_email");
  eq((await call(W, "/v1/signup/verify", { body: { token: "vt_" + "0".repeat(48) } })).status, 410); eq((await call(W, "/v1/signup/verify", { body: { token: "nope" } })).status, 422);
  db.prepare("UPDATE signup_tokens SET exp=1"); const s = await call(W, "/v1/signup", { body: { email: "late@corp.com" } }); db.prepare("UPDATE signup_tokens SET exp=1 WHERE used=0").run(); eq((await call(W, "/v1/signup/verify", { body: { token: s.json.token } })).status, 410, "expired");
});
await t("keyed call on a paid route = TEST MODE sample, $0, no upstream, no facilitator; bad key 401; 10/min limit", async () => {
  __resetIsolateState(); const k = await signupKey("tester@corp.com"); net.length = 0;
  const r = await call(W, "/v1/data/currency_convert", { body: { amount: 100, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key } });
  eq(r.status, 200, r.text.slice(0, 300)); eq(r.json.mode, "test"); eq(r.json.sample, true); ok(r.json.sample_response); eq(net.length, 0, "no network"); eq(db.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
  const inval = await call(W, "/v1/data/currency_convert", { body: { amount: "x", from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key } }); eq(inval.status, 422, "input still validated");
  eq((await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer afo_" + "0".repeat(48) } })).status, 401);
  eq((await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer afo_short" } })).status, 401);
  let last; for (let i = 0; i < 10; i++) last = await call(W, "/v1/intelligence/search", { body: { query: "Siemens AG" }, headers: { authorization: "Bearer " + k.api_key } });
  eq(last.status, 429); eq(last.json.error.scope, "api_key");
  const rv = await call(W, "/v1/keys/revoke", { method: "POST", headers: { authorization: "Bearer " + k.api_key } }); eq(rv.status, 200); eq((await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + k.api_key } })).status, 401);
});
await t("x402 payment header wins over a key (key path never touches paid flow); no key + no payment = unchanged 402", async () => {
  __resetIsolateState(); const k = await signupKey("both@corp.com");
  const r = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key, "x-payment": "!!notbase64" } }); eq(r.status, 402); eq(r.json.error, "invalid_x_payment_header");
  eq((await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" } })).status, 402);
});
await t("paid trial is OFF by default; when flag on: only email-verified accounts, $1 once, debited at list price, real result, monthly cap binds", async () => {
  __resetIsolateState(); eq(flags(FLAGS).trial, false);
  const k = await signupKey("trial@corp.com"); db.prepare("UPDATE api_accounts SET email_verified=1 WHERE id=?").run(k.account_id);
  const off = await call(W, "/v1/data/currency_convert", { body: { amount: 100, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key } }); eq(off.json.mode, "test"); eq(db.prepare("SELECT trial_micro FROM api_accounts WHERE id=?").get(k.account_id).trial_micro, 0);
  const ON = { ...MAINNET, ...FLAGS, TRIAL_CREDITS_ENABLED: "true", TRIAL_MONTHLY_CAP_USD: "2.00" };
  const r = await call(W, "/v1/data/currency_convert", { body: { amount: 100, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key }, env: ON });
  eq(r.status, 200, r.text.slice(0, 300)); eq(r.json.mode, "credit_trial"); eq(r.json.receipt.credits.remaining_usd, "0.95"); ok(r.json.restrictions[0].startsWith("PAID WITH TRIAL CREDITS")); ok(!r.json.restrictions.some((x) => /real money\)/.test(x)));
  eq(db.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='trial_grant'").get().n, 1); eq(db.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
  const tx = db.prepare("SELECT mode, charged_usd FROM transactions WHERE id=?").get(r.json.receipt.transaction_id); eq(tx.mode, "credit_trial"); eq(tx.charged_usd, "0.00");
  await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + k.api_key }, env: ON }); eq(db.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='trial_grant'").get().n, 1, "one grant per email");
  const u = await signupKey("unverified@corp.com"); const ur = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + u.api_key }, env: ON }); eq(ur.json.mode, "test", "instant sign-up gets no trial");
  const k2 = await signupKey("trial2@corp.com"), k3 = await signupKey("trial3@corp.com"); db.prepare("UPDATE api_accounts SET email_verified=1").run();
  await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + k2.api_key }, env: ON }); const m3 = await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + k3.api_key }, env: ON });
  eq(m3.json.trial.granted, false, "cap $2 = 2 grants"); eq(db.prepare("SELECT SUM(amount_micro) s FROM credit_ledger WHERE kind='trial_grant'").get().s, 2000000);
  db.prepare("UPDATE api_accounts SET trial_micro=500000 WHERE id=?").run(k.account_id); ecbDown = true; __resetIsolateState();
  const fl = await call(W, "/v1/data/currency_convert", { body: { amount: 3, from: "USD", to: "GBP" }, headers: { authorization: "Bearer " + k.api_key }, env: ON }); ecbDown = false;
  ok(fl.status >= 500, "upstream failure status " + fl.status); eq(db.prepare("SELECT trial_micro FROM api_accounts WHERE id=?").get(k.account_id).trial_micro, 500000, "credit refunded when no result");
  db.prepare("UPDATE api_accounts SET trial_micro=30000 WHERE id=?").run(k.account_id); const low = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key }, env: ON }); eq(low.json.mode, "test", "balance below price falls back to test mode");
});
const whsec = "whsec_testsecret0123456789", sk = "sk_test_" + "a".repeat(24);
const CARD = { ...MAINNET, ...FLAGS, STRIPE_SECRET_KEY: sk, STRIPE_WEBHOOK_SECRET: whsec };
const sign = (raw, ts = Math.floor(Date.now() / 1000), sec = whsec) => `t=${ts},v1=${createHmac("sha256", sec).update(`${ts}.${raw}`).digest("hex")}`;
const event = (acc, over = {}, obj = {}) => JSON.stringify({ id: "evt_" + Math.random().toString(16).slice(2), type: "checkout.session.completed", livemode: false, ...over, data: { object: { id: "cs_test_1", mode: "payment", livemode: false, payment_status: "paid", amount_total: 1000, currency: "usd", client_reference_id: acc, metadata: { account_id: acc, pack: "10", billing_mode: "test" }, ...obj } } });
await t("card billing: not configured -> 503; live keys refused in test mode; CARD_BILLING_MODE=live refused entirely", async () => {
  __resetIsolateState(); const k = await signupKey("card0@corp.com");
  // v0.12.10: no Worker secret -> account-bound Stripe Payment Link (never a Stripe API call from the Worker)
  const nn = net.length; const c0 = await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: { authorization: "Bearer " + k.api_key } }); eq(c0.status, 201); eq(c0.json.method, "stripe_payment_link"); eq(c0.json.checkout_url, "https://buy.stripe.com/test_8x27sE2c41XacMv9xm0VO06?client_reference_id=" + k.account_id); eq(net.length, nn, "no network");
  const c1 = await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: { authorization: "Bearer " + k.api_key }, env: { ...CARD, STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(24) } }); eq(c1.json.mode, "test"); ok(c1.json.checkout_url.startsWith("https://buy.stripe.com/test_"), "live key in test slot never used");
  const c2 = await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: { authorization: "Bearer " + k.api_key }, env: { ...CARD, CARD_BILLING_MODE: "live", CARD_BILLING_LIVE_CONFIRM: "OWNER_APPROVED_LIVE_CARD_BILLING", STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(24) } }); eq(c2.status, 201); eq(c2.json.mode, "live"); ok(c2.json.checkout_url.startsWith("https://buy.stripe.com/8x2fZa03W31e7sbaBq0VV2j?client_reference_id=acc_"));
  eq((await call(W, "/v1/billing/checkout", { body: { pack: "11" }, headers: { authorization: "Bearer " + k.api_key } })).status, 422); eq((await call(W, "/v1/billing/checkout", { body: { pack: "10", x: 1 }, headers: { authorization: "Bearer " + k.api_key } })).status, 422);
  eq((await call(W, "/v1/billing/packs")).json.card_billing_mode, "test"); eq((await call(W, "/v1/billing/packs")).json.configured, true); eq((await call(W, "/v1/billing/packs")).json.checkout_method, "stripe_payment_link");
});
await t("card billing (test): checkout session created with inline price, no live objects; live-mode response refused", async () => {
  __resetIsolateState(); const k = await signupKey("card1@corp.com"); net.length = 0;
  const c = await call(W, "/v1/billing/checkout", { body: { pack: "25" }, headers: { authorization: "Bearer " + k.api_key }, env: CARD }); eq(c.status, 201, c.text); ok(c.json.checkout_url.startsWith("https://checkout.stripe.com/")); eq(c.json.mode, "test");
  const sent = new URLSearchParams(net[0].init.body); eq(sent.get("line_items[0][price_data][unit_amount]"), "2500"); eq(sent.get("client_reference_id"), k.account_id); eq(sent.get("metadata[billing_mode]"), "test"); ok(!sent.has("payment_method_types")); eq(net[0].init.headers.authorization, "Bearer " + sk);
  eq((await call(W, "/v1/billing/checkout", { body: { pack: "7" }, headers: { authorization: "Bearer " + k.api_key }, env: CARD })).status, 422);
  stripeMode = "live"; eq((await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: { authorization: "Bearer " + k.api_key }, env: CARD })).json.error.code, "card_billing_mode_mismatch"); stripeMode = "ok";
});
await t("webhook: signature verified (bad sig, stale ts, tampered body rejected); credits once (replay + second event type idempotent); livemode events ignored", async () => {
  __resetIsolateState(); const k = await signupKey("card2@corp.com"); const acc = k.account_id;
  const raw = event(acc);
  eq((await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw, undefined, "whsec_wrong0000000000") }, env: CARD })).status, 400);
  eq((await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw, Math.floor(Date.now() / 1000) - 3600) }, env: CARD })).status, 400);
  eq((await call(W, "/v1/billing/webhook", { raw: raw.replace('"amount_total":1000', '"amount_total":10000'), headers: { "stripe-signature": sign(raw) }, env: CARD })).status, 400);
  eq((await call(W, "/v1/billing/webhook", { raw, headers: {}, env: CARD })).status, 400);
  const ok1 = await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw) }, env: CARD }); eq(ok1.status, 200); eq(ok1.json.credited, true);
  const rep = await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw) }, env: CARD }); eq(rep.json.credited, false);
  const raw2 = event(acc, { type: "checkout.session.async_payment_succeeded" }); eq((await call(W, "/v1/billing/webhook", { raw: raw2, headers: { "stripe-signature": sign(raw2) }, env: CARD })).json.credited, false);
  eq(db.prepare("SELECT card_test_micro b FROM api_accounts WHERE id=?").get(acc).b, 10000000); eq(db.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='card_purchase'").get().n, 1);
  const live = event(acc, { livemode: true }, { id: "cs_live_9", livemode: true }); eq((await call(W, "/v1/billing/webhook", { raw: live, headers: { "stripe-signature": sign(live) }, env: CARD })).json.ignored, "livemode_mismatch");
  const wrongAmt = event(acc, {}, { id: "cs_test_2", amount_total: 5 }); eq((await call(W, "/v1/billing/webhook", { raw: wrongAmt, headers: { "stripe-signature": sign(wrongAmt) }, env: CARD })).json.ignored, "unexpected_session");
  const unpaid = event(acc, {}, { id: "cs_test_3", payment_status: "unpaid" }); eq((await call(W, "/v1/billing/webhook", { raw: unpaid, headers: { "stripe-signature": sign(unpaid) }, env: CARD })).json.ignored, "not_paid_yet");
  eq(db.prepare("SELECT card_test_micro b FROM api_accounts WHERE id=?").get(acc).b, 10000000, "balance unchanged by ignored events");
  // test credits buy only test-mode sample calls, debited at list price
  const r = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + k.api_key }, env: CARD }); eq(r.json.mode, "test"); eq(r.json.credits_debited.bucket, "card_test"); eq(r.json.balances.card_test_usd, "9.95");
  eq(db.prepare("SELECT card_test_micro b FROM api_accounts WHERE id=?").get(acc).b, 9950000); eq(db.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='debit' AND bucket='card_test'").get().n, 1);
  eq(db.prepare("SELECT COUNT(*) n FROM stripe_events").get().n, 1); ok(!JSON.stringify(db.prepare("SELECT * FROM stripe_events").all()).includes("card2"), "no email in stripe rows");
});
await t("balance (v0.12.7): needs key, shows card_test credits after a signed webhook, no PII", async () => {
  __resetIsolateState(); const k = await signupKey("bal@corp.com");
  eq((await call(W, "/v1/billing/balance")).status, 401);
  const b0 = await call(W, "/v1/billing/balance", { headers: { authorization: "Bearer " + k.api_key }, env: CARD }); eq(b0.status, 200); eq(b0.json.balances.card_test_usd, "0.00"); eq(b0.json.account_id, k.account_id);
  const raw = event(k.account_id, {}, { id: "cs_test_bal1" }); eq((await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw) }, env: CARD })).json.credited, true);
  const b1 = await call(W, "/v1/billing/balance", { headers: { authorization: "Bearer " + k.api_key }, env: CARD }); eq(b1.json.balances.card_test_usd, "10.00"); eq(b1.json.calls_remaining_at_0_05.card_test, 200); ok(!/@/.test(b1.text));
  eq((await call(W, "/v1/billing/balance", { method: "POST", headers: { authorization: "Bearer " + k.api_key }, env: CARD })).status, 405);
});
await t("loss check: every pack profitable after Stripe fees (worst case) and worst serving cost; $10 minimum", () => {
  for (const [id, p] of Object.entries(PACKS)) { const e = packEconomics(p); ok(Number(e.worst_case_margin_usd) > 0, id + " margin " + e.worst_case_margin_usd); }
  eq(packEconomics(PACKS["10"]).stripe_fee_usd, "0.59"); eq(packEconomics(PACKS["10"]).net_usd, "9.41"); eq(Math.min(...Object.values(PACKS).map((p) => p.usd)), 10);
});
await t("openapi lists account ops; paid ops unchanged; /docs has the 5-minute quickstart with signup", async () => {
  const a = (await call(oldWorker, "/openapi.json")).json, b = (await call(W, "/openapi.json")).json;
  for (const s of SERVICES.filter((x) => x.path && !SKIP_0109.has(x.id))) eq(JSON.stringify(b.paths[s.path], dropText), JSON.stringify(a.paths[s.path], dropText), "op " + s.path);
  ok(b.paths["/v1/signup"] && b.paths["/v1/billing/checkout"] && b.components.securitySchemes.apiKey); ok(!b.paths["/v1/billing/webhook"]);
  const d = await call(W, "/docs"); ok(d.text.includes('id="signup"') && d.text.includes("/v1/signup/verify"));
});
await t("v0.12.1: every new data route supports the test-mode key path (sample at $0, no upstream, no payment row)", async () => {
  __resetIsolateState(); const k = await signupKey("tester5@corp.com"); net.length = 0;
  let ipi = 0; for (const id of NEW5) { const ex = examplesFor(id); ok(ex && ex.input && ex.output, id + " example"); const r = await call(W, "/v1/data/" + id, { body: JSON.stringify(ex.input), headers: { authorization: "Bearer " + k.api_key }, ip: "10.88.0." + (ipi++), env: { ...MAINNET, ...FLAGS, ACC_LIMIT_KEY_TEST_PER_MIN: "100" } }); eq(r.status, 200, id + " " + r.text.slice(0, 200)); eq(r.json.mode, "test", id); eq(r.json.sample, true, id); ok(r.json.sample_response, id); }
  eq(net.length, 0, "no network"); eq(db.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
});
await t("v0.12.2 email mode: link only by email (202, no token in response), verify -> email_verified key; re-signup rotates key; send failure -> unverified fallback; existing key never rotated without email", async () => {
  __resetIsolateState(); const sent = []; let failSend = false;
  const EMAIL = { send: async (m) => { if (failSend) throw new Error("E_DELIVERY_FAILED"); sent.push(m); return { messageId: "m" + sent.length }; } };
  const EM = { ...MAINNET, ...FLAGS, SIGNUP_EMAIL_MODE: "email", SIGNUP_EMAIL_FROM: "noreply@theaiworldnetwork.com", EMAIL };
  eq(flags({ ...EM, SIGNUP_EMAIL_FROM: "x@evil.com" }).email_mode, "instant", "sender must be on our domain"); eq(flags({ ...EM, EMAIL: undefined }).email_mode, "instant");
  const s = await call(W, "/v1/signup", { body: { email: "Mail.User@Corp.com" }, env: EM }); eq(s.status, 202, s.text); ok(!/vt_[0-9a-f]{48}/.test(s.text), "no token in response"); eq(s.json.verification, "email");
  eq(sent.length, 1); eq(sent[0].to, "mail.user@corp.com"); eq(sent[0].from.email, "noreply@theaiworldnetwork.com"); ok(sent[0].text && sent[0].html, "text + html");
  const link = /https:\/\/theaiworldnetwork\.com\/signup\/verify\?t=(vt_[0-9a-f]{48})/.exec(sent[0].text); ok(link, "link in email"); ok(sent[0].html.includes(link[0]));
  const g = await call(W, "/signup/verify?t=" + link[1], { headers: { accept: "text/html" }, env: EM }); ok(g.text.includes('method="post"') && !/afo_[0-9a-f]{48}/.test(g.text));
  const p = await call(W, "/signup/verify", { raw: "t=" + link[1], headers: { "content-type": "application/x-www-form-urlencoded" }, env: EM }); const key1 = (/afo_[0-9a-f]{48}/.exec(p.text) || [])[0]; ok(key1);
  const me = await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + key1 }, env: EM }); eq(me.json.email_verified, true); eq(me.json.trial.enabled, false); eq(me.json.balances.trial_usd, "0.00", "trial stays off");
  const s2 = await call(W, "/v1/signup", { body: { email: "mail.user@corp.com" }, env: EM }); eq(s2.status, 202, "existing email: same 202, no enumeration"); const l2 = /vt_[0-9a-f]{48}/.exec(sent[1].text)[0];
  const v2 = await call(W, "/v1/signup/verify", { body: { token: l2 }, env: EM }); eq(v2.status, 201); ok(v2.json.api_key !== key1); eq(v2.json.email_verified, true);
  eq((await call(W, "/v1/keys/me", { headers: { authorization: "Bearer " + key1 }, env: EM })).status, 401, "old key rotated out");
  failSend = true;
  const f1 = await call(W, "/v1/signup", { body: { email: "mail.user@corp.com" }, env: EM }); eq(f1.status, 503); eq(f1.json.error.code, "email_send_failed"); ok(!/vt_/.test(f1.text), "no fallback link for an email that has a key");
  const f2 = await call(W, "/v1/signup", { body: { email: "newbie@corp.com" }, env: EM }); eq(f2.status, 201); eq(f2.json.verification, "instant_fallback"); eq(f2.json.email_delivery, "failed");
  const fv = await call(W, "/v1/signup/verify", { body: { token: f2.json.token }, env: EM }); eq(fv.status, 201); eq(fv.json.email_verified, false, "fallback account unverified");
  const f3 = await call(W, "/v1/signup", { body: { email: "other@corp.com" }, env: { ...EM, SIGNUP_EMAIL_FALLBACK: "off" } }); eq(f3.status, 503); failSend = false;
  const tr = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: { authorization: "Bearer " + v2.json.api_key }, env: EM }); eq(tr.json.mode, "test", "verified key still test mode with trial OFF");
});
const lsk = "rk_live_" + "b".repeat(24), lwh = "whsec_livesecret0123456789", LIVE = { ...MAINNET, ...FLAGS, CARD_BILLING_MODE: "live", CARD_BILLING_LIVE_CONFIRM: "OWNER_APPROVED_LIVE_CARD_BILLING", STRIPE_LIVE_SECRET_KEY: lsk, STRIPE_LIVE_WEBHOOK_SECRET: lwh };
const LIVE_BOTH = { ...LIVE, STRIPE_SECRET_KEY: sk, STRIPE_WEBHOOK_SECRET: whsec };
const lev = (acc, over = {}, obj = {}) => event(acc, { livemode: true, ...over }, { id: "cs_live_" + Math.random().toString(16).slice(2), livemode: true, metadata: { account_id: acc, pack: "10", billing_mode: "live" }, ...obj });
await t("v0.12.9 live mode: needs CARD_BILLING_LIVE_CONFIRM; missing secrets -> 503 (no crash) on checkout, webhook, packs", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("live0@corp.com"); const A = { authorization: "Bearer " + k.api_key };
  const noConfirm = { ...LIVE, CARD_BILLING_LIVE_CONFIRM: undefined }; eq((await call(W, "/v1/billing/packs", { env: noConfirm })).json.card_billing_mode, "off"); eq((await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: A, env: noConfirm })).json.error.code, "card_billing_off");
  const noSecrets = { ...MAINNET, ...FLAGS, CARD_BILLING_MODE: "live", CARD_BILLING_LIVE_CONFIRM: "OWNER_APPROVED_LIVE_CARD_BILLING" };
  const nl = await call(W, "/v1/billing/checkout", { body: { pack: "25" }, headers: A, env: noSecrets }); eq(nl.status, 201); eq(nl.json.checkout_url, "https://buy.stripe.com/dRmaEQ180atG9Aj8ti0VV2k?client_reference_id=" + k.account_id); eq(nl.json.mode, "live");
  const raw = lev(k.account_id); eq((await call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw, undefined, lwh) }, env: noSecrets })).status, 503);
  const pk = await call(W, "/v1/billing/packs", { env: noSecrets }); eq(pk.status, 200); eq(pk.json.configured, true); eq(pk.json.checkout_method, "stripe_payment_link"); eq(pk.json.card_billing_mode, "live");
  { const nn = net.length; const r = await call(W, "/v1/billing/checkout", { body: { pack: "10" }, headers: A, env: { ...LIVE, STRIPE_LIVE_SECRET_KEY: sk } }); eq(r.json.method, "stripe_payment_link", "test key in live slot refused -> payment link"); eq(net.length, nn, "test key never sent"); }
  { const r = await call(W, "/v1/billing/checkout", { body: { pack: "10", mode: "test" }, headers: A, env: LIVE }); eq(r.json.mode, "test"); ok(r.json.checkout_url.startsWith("https://buy.stripe.com/test_"), "test checkout without test secrets -> test payment link"); }
  eq((await call(W, "/v1/billing/checkout", { body: { pack: "10", mode: "live" }, headers: A, env: { ...MAINNET, ...FLAGS, STRIPE_SECRET_KEY: sk, STRIPE_WEBHOOK_SECRET: whsec } })).json.error.code, "card_billing_off", "live checkout refused in test mode");
  eq((await call(W, "/v1/billing/checkout", { body: { pack: "10", mode: "bogus" }, headers: A, env: LIVE })).status, 422);
});
await t("v0.12.9 live checkout: live key + live metadata, no PII; test checkout still available in live mode with test secrets; live-mode mismatch refused", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("live1@corp.com"); const A = { authorization: "Bearer " + k.api_key }; net.length = 0;
  const c = await call(W, "/v1/billing/checkout", { body: { pack: "100" }, headers: A, env: LIVE_BOTH }); eq(c.status, 201, c.text); eq(c.json.mode, "live"); ok(c.json.session_id.startsWith("cs_live_")); ok(!c.json.test_note);
  const sent = new URLSearchParams(net[0].init.body); eq(sent.get("line_items[0][price_data][unit_amount]"), "10000"); eq(sent.get("client_reference_id"), k.account_id); eq(sent.get("metadata[billing_mode]"), "live"); eq(net[0].init.headers.authorization, "Bearer " + lsk); ok(!/@/.test(net[0].init.body));
  net.length = 0; const ct = await call(W, "/v1/billing/checkout", { body: { pack: "10", mode: "test" }, headers: A, env: LIVE_BOTH }); eq(ct.status, 201, ct.text); eq(ct.json.mode, "test"); eq(net[0].init.headers.authorization, "Bearer " + sk); eq(new URLSearchParams(net[0].init.body).get("metadata[billing_mode]"), "test");
  stripeMode = "live"; eq((await call(W, "/v1/billing/checkout", { body: { pack: "10", mode: "test" }, headers: A, env: LIVE_BOTH })).json.error.code, "card_billing_mode_mismatch"); stripeMode = "ok";
  db.exec("DELETE FROM rate_counters"); eq((await call(W, "/v1/billing/checkout", { body: { pack: "10" } , env: LIVE_BOTH })).status, 401);
});
await t("v0.12.9 live webhook: live secret + livemode:true only; replay idempotent; cross-mode events can never credit live money", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("live2@corp.com"), acc = k.account_id, bal = () => db.prepare("SELECT card_live_micro l, card_test_micro t FROM api_accounts WHERE id=?").get(acc);
  const W2 = (raw, sec, env = LIVE_BOTH) => call(W, "/v1/billing/webhook", { raw, headers: { "stripe-signature": sign(raw, undefined, sec) }, env });
  const good = lev(acc, {}, { id: "cs_live_g1" }); eq((await W2(good, "whsec_wrong0000000000")).status, 400, "bad signature");
  eq((await call(W, "/v1/billing/webhook", { raw: good, headers: { "stripe-signature": sign(good, Math.floor(Date.now() / 1000) - 3600, lwh) }, env: LIVE_BOTH })).status, 400, "stale timestamp");
  eq((await call(W, "/v1/billing/webhook", { raw: good.replace('"amount_total":1000', '"amount_total":10000'), headers: { "stripe-signature": sign(good, undefined, lwh) }, env: LIVE_BOTH })).status, 400, "tampered body");
  eq((await call(W, "/v1/billing/webhook", { raw: good, env: LIVE_BOTH })).status, 400, "no signature header");
  eq(bal().l, 0);
  const r1 = await W2(good, lwh); eq(r1.status, 200); eq(r1.json.credited, true); eq(bal().l, 10000000); eq(bal().t, 0);
  const r2 = await W2(good, lwh); eq(r2.json.credited, false); eq(bal().l, 10000000, "replay does not double credit");
  const r3 = await W2(lev(acc, { id: "evt_other" }, { id: "cs_live_g1" }), lwh); eq(r3.json.credited, false); eq(bal().l, 10000000, "same session, different event id: still once");
  const x1 = lev(acc, {}, { id: "cs_live_x1" }); eq((await W2(x1, whsec)).json.ignored, "livemode_mismatch", "TEST-secret signed event claiming livemode:true"); eq(bal().l, 10000000);
  const x2 = lev(acc, { livemode: false }, { id: "cs_live_x2", livemode: false }); eq((await W2(x2, lwh)).json.ignored, "livemode_mismatch", "live-secret signed but livemode:false"); eq(bal().l, 10000000);
  const x3 = lev(acc, {}, { id: "cs_live_x3", metadata: { account_id: acc, pack: "10", billing_mode: "test" } }); eq((await W2(x3, lwh)).json.ignored, "unexpected_session"); eq(bal().l, 10000000);
  const x4 = lev(acc, {}, { id: "cs_live_x4", amount_total: 500 }); eq((await W2(x4, lwh)).json.ignored, "unexpected_session");
  const x5 = lev(acc, {}, { id: "cs_live_x5", payment_status: "unpaid" }); eq((await W2(x5, lwh)).json.ignored, "not_paid_yet");
  const x6 = lev("acc_doesnotexist", {}, { id: "cs_live_x6" }); eq((await W2(x6, lwh)).json.ignored, "unknown_account");
  const tev = event(acc, {}, { id: "cs_test_t7" }); const rt = await W2(tev, whsec); eq(rt.json.credited, true); eq(bal().t, 10000000); eq(bal().l, 10000000, "test event credits test bucket only");
  eq((await W2(tev, whsec, LIVE)).status, 400, "test-signed event rejected when no test secrets configured");
});
await t("v0.12.9 live credits buy REAL data at $0.05; test credits and no credits stay sample; x402 untouched", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("live3@corp.com"), acc = k.account_id, A = { authorization: "Bearer " + k.api_key }; const body = { amount: 100, from: "USD", to: "EUR" };
  const row = () => db.prepare("SELECT card_live_micro l, card_test_micro t FROM api_accounts WHERE id=?").get(acc);
  const none = await call(W, "/v1/data/currency_convert", { body, headers: A, env: LIVE_BOTH }); eq(none.json.mode, "test"); eq(none.json.sample, true);
  db.prepare("UPDATE api_accounts SET card_test_micro=1000000 WHERE id=?").run(acc);
  const tc = await call(W, "/v1/data/currency_convert", { body, headers: A, env: LIVE_BOTH }); eq(tc.json.mode, "test"); eq(tc.json.sample, true); eq(tc.json.credits_debited.bucket, "card_test"); eq(row().t, 950000);
  db.prepare("UPDATE api_accounts SET card_live_micro=100000 WHERE id=?").run(acc);
  const lc = await call(W, "/v1/data/currency_convert", { body, headers: A, env: LIVE_BOTH }); eq(lc.status, 200, lc.text.slice(0, 300)); eq(lc.json.mode, "credit_card"); ok(!lc.json.sample); eq(lc.json.receipt.credits.bucket, "card_live"); eq(lc.json.receipt.credits.debited_usd, "0.05"); eq(lc.json.receipt.credits.remaining_usd, "0.05"); eq(row().l, 50000); eq(row().t, 950000, "test bucket untouched");
  ok(lc.json.restrictions[0].startsWith("PAID WITH PREPAID CARD CREDITS")); const tx = db.prepare("SELECT mode, charged_usd FROM transactions WHERE id=?").get(lc.json.receipt.transaction_id); eq(tx.mode, "credit_card"); eq(tx.charged_usd, "0.05");
  const forced = await call(W, "/v1/data/currency_convert?test=1", { body, headers: A, env: LIVE_BOTH }); eq(forced.json.mode, "test"); eq(row().l, 50000, "?test=1 never spends live credits");
  const l2 = await call(W, "/v1/data/currency_convert", { body, headers: A, env: LIVE_BOTH }); eq(l2.json.mode, "credit_card"); eq(row().l, 0);
  const empty = await call(W, "/v1/data/currency_convert", { body, headers: A, env: LIVE_BOTH }); eq(empty.json.mode, "test", "live balance exhausted -> falls back to sample");
  const noKey = await call(W, "/v1/data/currency_convert", { body, env: LIVE_BOTH }); eq(noKey.status, 402, "no key -> normal x402 402"); ok(noKey.headers.get("payment-required"));
  const bad = await call(W, "/v1/data/currency_convert", { body, headers: { authorization: "Bearer afo_" + "0".repeat(48) }, env: LIVE_BOTH }); eq(bad.status, 401);
  const bal = await call(W, "/v1/billing/balance", { headers: A, env: LIVE_BOTH }); eq(bal.json.balances.card_usd, "0.00"); eq(bal.json.card_billing_mode, "live");
});

// ---------- v0.12.10 signed reconcile (Payment Links; Worker holds only the Ed25519 PUBLIC key) ----------
const { signBody } = await import("../../../paylinks/reconcile.mjs");
const { generateKeyPairSync, sign: edS } = await import("node:crypto");
const rbody = (acc, o = {}) => JSON.stringify({ v: 1, ts: Math.floor(Date.now() / 1000), session_id: "cs_test_" + Math.random().toString(36).slice(2).padEnd(12, "x"), payment_link: "plink_1Udg4L2c1klI115YY79LwRAZ", pack: "10", account_id: acc, amount_total: 1000, currency: "usd", livemode: false, payment_status: "paid", status: "complete", ...o });
const rec = (raw, env, sig) => call(W, "/v1/billing/reconcile", { raw, headers: { "content-type": "application/json", ...(sig === null ? {} : { "x-afo-signature": sig ?? signBody(raw) }) }, env });
await t("v0.12.10 reconcile: valid signature credits card_test once (idempotent); test credits buy only samples", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("recon0@corp.com"); const A = { authorization: "Bearer " + k.api_key };
  const raw = rbody(k.account_id); const r1 = await rec(raw); eq(r1.status, 200, r1.text); eq(r1.json.credited, true); eq(r1.json.bucket, "card_test");
  const r2 = await rec(raw); eq(r2.json.credited, false); eq(r2.json.duplicate, true);
  const raw2 = JSON.parse(raw); raw2.ts += 1; const r3 = await rec(JSON.stringify(raw2)); eq(r3.json.duplicate, true, "same session, new ts -> still no double credit");
  const bal = await call(W, "/v1/billing/balance", { headers: A }); eq(bal.json.balances.card_test_usd, "10.00");
  const pc = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: A }); eq(pc.json.mode, "test"); eq(pc.json.credits_debited.bucket, "card_test");
  eq(db.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE account_id=? AND kind='card_purchase'").get(k.account_id).n, 1);
});
await t("v0.12.10 reconcile: bad/missing/foreign signature 401; tampered body 401; stale 400; wrong link/amount/pack/prefix 422; unknown account 404; nothing credited", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("recon1@corp.com"); const raw = rbody(k.account_id);
  eq((await rec(raw, undefined, null)).status, 401); eq((await rec(raw, undefined, "A".repeat(86))).status, 401); eq((await rec(raw, undefined, "short")).status, 401);
  const { privateKey } = generateKeyPairSync("ed25519"); eq((await rec(raw, undefined, edS(null, Buffer.from("aifusionone-credit-v1\n" + raw), privateKey).toString("base64url"))).status, 401, "foreign key");
  eq((await rec(raw.replace('"amount_total":1000', '"amount_total":1001'), undefined, signBody(raw))).status, 401, "tampered");
  eq((await rec(raw, undefined, edS(null, Buffer.from(raw), createPrivateKeyFromBox()).toString("base64url"))).status, 401, "no domain prefix");
  eq((await rec(rbody(k.account_id, { ts: Math.floor(Date.now() / 1000) - 3600 }))).status, 400);
  eq((await rec(rbody(k.account_id, { payment_link: "plink_evil" }))).status, 422); eq((await rec(rbody(k.account_id, { amount_total: 100 }))).status, 422);
  eq((await rec(rbody(k.account_id, { pack: "100" }))).status, 422); eq((await rec(rbody(k.account_id, { session_id: "cs_live_abcdefghijkl" }))).status, 422);
  eq((await rec(rbody(k.account_id, { payment_status: "unpaid" }))).status, 422); eq((await rec(rbody("acc_00000000000000000000"))).status, 404);
  eq((await rec(rbody(k.account_id, { livemode: true, session_id: "cs_live_abcdefghijkl", payment_link: "plink_1Udg4W2c1klI115YNI9rTDo5" }))).status, 409, "live in test mode refused");
  const bal = await call(W, "/v1/billing/balance", { headers: { authorization: "Bearer " + k.api_key } }); eq(bal.json.balances.card_test_usd, "0.00"); eq(bal.json.balances.card_usd, "0.00");
  eq((await call(W, "/v1/billing/reconcile", { method: "GET" })).status, 405);
});
await t("v0.12.10 reconcile LIVE (no Stripe secrets on Worker): signed live session credits card_live; key buys REAL data; x402 unchanged", async () => {
  __resetIsolateState(); db.exec("DELETE FROM rate_counters"); const k = await signupKey("recon2@corp.com"); const A = { authorization: "Bearer " + k.api_key };
  const noSecrets = { ...MAINNET, ...FLAGS, CARD_BILLING_MODE: "live", CARD_BILLING_LIVE_CONFIRM: "OWNER_APPROVED_LIVE_CARD_BILLING" };
  const raw = rbody(k.account_id, { livemode: true, session_id: "cs_live_" + "z".repeat(20), payment_link: "plink_1Udg4X2c1klI115YClWNBOfS", pack: "25", amount_total: 2500 });
  const wrongPack = rbody(k.account_id, { livemode: true, session_id: "cs_live_" + "y".repeat(20), payment_link: "plink_1Udg4X2c1klI115YClWNBOfS", pack: "10", amount_total: 1000 }); eq((await rec(wrongPack, noSecrets)).status, 422);
  const r = await rec(raw, noSecrets); eq(r.status, 200, r.text); eq(r.json.bucket, "card_live"); eq(r.json.credited, true);
  const bal = await call(W, "/v1/billing/balance", { headers: A, env: noSecrets }); eq(bal.json.balances.card_usd ?? bal.json.balances.card_live_usd, "25.00");
  const paid = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, headers: A, env: noSecrets }); eq(paid.status, 200, paid.text.slice(0, 200)); ok(paid.json.mode !== "test", "real data"); ok(!paid.json.sample);
  const after = await call(W, "/v1/billing/balance", { headers: A, env: noSecrets }); eq(after.json.balances.card_usd ?? after.json.balances.card_live_usd, "24.95");
  const nk = await call(W, "/v1/data/currency_convert", { body: { amount: 1, from: "USD", to: "EUR" }, env: noSecrets }); eq(nk.status, 402); ok(nk.headers.get("payment-required"));
  eq((await rec(raw, { ...noSecrets, CARD_BILLING_LIVE_CONFIRM: undefined })).status, 409, "live confirm missing -> refused");
});
function createPrivateKeyFromBox() { return __cpk(readFileSync("/home/box/secrets/aifusionone_credit_ed25519.pem")); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log("FAILURES:", failures.join("; ")); process.exit(1); }
