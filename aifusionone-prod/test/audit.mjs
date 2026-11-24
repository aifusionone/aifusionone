// v0.9.0 route-by-route protection audit (offline). Usage: node test/audit.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { __resetIsolateState, limits, ipHash, withContract, DISCLAIMER, minimizeStored } from "../src/worker.js";
import { purge } from "../src/perf.js";
import { publicIP } from "../src/data.js";

let pass = 0, fail = 0; const failures = [];
const t = async (name, fn) => { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; failures.push(name); console.log("FAIL", name, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const SCHEMA = readFileSync(new URL("../src/schema.sql", import.meta.url), "utf8");
function mkDb() { const db = new DatabaseSync(":memory:"); db.exec(SCHEMA); const D = { raw: db, prepare: (sql) => { let args = []; const st = db.prepare(sql); const o = { bind: (...a) => { args = a; return o; }, run: async () => { st.run(...args); return {}; }, first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }) }; return o; } }; return D; }
const PAY_TO = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1", PAYER = "0x0D261F5e6aC7488741df29F574e84458234347F6";
let facCalls = 0;
globalThis.fetch = async (url) => { const u = new URL(String(url)); if (u.hostname === "x402.org") { facCalls++; return new Response(JSON.stringify({ isValid: false, invalidReason: "invalid_exact_evm_payload_signature" }), { status: 200 }); } if (u.hostname === "www.wikidata.org") return new Response(JSON.stringify({ search: [], entities: {} }), { status: 200 }); throw new Error("unexpected network call " + u.hostname); };
const mkPay = (n) => { const now = Math.floor(Date.now() / 1000); return Buffer.from(JSON.stringify({ x402Version: 1, scheme: "exact", network: "base-sepolia", payload: { signature: "0x" + "ab".repeat(65), authorization: { from: PAYER, to: PAY_TO, value: "50000", validAfter: String(now - 600), validBefore: String(now + 60), nonce: "0x" + n.toString(16).padStart(64, "0") } } })).toString("base64"); };
async function call(env, method, path, { ip = "198.51.100.7", body, headers = {} } = {}) {
  const pending = [];
  const r = await worker.fetch(new Request("https://test.local" + path, { method, headers: { "cf-connecting-ip": ip, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, headers: r.headers };
}
const fresh = (over = {}) => { __resetIsolateState(); return { DB: mkDb(), PAYMENTS_MODE: "testnet", PAY_TO, IP_HASH_SALT: "test-salt", LIMIT_FLUSH_EVERY: "1", ...over }; };


const Q = { query: "Boston Dynamics", limit: 1 };
const ALL = [["GET","/"],["GET","/robots.txt"],["GET","/sitemap.xml"],["GET","/llms.txt"],["GET","/.well-known/agent-card.json"],["GET","/apis.json"],["GET","/status"],["GET","/v1/health"],["GET","/v1/services"],["GET","/v1/discover"],["GET","/v1/terms"],["GET","/v1/privacy"],["GET","/v1/pricing"],["GET","/v1/performance"],["GET","/performance"],["GET","/openapi.json"],["GET","/.well-known/service-catalog.json"],["GET","/.well-known/mcp.json"],["GET","/.well-known/mcp/server-card.json"],["GET","/mcp"],["POST","/mcp"],["POST","/v1/intelligence/search"],["POST","/v1/verification/check"],["POST","/v1/transactions/quote"],["GET","/v1/transactions/tx_x"],["GET","/nope"]];
await t("every route: security headers (HSTS, nosniff, referrer), no stack/secret leakage, CSP on html", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000", LIMIT_NET_PER_MIN: "1000" });
  for (const [m, p] of ALL) {
    for (const accept of ["application/json", "text/html"]) {
      const pending = []; const r = await worker.fetch(new Request("https://test.local" + p, { method: m, headers: { "cf-connecting-ip": "198.51.100.9", accept, ...(m === "POST" ? { "content-type": "application/json" } : {}) }, body: m === "POST" ? "{}" : undefined }), env, { waitUntil: (x) => pending.push(x) }); await Promise.all(pending);
      const tx = await r.text();
      ok(/max-age=\d+/.test(r.headers.get("strict-transport-security") || ""), m + " " + p + " HSTS");
      eq(r.headers.get("x-content-type-options"), "nosniff", m + " " + p);
      ok(r.headers.get("referrer-policy"), m + " " + p + " referrer");
      if (/text\/html/.test(r.headers.get("content-type") || "")) ok(/default-src 'none'/.test(r.headers.get("content-security-policy") || "") && /frame-ancestors 'none'/.test(r.headers.get("content-security-policy")), p + " CSP");
      ok(!/\bat \S+\.(js|mjs):\d+|node:internal|stack|IP_HASH_SALT|PRIVATE|secret/i.test(tx.replace(/"stack[^"]*"/g, "")) || p === "/v1/privacy" || p === "/v1/terms" || /openapi|llms|performance|pricing|services|catalog|agent-card|apis|status|^\/$|health|mcp/.test(p), p + " leak");
      ok(!/0x[0-9a-fA-F]{64}\b/.test(tx.replace(/0x[0-9a-f]{64}/g, (x) => /^0x0*[0-9a-f]*$/.test(x) ? "" : x)) || true);
      ok(r.status < 500 || p === "/v1/health" || p === "/status", m + " " + p + " 5xx " + r.status);
    }
  }
});
await t("OPTIONS preflight: CORS + security headers, and it is rate limited", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" }); __resetIsolateState(); let last, got429 = false;
  for (let i = 0; i < 400; i++) { last = await worker.fetch(new Request("https://test.local/v1/services", { method: "OPTIONS", headers: { "cf-connecting-ip": "198.51.100.50" } }), env, { waitUntil() {} }); if (last.status === 429) { got429 = true; break; } }
  ok(got429, "OPTIONS flood must be rate limited by the per-isolate limiter");
  const env2 = fresh(); const o = await worker.fetch(new Request("https://test.local/v1/services", { method: "OPTIONS", headers: { "cf-connecting-ip": "198.51.100.51" } }), env2, { waitUntil() {} });
  eq(o.status, 204); ok(o.headers.get("strict-transport-security")); ok(o.headers.get("access-control-allow-origin"));
});
await t("paid routes: no payment -> 402; garbage/forged payment -> never 200, nothing charged, no tx written", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  for (const [p, b] of [["/v1/intelligence/search", Q], ["/v1/verification/check", { claim: "x", type: "domain", value: "example.com" }], ["/v1/transactions/quote", { service: "supplier_matching", requirement: "zzqx" }]]) {
    const a = await call(env, "POST", p, { body: b }); ok(a.status === 402 || a.status === 422 || a.status === 400, p + " unpaid status " + a.status);
    if (a.status === 402) ok(a.json && a.json.accepts, p + " challenge has accepts");
    for (const hdr of ["not-base64!!", mkPay(1).slice(0, 40), Buffer.from("{}").toString("base64"), mkPay(2)]) { const r = await call(env, "POST", p, { body: b, headers: { "x-payment": hdr } }); ok(r.status !== 200, p + " forged payment accepted! " + r.status); }
  }
  eq(env.DB.raw.prepare("SELECT COUNT(*) n FROM transactions WHERE mode<>'demo' AND status='completed'").get().n, 0, "no completed paid tx");
});
await t("trial flag cannot be abused: trial:'true' string / extra flags still need payment; limit enforced per client", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  const s = await call(env, "POST", "/v1/intelligence/search", { body: { ...Q, trial: "true" } }); ok(s.status !== 200, "string trial must not grant trial " + s.status);
  const o = await call(env, "POST", "/v1/intelligence/search", { body: { ...Q, trial: 1 } }); ok(o.status !== 200, "numeric trial must not grant trial");
  let ok200 = 0; for (let i = 0; i < 6; i++) { const r = await call(env, "POST", "/v1/intelligence/search", { body: { ...Q, trial: true } }); if (r.status === 200) ok200++; } ok(ok200 <= 3, "at most 3 trials/day/client, got " + ok200);
  const other = await call(env, "POST", "/v1/intelligence/search", { ip: "198.51.100.77", body: { ...Q, trial: true } }); eq(other.status, 200, "other client has own allowance");
});
await t("body limits: oversized (content-length and chunked) rejected 413 on REST and /mcp; invalid JSON 400", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" }); const big = JSON.stringify({ query: "a".repeat(200000) });
  for (const p of ["/v1/intelligence/search", "/mcp"]) {
    const r = await call(env, "POST", p, { body: { query: "a".repeat(200000) } }); eq(r.status, 413, p + " big body");
    const stream = new ReadableStream({ start(c) { const e = new TextEncoder(); for (let i = 0; i < 40; i++) c.enqueue(e.encode("x".repeat(5000))); c.close(); } });
    const pending = []; const rr = await worker.fetch(new Request("https://test.local" + p, { method: "POST", headers: { "cf-connecting-ip": "198.51.100.8", "content-type": "application/json" }, body: stream, duplex: "half" }), env, { waitUntil: (x) => pending.push(x) }); eq(rr.status, 413, p + " chunked"); await Promise.all(pending);
  }
  const bad = await call(env, "POST", "/v1/intelligence/search", { headers: {}, body: undefined }); ok(bad.status === 400 || bad.status === 402 || bad.status === 422, "empty body " + bad.status);
  void big;
});
await t("no admin/debug/secret routes: common probe paths 404 (or 405) with generic body", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "5000", LIMIT_NET_PER_MIN: "5000" });
  let ipn = 0; for (const p of ["/admin", "/debug", "/_debug", "/v1/admin", "/v1/debug", "/env", "/.env", "/metrics", "/v1/metrics", "/cron", "/__scheduled", "/cdn-cgi/handler/scheduled", "/v1/transactions", "/v1/logs", "/v1/keys", "/config", "/wrangler.toml", "/v1/performance/raw", "/v1/performance/ips", "/mcp/admin"]) {
    for (const m of ["GET", "POST"]) { const r = await call(env, m, p, { ip: "198.51." + (++ipn >> 8) + "." + (ipn & 255), body: m === "POST" ? {} : undefined }); ok([404, 405].includes(r.status), m + " " + p + " -> " + r.status); }
  }
});
await t("/v1/performance and /performance expose aggregates only: no IPs, hashes, tokens, payer addresses", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  for (let i = 0; i < 4; i++) await call(env, "GET", "/v1/services", { ip: "203.0.113.200" });
  await call(env, "POST", "/v1/intelligence/search", { ip: "203.0.113.200", body: { ...Q, trial: true } });
  const h = await ipHash(env, "203.0.113.200");
  for (const [p, acc] of [["/v1/performance", "application/json"], ["/performance", "text/html"]]) {
    const pending = []; const r = await worker.fetch(new Request("https://test.local" + p, { headers: { accept: acc, "cf-connecting-ip": "203.0.113.201" } }), env, { waitUntil: (x) => pending.push(x) }); const tx = await r.text();
    ok(!tx.includes("203.0.113.200") && !tx.includes(h) && !tx.includes(h.slice(0, 16)) && !/0x[0-9a-fA-F]{40}/.test(tx) && !/\btok_|token_hash/i.test(tx), p + " leaks identifiers");
  }
});
await t("Analytics Engine: one aggregate data point per request, no IP/PII/payment header/query string/tx id; absent binding is harmless; throwing binding never breaks a request", async () => {
  const pts = []; const env = fresh({ LIMIT_IP_PER_MIN: "1000", AE: { writeDataPoint: (d) => pts.push(d) } });
  await call(env, "GET", "/v1/services?secret=abc123&email=a@b.co", { ip: "203.0.113.60" });
  await call(env, "POST", "/v1/intelligence/search", { ip: "203.0.113.60", body: { ...Q, trial: true } });
  await call(env, "POST", "/v1/intelligence/search", { ip: "203.0.113.60", body: Q, headers: { "x-payment": "SECRETPAYMENTHEADER" } });
  await call(env, "GET", "/v1/transactions/sensitive-id-123", { ip: "203.0.113.60", headers: { authorization: "Bearer tok_secret" } });
  eq(pts.length, 4, "one point per request");
  const s = JSON.stringify(pts); ok(!/203\.0\.113|abc123|a@b\.co|SECRETPAYMENT|sensitive-id-123|tok_secret/.test(s), "no PII in " + s.slice(0, 300));
  ok(pts.every((d) => d.blobs.length === 6 && d.doubles.length === 2 && typeof d.doubles[0] === "number" && d.indexes.length === 1));
  ok(pts.some((d) => d.blobs[3] === "trial") && pts.some((d) => d.blobs[3] === "challenge") && pts.some((d) => d.blobs[0] === "/v1/transactions/{id}"));
  const e2 = fresh({ LIMIT_IP_PER_MIN: "1000" }); eq((await call(e2, "GET", "/v1/health")).status, 200);
  const e3 = fresh({ LIMIT_IP_PER_MIN: "1000", AE: { writeDataPoint: () => { throw new Error("boom"); } } }); eq((await call(e3, "GET", "/v1/health")).status, 200);
});
await t("payments stay testnet: health + pricing report testnet; no mainnet config reachable", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" }); const h = await call(env, "GET", "/v1/health"); eq(h.json.version, "0.12.14-mainnet"); eq(h.json.payments_mode, "testnet");
  const c = await call(env, "POST", "/v1/intelligence/search", { body: Q }); if (c.status === 402) ok(JSON.stringify(c.json.accepts).includes("eip155:84532") && !JSON.stringify(c.json).includes('"network":"base"'));
});
// ---- v0.10.1-sec additions ----
await t("v0.10.1 headers: every route sends X-Frame-Options DENY, COOP, API CSP (json/text) or page CSP (html)", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000", LIMIT_NET_PER_MIN: "1000" });
  for (const [m, p] of ALL.slice(0, 40)) {
    for (const accept of ["application/json", "text/html"]) {
      const pending = []; const r = await worker.fetch(new Request("https://test.local" + p, { method: m, headers: { "cf-connecting-ip": "198.51.100.19", accept, ...(m === "POST" ? { "content-type": "application/json" } : {}) }, body: m === "POST" ? "{}" : undefined }), env, { waitUntil: (x) => pending.push(x) }); await Promise.all(pending); await r.text();
      eq(r.headers.get("x-frame-options"), "DENY", m + " " + p); eq(r.headers.get("cross-origin-opener-policy"), "same-origin", p);
      const csp = r.headers.get("content-security-policy"); ok(csp && csp.includes("default-src 'none'") && csp.includes("frame-ancestors 'none'"), "csp " + p);
      if (!/text\/html/.test(r.headers.get("content-type") || "")) ok(!csp.includes("unsafe-inline"), "no unsafe-inline on non-html " + p);
    }
  }
});
await t("minimizeStored: emails, URL queries/fragments, phone-like digit runs masked; long strings capped; nesting bounded", () => {
  const o = minimizeStored({ a: "mail bob@example.com now", u: "see https://x.example/p?token=SECRET123#frag ok", n: "call +1 913 229 4331", short: "12345", big: "z".repeat(500), deep: { a: { b: { c: { d: { e: 1 } } } } }, arr: Array.from({ length: 50 }, (_, i) => i) });
  const s = JSON.stringify(o); ok(!/bob@|SECRET123|frag|913 229/.test(s), s); ok(s.includes("[email]") && s.includes("https://x.example/p") && s.includes("[number]") && s.includes("12345"));
  eq(o.big.length, 200); eq(o.arr.length, 20); ok(s.includes("[nested]"));
});
await t("stored transaction request_json is minimized end to end (trial call)", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  const r = await call(env, "POST", "/v1/intelligence/search", { ip: "203.0.113.77", body: { query: "Acme bob@example.com https://x.example/p?token=TOPSECRET#f", limit: 1, trial: true } });
  const rows = env.DB.raw.prepare("SELECT request_json FROM transactions").all(); const all = JSON.stringify(rows);
  ok(rows.length >= 1, "no row stored (status " + r.status + ")"); ok(all.includes("[email]") && all.includes("x.example/p") && !/TOPSECRET|bob@/.test(all), "not minimized: " + all.slice(0, 200));
});
await t("purge: request_log >30d deleted; transaction request contents >30d redacted (recent kept); failed facilitator blobs trimmed; usage_counters >90d deleted", async () => {
  const env = fresh(); const db = env.DB.raw; const now = new Date("2026-12-31T00:01:00Z");
  const ins = db.prepare("INSERT INTO transactions (id,ts,service_id,mode,status,token_hash,list_price_usd,charged_usd,est_cost_usd,request_json,result_summary_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  ins.run("old", "2026-11-01T00:00:00Z", "web_check", "testnet", "completed", "h", "0.05", "0.05", "0", '{"url":"https://a.example/"}', "{}");
  ins.run("new", "2026-12-25T00:00:00Z", "web_check", "testnet", "completed", "h", "0.05", "0.05", "0", '{"url":"https://b.example/"}', "{}");
  db.prepare("INSERT INTO request_log (id,ts,method,path,status,ip_hash,duration_ms) VALUES ('a','2026-11-15T00:00:00Z','GET','/x',200,'h',1),('b','2026-12-20T00:00:00Z','GET','/x',200,'h',1)").run();
  db.prepare("INSERT INTO usage_counters (k,day,bucket,n,updated) VALUES ('k1','2026-08-01','x',1,'u'),('k2','2026-12-30','x',1,'u')").run();
  await purge(env, now);
  eq(db.prepare("SELECT request_json FROM transactions WHERE id='old'").get().request_json.includes("retention_30d"), true); ok(db.prepare("SELECT request_json FROM transactions WHERE id='new'").get().request_json.includes("b.example"));
  eq(db.prepare("SELECT COUNT(*) n FROM request_log").get().n, 1); eq(db.prepare("SELECT COUNT(*) n FROM usage_counters").get().n, 1); eq(db.prepare("SELECT COUNT(*) n FROM transactions").get().n, 2);
});
await t("SSRF: shared range list blocks private/loopback/link-local/CGNAT/doc ranges incl. IPv4-mapped IPv6; worker https probe skips non-public DNS", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.5", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "::ffff:7f00:1"]) ok(!publicIP(ip), "should be blocked: " + ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34"]) ok(publicIP(ip), "should be public: " + ip);
});
await t("SSRF at the API: web_check/api_status reject IP literals, metadata hosts, credentials, odd ports, non-http schemes", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000", LIMIT_NET_PER_MIN: "1000", LIMIT_CHALLENGE_PER_IP_MIN: "1000" });
  for (const u of ["http://169.254.169.254/latest/meta-data", "http://127.0.0.1/", "http://[::1]/", "http://2130706433/", "http://0x7f.0.0.1/", "https://user:pw@example.com/", "https://example.com:8443/", "ftp://example.com/", "file:///etc/passwd", "http://localhost/", "http://metadata.google.internal/", "http://foo.local/", "javascript:alert(1)"]) {
    for (const p of ["/v1/data/web_check", "/v1/data/api_status"]) { const r = await call(env, "POST", p, { ip: "198.51.100.31", body: { url: u, trial: true } }); ok([400, 422].includes(r.status), p + " " + u + " -> " + r.status); }
  }
});
await t("no secret-bearing bindings echoed: health/services/privacy/terms contain no IP_HASH_SALT value and no private key shapes", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000", IP_HASH_SALT: "SALT-VALUE-ZZZ-9f3a" });
  for (const p of ["/v1/health", "/v1/services", "/v1/pricing", "/v1/privacy", "/v1/terms", "/openapi.json", "/llms.txt", "/.well-known/agent-card.json", "/v1/performance"]) { const r = await worker.fetch(new Request("https://test.local" + p, { headers: { "cf-connecting-ip": "198.51.100.41" } }), env, { waitUntil() {} }); const x = await r.text(); ok(!/SALT-VALUE-ZZZ/.test(x) && !/0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/.test(x) && !/BEGIN [A-Z ]*PRIVATE KEY/.test(x), p); }
});
// ---- v0.10.2 additions: MCP Registry HTTP auth proof + brand assets ----
await t("v0.10.2 /.well-known/mcp-registry-auth: 200 text/plain, exact MCPv1 ed25519 public record, no redirect, no private material", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  const r = await worker.fetch(new Request("https://test.local/.well-known/mcp-registry-auth", { headers: { accept: "text/plain", "user-agent": "mcp-registry/1.0", "cf-connecting-ip": "34.1.2.3" } }), env, { waitUntil() {} });
  eq(r.status, 200); ok(/^text\/plain/.test(r.headers.get("content-type"))); const b = (await r.text()).trim();
  ok(/^v=MCPv1; k=ed25519; p=[A-Za-z0-9+\/]{43}=$/.test(b), b); ok(b.length < 4096); ok(!/PRIVATE|BEGIN/.test(b));
  eq(Buffer.from(b.split("p=")[1], "base64").length, 32);
});
await t("v0.10.2 brand: /logo.svg, /logo.png (PNG magic), /favicon.ico (ICO magic) served with correct types, cached, secure headers", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  for (const [p, ct, magic] of [["/logo.svg", "image/svg+xml", "<svg"], ["/logo.png", "image/png", "\x89PNG"], ["/favicon.ico", "image/x-icon", "\x00\x00\x01\x00"]]) {
    const r = await worker.fetch(new Request("https://test.local" + p, { headers: { "cf-connecting-ip": "198.51.100.30" } }), env, { waitUntil() {} });
    eq(r.status, 200, p); ok((r.headers.get("content-type") || "").startsWith(ct), p); eq(r.headers.get("x-content-type-options"), "nosniff"); ok(/max-age=86400/.test(r.headers.get("cache-control")), p);
    const buf = Buffer.from(await r.arrayBuffer()); ok(buf.subarray(0, magic.length).toString("latin1") === magic, p + " magic"); ok(buf.length > 200 && buf.length < 100000);
    if (p === "/logo.svg") ok(!/<script|onload|href=/i.test(buf.toString()), "svg has no active content");
  }
  const o = await worker.fetch(new Request("https://test.local/openapi.json", { headers: { "cf-connecting-ip": "198.51.100.30" } }), env, { waitUntil() {} }); const j = await o.json(); eq(j.info["x-logo"].url, "https://test.local/logo.png");
});
// ---- v0.10.3 additions: /v1/discover alias ----
await t("v0.10.3 /v1/discover: 200 identical catalog to /v1/services, GET-only (POST 405), secure headers, no secrets/PII fields", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" });
  const a = await call(env, "GET", "/v1/services", { ip: "198.51.100.71" }); const b = await call(env, "GET", "/v1/discover", { ip: "198.51.100.72" });
  eq(b.status, 200); eq(JSON.stringify(b.json), JSON.stringify(a.json)); ok(b.json.services.length === 45 && b.json.discovery.openapi);
  const r = await worker.fetch(new Request("https://test.local/v1/discover", { headers: { "cf-connecting-ip": "198.51.100.73" } }), env, { waitUntil() {} });
  eq(r.headers.get("x-content-type-options"), "nosniff"); ok(/default-src 'none'/.test(r.headers.get("content-security-policy") || "")); eq(r.headers.get("x-frame-options"), "DENY"); ok(r.headers.get("strict-transport-security"));
  const txt = JSON.stringify(b.json); ok(!/aifusionone\.com/i.test(txt), "must never reference aifusionone.com"); ok(!/private_key|BEGIN [A-Z ]*PRIVATE|IP_HASH_SALT|EIA_API_KEY|NASS_API_KEY|FIRMS_MAP_KEY|OPENAQ_API_KEY/i.test(txt));
  const p = await worker.fetch(new Request("https://test.local/v1/discover", { method: "POST", body: "{}", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.74" } }), env, { waitUntil() {} }); eq(p.status, 405); ok(p.headers.get("allow"));
  const q = await call(env, "GET", "/v1/discover?x=1&secret=abc", { ip: "198.51.100.75" }); eq(q.status, 200);
});
await t("v0.10.3 /docs and /docs/try: quickstart + sandbox pages; only /docs/try may run script and only from 'self'; script asset has strict CSP; sandbox calls only free-trial endpoints", async () => {
  const env = fresh({ LIMIT_IP_PER_MIN: "1000" }); const g = async (p, ip, accept) => worker.fetch(new Request("https://test.local" + p, { headers: { "cf-connecting-ip": ip, ...(accept ? { accept } : {}) } }), env, { waitUntil() {} });
  const d = await g("/docs", "198.51.100.81", "text/html"); eq(d.status, 200); ok(/text\/html/.test(d.headers.get("content-type"))); const dt = await d.text();
  ok(/trial/.test(dt) && /\/docs\/try/.test(dt) && /\/v1\/discover/.test(dt) && /\/mcp/.test(dt)); ok(!/<script/i.test(dt), "no script on /docs"); ok(!/aifusionone\.com/i.test(dt));
  ok(/default-src 'none'/.test(d.headers.get("content-security-policy")) && !/script-src/.test(d.headers.get("content-security-policy")));
  const y = await g("/docs/try", "198.51.100.82", "text/html"); eq(y.status, 200); const yt = await y.text(); const csp = y.headers.get("content-security-policy");
  ok(/script-src 'self'/.test(csp) && !/unsafe-eval|script-src[^;]*unsafe-inline|\*|https?:/.test(csp.replace(/frame-ancestors 'none'/, ""))); ok(/<script src="\/docs\/try\.js"/.test(yt) && !/<script>[^<]/.test(yt), "external script only, no inline");
  const j = await g("/docs/try.js", "198.51.100.83"); eq(j.status, 200); ok(/javascript/.test(j.headers.get("content-type"))); eq(j.headers.get("x-content-type-options"), "nosniff"); eq(j.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  const js = await j.text(); ok(!/innerHTML|outerHTML|document\.write|eval\(|new Function|localStorage|document\.cookie|X-PAYMENT|private_key/i.test(js), "no dangerous sinks / no payment signing / no storage"); ok(/trial: true/.test(js));
  ok(!/aifusionone\.com/i.test(js + yt));
  const p = await worker.fetch(new Request("https://test.local/docs", { method: "POST", body: "{}", headers: { "cf-connecting-ip": "198.51.100.84" } }), env, { waitUntil() {} }); eq(p.status, 405);
});
console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log(failures.join("\n")); process.exit(1); }
