// Shared ILL upstream resilience: retries, TTL cache with stale-while-revalidate,
// circuit breaker, and structured degraded errors. No secrets or bindings.
// Used by production src/ill.js and the aifusionone-test ill-free.js copy.

export const ILL_MAX_ATTEMPTS = 3;
export const ILL_ATTEMPT_TIMEOUT_MS = 5000;
export const ILL_BREAKER_FAILURES = 5;
export const ILL_BREAKER_OPEN_MS = 30_000;
export const ILL_STALE_TTL_MS = 24 * 3600e3;
export const ILL_CACHE_MAX = 200;

export const ERR = {
  TIMEOUT: "UPSTREAM_TIMEOUT",
  NETWORK: "UPSTREAM_NETWORK",
  NOT_FOUND: "UPSTREAM_NOT_FOUND",
  HTTP_4XX: "UPSTREAM_HTTP_4XX",
  UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
  INVALID_JSON: "UPSTREAM_INVALID_JSON",
  CIRCUIT_OPEN: "CIRCUIT_OPEN",
};

const mem = new Map();
const breakers = new Map();

let hooks = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  random: Math.random,
  now: () => Date.now(),
  maxAttempts: ILL_MAX_ATTEMPTS,
  attemptTimeoutMs: ILL_ATTEMPT_TIMEOUT_MS,
  failureThreshold: ILL_BREAKER_FAILURES,
  openMs: ILL_BREAKER_OPEN_MS,
};

export function __setIllResilienceHooks(next = {}) {
  hooks = { ...hooks, ...next };
}

export function __resetIllResilienceHooks() {
  hooks = {
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    random: Math.random,
    now: () => Date.now(),
    maxAttempts: ILL_MAX_ATTEMPTS,
    attemptTimeoutMs: ILL_ATTEMPT_TIMEOUT_MS,
    failureThreshold: ILL_BREAKER_FAILURES,
    openMs: ILL_BREAKER_OPEN_MS,
  };
}

export function __resetIllCache() {
  mem.clear();
  breakers.clear();
}

export function __seedIllCache(key, val, { freshMs = 3600e3, staleMs = ILL_STALE_TTL_MS } = {}) {
  evictIfNeeded();
  const now = hooks.now();
  const copy = cloneResult(val);
  mem.set(key, { val: copy, freshUntil: now + freshMs, staleUntil: now + freshMs + staleMs });
}

export function __getIllBreaker(host) {
  return breakers.get(host) || { state: "closed", failures: 0, openedAt: 0 };
}

function evictIfNeeded() {
  while (mem.size >= ILL_CACHE_MAX) {
    const first = mem.keys().next().value;
    if (first === undefined) break;
    mem.delete(first);
  }
}

function cloneResult(val) {
  return {
    ok: !!val.ok,
    status: val.status || 0,
    json: val.json == null ? null : JSON.parse(JSON.stringify(val.json)),
    error: val.error || null,
    error_code: val.error_code || null,
  };
}

function cacheRead(key) {
  const h = mem.get(key);
  if (!h) return { fresh: null, stale: null };
  const now = hooks.now();
  if (now > h.staleUntil) {
    mem.delete(key);
    return { fresh: null, stale: null };
  }
  if (now <= h.freshUntil) return { fresh: cloneResult(h.val), stale: null };
  return { fresh: null, stale: cloneResult(h.val) };
}

function cacheWrite(key, val, ttlMs) {
  if (!ttlMs) return;
  evictIfNeeded();
  const now = hooks.now();
  mem.set(key, { val: cloneResult(val), freshUntil: now + ttlMs, staleUntil: now + ttlMs + ILL_STALE_TTL_MS });
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return "unknown"; }
}

function breakerOf(host) {
  let b = breakers.get(host);
  if (!b) {
    b = { state: "closed", failures: 0, openedAt: 0 };
    breakers.set(host, b);
  }
  const now = hooks.now();
  if (b.state === "open" && now - b.openedAt >= hooks.openMs) {
    b.state = "half_open";
  }
  return b;
}

function recordSuccess(host) {
  const b = breakerOf(host);
  b.state = "closed";
  b.failures = 0;
  b.openedAt = 0;
}

function recordFailure(host) {
  const b = breakerOf(host);
  b.failures += 1;
  if (b.state === "half_open" || b.failures >= hooks.failureThreshold) {
    b.state = "open";
    b.openedAt = hooks.now();
  }
}

export function isRetryableStatus(status, error_code) {
  if (error_code === ERR.TIMEOUT || error_code === ERR.NETWORK || error_code === ERR.INVALID_JSON) return true;
  if (error_code === ERR.NOT_FOUND || error_code === ERR.HTTP_4XX) return false;
  const s = Number(status) || 0;
  if (s >= 500 && s <= 599) return true;
  if (s >= 520 && s <= 530) return true;
  return s === 0;
}

function classify(status, error, jsonOk) {
  if (error === "timeout") return { error: "timeout", error_code: ERR.TIMEOUT };
  if (error === "network") return { error: "network", error_code: ERR.NETWORK };
  if (status === 404) return { error: "http", error_code: ERR.NOT_FOUND };
  if (status >= 400 && status < 500) return { error: "http", error_code: ERR.HTTP_4XX };
  if (status >= 500) return { error: "http", error_code: ERR.UNAVAILABLE };
  if (!jsonOk) return { error: "invalid_json", error_code: ERR.INVALID_JSON };
  return { error: null, error_code: null };
}

function backoffMs(failedAttemptIndex) {
  const base = 200 * (2 ** failedAttemptIndex);
  return Math.floor(base + hooks.random() * base);
}

function decorate(base, extra) {
  return { cache_hit: false, stale: false, attempts: 1, circuit_state: "closed", upstream_status: base.status || 0, ...base, ...extra };
}

export function structuredDegraded(error_code, { status = 0, message, attempts = 0, circuit_state = "closed", upstream_status = 0 } = {}) {
  return decorate({
    ok: false,
    status: 0,
    json: null,
    error: error_code === ERR.TIMEOUT ? "timeout" : error_code === ERR.NETWORK ? "network" : error_code === ERR.INVALID_JSON ? "invalid_json" : "unavailable",
    error_code,
    message: message || "Upstream source is unavailable. This is a degraded response, not a raw upstream status.",
    attempts,
    circuit_state,
    upstream_status,
  });
}

export function makeGetJson(fetchFn, opts = {}) {
  const maxAttempts = opts.maxAttempts ?? hooks.maxAttempts;
  const defaultTimeout = opts.attemptTimeoutMs ?? hooks.attemptTimeoutMs;
  const defaultHeaders = opts.headers || {};

  return async function getJson(url, { timeout, cacheTtlMs = 0, cacheKey, headers } = {}) {
    const key = cacheKey || url;
    const host = hostOf(url);
    const attemptTimeout = timeout == null ? defaultTimeout : timeout;

    const cached = cacheRead(key);
    if (cached.fresh) {
      return decorate(cached.fresh, { cache_hit: true, stale: false, attempts: 0, circuit_state: breakerOf(host).state, ok: true });
    }

    const br = breakerOf(host);
    if (br.state === "open") {
      if (cached.stale) {
        return decorate(cached.stale, {
          ok: true,
          cache_hit: true,
          stale: true,
          attempts: 0,
          circuit_state: "open",
          error: null,
          error_code: null,
          upstream_error_code: ERR.CIRCUIT_OPEN,
          message: "Served stale cache because the circuit breaker is open.",
        });
      }
      return structuredDegraded(ERR.CIRCUIT_OPEN, { circuit_state: "open", message: "Circuit breaker is open; no stale cache is available." });
    }

    let last = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) await hooks.sleep(backoffMs(attempt - 2));
      last = await oneAttempt(fetchFn, url, attemptTimeout, headers || defaultHeaders);
      last.attempts = attempt;
      last.circuit_state = breakerOf(host).state;

      if (last.ok) {
        recordSuccess(host);
        if (cacheTtlMs) cacheWrite(key, last, cacheTtlMs);
        return decorate(last, { cache_hit: false, stale: false, attempts: attempt, circuit_state: "closed" });
      }

      const retryable = isRetryableStatus(last.status, last.error_code);
      if (retryable) recordFailure(host);
      if (!retryable) {
        return decorate(last, { cache_hit: false, stale: false, attempts: attempt, circuit_state: breakerOf(host).state, status: last.error_code === ERR.NOT_FOUND ? 404 : (last.status >= 400 && last.status < 500 ? last.status : 0) });
      }
      if (attempt === maxAttempts) break;
    }

    if (cached.stale) {
      return decorate(cached.stale, {
        ok: true,
        cache_hit: true,
        stale: true,
        attempts: last.attempts,
        circuit_state: breakerOf(host).state,
        error: null,
        error_code: null,
        upstream_error_code: last.error_code,
        upstream_status: last.upstream_status || last.status || 0,
        message: "Served stale cache after upstream failure.",
      });
    }

    return structuredDegraded(last.error_code || ERR.UNAVAILABLE, {
      attempts: last.attempts,
      circuit_state: breakerOf(host).state,
      upstream_status: last.upstream_status || last.status || 0,
    });
  };
}

async function oneAttempt(fetchFn, url, timeoutMs, headers = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(url, {
      method: "GET",
      redirect: "follow",
      headers,
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    const jsonOk = json != null;
    const cls = classify(r.status, r.ok && !jsonOk ? "invalid_json" : (r.ok ? null : "http"), r.ok && jsonOk);
    const ok = r.ok && jsonOk;
    return {
      ok,
      status: ok ? r.status : (cls.error_code === ERR.NOT_FOUND ? 404 : (r.status >= 400 && r.status < 500 ? r.status : 0)),
      json,
      error: cls.error,
      error_code: cls.error_code,
      upstream_status: r.status,
      cache_hit: false,
      stale: false,
    };
  } catch (e) {
    const isTimeout = e && (e.name === "AbortError" || e.name === "TimeoutError" || e.message === "The operation was aborted" || /aborted|timeout/i.test(String(e && e.message)));
    const cls = classify(0, isTimeout ? "timeout" : "network", false);
    return {
      ok: false,
      status: 0,
      json: null,
      error: cls.error,
      error_code: cls.error_code,
      upstream_status: 0,
      cache_hit: false,
      stale: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function sourceError(name, result) {
  return {
    source: name,
    error_code: result.error_code || (result.stale ? result.upstream_error_code : null) || ERR.UNAVAILABLE,
    message: result.message || null,
    upstream_status: result.upstream_status || 0,
    attempts: result.attempts || 0,
    stale_served: !!result.stale,
    cache_hit: !!result.cache_hit,
    circuit_state: result.circuit_state || null,
  };
}
