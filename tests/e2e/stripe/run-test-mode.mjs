#!/usr/bin/env node
// WO-0004 run: Stripe TEST-mode credit flow against aifusionone-TEST only. No live keys, no real money.
// Needs APPROVED_STRIPE_TEST=1. Reads only the test key path (guard refuses live keys), the test-admin token
// and the credit-signing key, all by path; prints none of them.
// The Worker holds NO Stripe secret: checkout returns the account-bound TEST Payment Link, and credits arrive via
// the Ed25519-signed /v1/billing/reconcile (the same path production uses).
import { readFileSync } from "node:fs";
import { createPrivateKey, sign as edSign } from "node:crypto";
import { assertTestModeKey, SECRET_PATH } from "./guard.js";
if (process.env.APPROVED_STRIPE_TEST !== "1") { console.error("Refusing: APPROVED_STRIPE_TEST=1 not set."); process.exit(2); }
const BASE = "https://aifusionone-test.allaihq.workers.dev";
if (!/aifusionone-test\./.test(BASE)) throw new Error("test Worker only");
const SK = readFileSync(SECRET_PATH, "utf8").trim(); assertTestModeKey(SK);
const ADMIN = readFileSync("/home/box/secrets/aifusionone_test_token", "utf8").trim();
const PEM = createPrivateKey(readFileSync("/home/box/secrets/aifusionone_credit_ed25519.pem"));
const LINKS = JSON.parse(readFileSync("/workspace/aifusionone/paylinks/paylinks-test.json", "utf8")).links;
let pass = 0, fail = 0; const ev = [];
const ok = (name, cond, sample = "") => { cond ? pass++ : fail++; ev.push({ check: name, pass: !!cond, sample }); console.log((cond ? "PASS " : "FAIL ") + name + (sample ? "  [" + sample + "]" : "")); };
const scrub = (s) => String(s).replace(/afo_[A-Za-z0-9_]+/g, "afo_<redacted>").replace(/(sk|rk)_(test|live)_[A-Za-z0-9]+/g, "<key>");
async function api(method, path, { body, key, admin = true, headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers };
  if (key) { h.authorization = "Bearer " + key; if (admin) h["x-afo-test-admin"] = ADMIN; } else if (admin) h.authorization = "Bearer " + ADMIN;
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
async function stripe(method, path, form) {
  const r = await fetch("https://api.stripe.com" + path, { method, headers: { authorization: "Bearer " + SK, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
  return { status: r.status, json: await r.json() };
}
const signed = (obj) => { const raw = JSON.stringify(obj); return { raw, sig: edSign(null, Buffer.from("aifusionone-credit-v1\n" + raw), PEM).toString("base64url") }; };

const h = await api("GET", "/v1/health", { admin: false });
ok("test Worker health is a TEST build with x402 payments off", h.status === 200 && /-test$/.test(h.json?.version) && h.json?.payments_mode === "off", h.json?.version);
const email = `stripe-e2e-${Date.now()}@example.com`;
const su = await api("POST", "/v1/signup", { body: { email } });
const tok = su.json?.verify_token || su.json?.token || (su.json?.verify_url || su.json?.verification_url || "").split("token=")[1] || JSON.stringify(su.json || {}).match(/token=([A-Za-z0-9_-]+)/)?.[1];
ok("signup (admin-gated) returns a one-time verify token", su.status === 201 && !!tok, String(su.status));
const vf = await api("POST", "/v1/signup/verify", { body: { token: tok } });
const KEY = vf.json?.api_key, ACC = vf.json?.account_id;
ok("verify returns a test-mode API key", (vf.status === 200 || vf.status === 201) && /^afo_/.test(KEY || ""), scrub(vf.status + " " + (vf.json?.mode || "")));
const noAdmin = await api("POST", "/v1/billing/checkout", { key: KEY, admin: false, body: { pack: "10", mode: "test" } });
ok("checkout without the test-admin header is refused on the test Worker", noAdmin.status === 401, String(noAdmin.status));
const live = await api("POST", "/v1/billing/checkout", { key: KEY, body: { pack: "10", mode: "live" } });
ok("live checkout is refused (live card billing off on test)", live.status >= 400 && live.status < 500 || live.status === 503, live.status + " " + (live.json?.error?.code || ""));
const co = await api("POST", "/v1/billing/checkout", { key: KEY, body: { pack: "10", mode: "test" } });
const url = co.json?.checkout_url || "";
ok("test checkout returns the account-bound TEST Payment Link", co.status === 201 && co.json?.mode === "test" && co.json?.method === "stripe_payment_link" && url.startsWith(LINKS["10"].url) && url.includes(ACC), co.status + " " + url.replace(/client_reference_id=[^&]+/, "client_reference_id=<acc>"));
const pl = await stripe("GET", "/v1/payment_links/" + LINKS["10"].id);
ok("Stripe: that payment link is test-mode (livemode=false) and active", pl.status === 200 && pl.json.livemode === false && pl.json.active === true, "livemode=" + pl.json.livemode);
const li = await stripe("GET", `/v1/payment_links/${LINKS["10"].id}/line_items`);
ok("Stripe: link charges exactly $10.00 USD", li.status === 200 && li.json.data?.[0]?.amount_total === 1000 && li.json.data?.[0]?.currency === "usd", String(li.json.data?.[0]?.amount_total));
const pi = await stripe("POST", "/v1/payment_intents", { amount: "1000", currency: "usd", "payment_method": "pm_card_visa", confirm: "true", "automatic_payment_methods[enabled]": "true", "automatic_payment_methods[allow_redirects]": "never", description: "AI Fusion One WO-0004 test-mode card check (4242)", "metadata[wo]": "0004" });
ok("Stripe TEST card 4242 (pm_card_visa) payment succeeds, livemode=false", pi.status === 200 && pi.json.status === "succeeded" && pi.json.livemode === false, pi.json.id + " " + pi.json.status);
const dec = await stripe("POST", "/v1/payment_intents", { amount: "1000", currency: "usd", "payment_method": "pm_card_chargeDeclined", confirm: "true", "automatic_payment_methods[enabled]": "true", "automatic_payment_methods[allow_redirects]": "never", "metadata[wo]": "0004" });
ok("Stripe TEST declined card (4000 0000 0000 0002) is declined", dec.status === 402 && dec.json.error?.code === "card_declined", dec.status + " " + dec.json.error?.code);
const b0 = await api("GET", "/v1/billing/balance", { key: KEY });
ok("balance starts at $0 card_test", b0.status === 200 && Number(b0.json?.balances?.card_test_usd) === 0, JSON.stringify(b0.json?.balances));
const sid = "cs_test_e2e" + Date.now() + "x" + Math.random().toString(36).slice(2, 10);
const base = { v: 1, session_id: sid, payment_link: LINKS["10"].id, pack: "10", account_id: ACC, amount_total: 1000, currency: "usd", livemode: false, status: "complete" };
const unpaid = signed({ ...base, ts: Math.floor(Date.now() / 1000), payment_status: "unpaid" });
const r0 = await api("POST", "/v1/billing/reconcile", { body: unpaid.raw, headers: { "x-afo-signature": unpaid.sig } });
ok("unpaid (declined) session credits nothing", r0.json?.credited !== true, r0.status + " " + (r0.json?.ignored || ""));
const bad = signed({ ...base, ts: Math.floor(Date.now() / 1000), payment_status: "paid" });
const rb = await api("POST", "/v1/billing/reconcile", { body: bad.raw, headers: { "x-afo-signature": bad.sig.slice(0, -2) + (bad.sig.endsWith("AA") ? "BB" : "AA") } });
ok("bad Ed25519 signature is rejected", rb.status === 401, String(rb.status));
const lv = signed({ ...base, session_id: sid.replace("cs_test_", "cs_live_"), ts: Math.floor(Date.now() / 1000), livemode: true, payment_status: "paid" });
const rl = await api("POST", "/v1/billing/reconcile", { body: lv.raw, headers: { "x-afo-signature": lv.sig } });
ok("a livemode=true credit is refused on the test Worker", rl.status === 409 && rl.json?.credited === false, rl.status + " " + (rl.json?.ignored || ""));
const good = signed({ ...base, ts: Math.floor(Date.now() / 1000), payment_status: "paid" });
const r1 = await api("POST", "/v1/billing/reconcile", { body: good.raw, headers: { "x-afo-signature": good.sig } });
ok("paid test session is credited to card_test", r1.status === 200 && r1.json?.credited === true && r1.json?.bucket === "card_test", r1.status + " " + JSON.stringify(r1.json));
const r2 = await api("POST", "/v1/billing/reconcile", { body: good.raw, headers: { "x-afo-signature": good.sig } });
ok("duplicate delivery is idempotent (no double credit)", r2.status === 200 && r2.json?.credited === false && r2.json?.duplicate === true, JSON.stringify(r2.json));
const b1 = await api("GET", "/v1/billing/balance", { key: KEY });
ok("balance shows exactly $10 card_test, $0 card_live", Number(b1.json?.balances?.card_test_usd) === 10 && Number(b1.json?.balances?.card_usd) === 0, JSON.stringify(b1.json?.balances));
const call = await api("POST", "/v1/data/currency_convert", { key: KEY, admin: false, body: { amount: 1, from: "USD", to: "EUR" } });
ok("x402 payments stay off on test: a keyed call gets the no-charge 402 stub", call.status === 402 && call.json?.error?.payment?.enabled === false, call.status + " " + (call.json?.error?.payment?.status || ""));
const b2 = await api("GET", "/v1/billing/balance", { key: KEY });
ok("balance unchanged after that call ($10 card_test)", Number(b2.json?.balances?.card_test_usd) === 10, JSON.stringify(b2.json?.balances));
console.log(JSON.stringify({ result: `${pass} passed, ${fail} failed`, worker: BASE, stripe_payment_intent_4242: pi.json.id, synthetic_session_id: sid }, null, 1));
import("node:fs").then(({ writeFileSync }) => writeFileSync("/workspace/alfred/aif-stripe-test-e2e-2026-11-23.json", JSON.stringify({ ts: new Date().toISOString(), worker: BASE, pass, fail, checks: ev.map((e) => ({ ...e, sample: scrub(e.sample) })) }, null, 1)));
process.exitCode = fail ? 1 : 0;
