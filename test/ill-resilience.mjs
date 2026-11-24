// Unit tests for ILL upstream resilience. No network. Usage: node test/ill-resilience.mjs
import {
  makeGetJson,
  __resetIllCache,
  __seedIllCache,
  __setIllResilienceHooks,
  __resetIllResilienceHooks,
  __getIllBreaker,
  isRetryableStatus,
  ERR,
  structuredDegraded,
} from "../aifusionone-prod/src/ill-resilience.js";

let pass = 0, fail = 0; const failures = [];
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; failures.push(n + " — " + e.message); console.log("FAIL", n, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

function R(body, status = 200, json = true) {
  const text = json ? JSON.stringify(body) : String(body);
  return new Response(text, { status, headers: { "content-type": json ? "application/json" : "text/html" } });
}

function setup() {
  __resetIllCache();
  __resetIllResilienceHooks();
  __setIllResilienceHooks({ sleep: async () => {}, random: () => 0, now: () => 1_000_000 });
}

await t("5xx/52x are retryable; 4xx are not", () => {
  ok(isRetryableStatus(521, ERR.UNAVAILABLE));
  ok(isRetryableStatus(500, ERR.UNAVAILABLE));
  ok(isRetryableStatus(0, ERR.TIMEOUT));
  ok(!isRetryableStatus(404, ERR.NOT_FOUND));
  ok(!isRetryableStatus(400, ERR.HTTP_4XX));
  ok(!isRetryableStatus(429, ERR.HTTP_4XX));
});

await t("structured degraded errors never use a raw 521 as status", () => {
  const d = structuredDegraded(ERR.UNAVAILABLE, { upstream_status: 521 });
  eq(d.ok, false);
  eq(d.status, 0);
  eq(d.error_code, ERR.UNAVAILABLE);
  eq(d.upstream_status, 521);
  ok(d.status !== 521);
});

await t("521 is retried with exponential backoff, max 3 attempts, then structured UPSTREAM_UNAVAILABLE", async () => {
  setup();
  const sleeps = [];
  __setIllResilienceHooks({ sleep: async (ms) => { sleeps.push(ms); }, random: () => 0, now: () => 1_000_000 });
  let n = 0;
  const getJson = makeGetJson(async () => { n++; return R("<html>error</html>", 521, false); });
  const out = await getJson("https://openlibrary.org/search.json?q=x", { cacheTtlMs: 1000, cacheKey: "ol:t521" });
  eq(n, 3, "attempts");
  eq(out.ok, false);
  eq(out.status, 0, "never a raw 521");
  eq(out.error_code, ERR.UNAVAILABLE);
  eq(out.upstream_status, 521);
  eq(out.attempts, 3);
  eq(sleeps.length, 2);
  eq(sleeps[0], 200); // 200 * 2^0 + 0 jitter
  eq(sleeps[1], 400);
});

await t("521 then success uses the later attempt and caches it", async () => {
  setup();
  let n = 0;
  const getJson = makeGetJson(async () => {
    n++;
    if (n < 2) return R("nope", 521, false);
    return R({ ok: true, docs: [1] });
  });
  const out = await getJson("https://openlibrary.org/search.json?q=y", { cacheTtlMs: 60_000, cacheKey: "ol:t521ok" });
  eq(n, 2);
  eq(out.ok, true);
  eq(out.cache_hit, false);
  eq(out.json.ok, true);
  const hit = await getJson("https://openlibrary.org/search.json?q=y", { cacheTtlMs: 60_000, cacheKey: "ol:t521ok" });
  eq(hit.cache_hit, true);
  eq(hit.ok, true);
  eq(hit.stale, false);
});

await t("timeout is retried 3 times and returns UPSTREAM_TIMEOUT", async () => {
  setup();
  let n = 0;
  const getJson = makeGetJson(async (_url, init) => {
    n++;
    return new Promise((_, reject) => {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      init.signal.addEventListener("abort", () => reject(err));
    });
  }, { attemptTimeoutMs: 20 });
  const t0 = Date.now();
  const out = await getJson("https://openlibrary.org/search.json?q=slow", { timeout: 20, cacheKey: "ol:timeout" });
  eq(n, 3);
  eq(out.ok, false);
  eq(out.status, 0);
  eq(out.error_code, ERR.TIMEOUT);
  ok(Date.now() - t0 < 2000, "sleep hook is a no-op so the test is fast");
});

await t("404 is not retried and returns structured UPSTREAM_NOT_FOUND", async () => {
  setup();
  let n = 0;
  const getJson = makeGetJson(async () => { n++; return R({ error: "not found" }, 404); });
  const out = await getJson("https://openlibrary.org/isbn/0000000000000.json", { cacheKey: "ol:404" });
  eq(n, 1, "no retries on 4xx");
  eq(out.ok, false);
  eq(out.status, 404);
  eq(out.error_code, ERR.NOT_FOUND);
});

await t("stale cache is served during an outage (stale-while-revalidate / stale-if-error)", async () => {
  setup();
  __seedIllCache("ol:stale", { ok: true, status: 200, json: { docs: [{ title: "Crime and punishment" }] }, error: null, error_code: null }, { freshMs: -1, staleMs: 86_400_000 });
  let n = 0;
  const getJson = makeGetJson(async () => { n++; return R("down", 521, false); });
  const out = await getJson("https://openlibrary.org/search.json?q=crime", { cacheTtlMs: 1000, cacheKey: "ol:stale" });
  eq(n, 3);
  eq(out.ok, true);
  eq(out.stale, true);
  eq(out.cache_hit, true);
  eq(out.json.docs[0].title, "Crime and punishment");
  eq(out.upstream_error_code, ERR.UNAVAILABLE);
  eq(out.status, 200);
});

await t("circuit breaker opens after repeated failures and then fails fast, serving stale if present", async () => {
  setup();
  __setIllResilienceHooks({ sleep: async () => {}, random: () => 0, now: () => 1_000_000, failureThreshold: 2, maxAttempts: 1, openMs: 30_000 });
  let n = 0;
  const getJson = makeGetJson(async () => { n++; return R("down", 521, false); }, { maxAttempts: 1, failureThreshold: 2 });
  // hooks.failureThreshold is used by recordFailure; maxAttempts 1 so each call is one failure
  await getJson("https://openlibrary.org/a", { cacheKey: "ol:a1" });
  await getJson("https://openlibrary.org/b", { cacheKey: "ol:b1" });
  eq(__getIllBreaker("openlibrary.org").state, "open");
  const after = n;
  __seedIllCache("ol:c", { ok: true, status: 200, json: { stale: true }, error: null }, { freshMs: -1, staleMs: 86_400_000 });
  const stale = await getJson("https://openlibrary.org/c", { cacheTtlMs: 1000, cacheKey: "ol:c" });
  eq(n, after, "open circuit does not fetch");
  eq(stale.ok, true);
  eq(stale.stale, true);
  eq(stale.upstream_error_code, ERR.CIRCUIT_OPEN);
  const none = await getJson("https://openlibrary.org/d", { cacheKey: "ol:d" });
  eq(n, after);
  eq(none.ok, false);
  eq(none.error_code, ERR.CIRCUIT_OPEN);
  eq(none.status, 0);
});

await t("4xx does not open the circuit breaker", async () => {
  setup();
  __setIllResilienceHooks({ sleep: async () => {}, random: () => 0, now: () => 1_000_000, failureThreshold: 1 });
  const getJson = makeGetJson(async () => R({}, 404), { failureThreshold: 1 });
  await getJson("https://openlibrary.org/isbn/1.json", { cacheKey: "ol:nb" });
  eq(__getIllBreaker("openlibrary.org").state, "closed");
  eq(__getIllBreaker("openlibrary.org").failures, 0);
});

console.log("\nILL RESILIENCE RESULTS: " + pass + " passed, " + fail + " failed");
if (failures.length) { for (const f of failures) console.log("  - " + f); process.exit(1); }
