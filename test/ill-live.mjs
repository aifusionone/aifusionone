// Live checks against the isolated aifusionone-test Worker. Never hits production write paths.
const TEST = "https://aifusionone-test.allaihq.workers.dev";
const PROD = "https://theaiworldnetwork.com";
const ISBN = "9780140449136"; // Crime and Punishment, Penguin

let pass = 0, fail = 0;
const failures = [];
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; failures.push(n + " — " + e.message); console.log("FAIL", n, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

async function get(url, init = {}) {
  const res = await fetch(url, { ...init, redirect: "follow" });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, headers: res.headers, json, text };
}

console.log("ILL live tests  " + TEST);

await t("production health is unchanged (0.12.12-mainnet)", async () => {
  const r = await get(PROD + "/v1/health");
  ok(r.status === 200 && r.json, "prod health not 200 json: " + r.status);
  const ver = r.json.version || r.json.code_version || r.json.service_version;
  ok(String(ver).includes("0.12.12-mainnet") || String(r.text).includes("0.12.12-mainnet") || r.json.payments_mode === "mainnet", "prod version/mode unexpected: " + JSON.stringify({ ver, mode: r.json.payments_mode, keys: Object.keys(r.json) }).slice(0, 400));
});

await t("test health stays 0.12.12-test with payments off", async () => {
  const r = await get(TEST + "/v1/health");
  eq(r.status, 200);
  ok(String(r.json.version || "").includes("0.12.12-test") || String(r.text).includes("0.12.12-test"), "test version: " + JSON.stringify(r.json).slice(0, 300));
  ok(r.headers.get("x-afo-environment") === "test");
});

await t("GET /v1/ill describes the three endpoints", async () => {
  const r = await get(TEST + "/v1/ill");
  eq(r.status, 200);
  ok(r.json.endpoints.search && r.json.endpoints.availability && r.json.endpoints.request_packet);
  ok(r.headers.get("x-afo-ill"));
});

await t("GET /v1/ill/search?isbn=9780140449136 returns Crime and Punishment with identifiers", async () => {
  const r = await get(TEST + "/v1/ill/search?isbn=" + ISBN + "&limit=3");
  eq(r.status, 200, r.text.slice(0, 300));
  eq(r.json.ok, true);
  ok(r.json.result_count >= 1, "no results: " + JSON.stringify(r.json).slice(0, 400));
  const hit = r.json.results.find((x) => /crime and punishment/i.test(x.title || "")) || r.json.results[0];
  ok(hit && hit.title, "missing title");
  ok(hit.identifiers && (hit.identifiers.isbn_13 === ISBN || (hit.identifiers.isbns || []).includes(ISBN) || hit.identifiers.isbn_10 === "0140449132"), "missing isbn on " + JSON.stringify(hit.identifiers));
  ok(hit.links && /worldcat\.org/.test(hit.links.worldcat || ""), "missing worldcat link");
  ok(Array.isArray(r.json.sources) && r.json.sources.length >= 1);
});

await t("GET /v1/ill/search?q=crime+and+punishment+dostoyevsky returns results", async () => {
  const r = await get(TEST + "/v1/ill/search?q=" + encodeURIComponent("crime and punishment dostoyevsky") + "&limit=3");
  eq(r.status, 200, r.text.slice(0, 300));
  ok(r.json.result_count >= 1);
});

await t("GET /v1/ill/availability?isbn=9780140449136 includes a WorldCat link and source blocks", async () => {
  const r = await get(TEST + "/v1/ill/availability?isbn=" + ISBN);
  eq(r.status, 200, r.text.slice(0, 300));
  ok(r.json.worldcat && r.json.worldcat.find_in_a_library && r.json.worldcat.api_used === false);
  ok(r.json.openlibrary && r.json.internetarchive && r.json.hathitrust);
  ok(r.json.summary && typeof r.json.summary.can_read_free === "boolean");
});

await t("POST /v1/ill/request-packet builds a not-submitted packet", async () => {
  const r = await get(TEST + "/v1/ill/request-packet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ isbn: ISBN, need_before: "2026-12-15", notes: "test packet, do not submit" }) });
  eq(r.status, 200, r.text.slice(0, 300));
  eq(r.json.submission_status, "not_submitted");
  eq(r.json.submits_to_library, false);
  ok(r.json.bibliographic && r.json.bibliographic.title);
  ok(r.json.citations && r.json.citations.chicago);
  ok(r.json.links.worldcat_find_in_a_library);
});

await t("invalid ISBN is 422; missing query is 400", async () => {
  const a = await get(TEST + "/v1/ill/availability?isbn=1234567890");
  eq(a.status, 422);
  const s = await get(TEST + "/v1/ill/search");
  eq(s.status, 400);
});

await t("OpenAPI includes the ILL paths", async () => {
  const r = await get(TEST + "/openapi.json");
  eq(r.status, 200);
  ok(r.json.paths["/v1/ill/search"] && r.json.paths["/v1/ill/availability"] && r.json.paths["/v1/ill/request-packet"]);
});

await t("MCP tools/list includes the three free ILL tools", async () => {
  const r = await get(TEST + "/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  eq(r.status, 200, r.text.slice(0, 300));
  const names = (r.json.result && r.json.result.tools || []).map((x) => x.name);
  ok(names.includes("ill_search") && names.includes("ill_availability") && names.includes("ill_request_packet"), "tools: " + names.filter((n) => n.startsWith("ill") || n === "get_pricing").join(","));
});

await t("MCP tools/call ill_search returns structured results", async () => {
  const r = await get(TEST + "/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ill_search", arguments: { isbn: ISBN, limit: 2 } } }) });
  eq(r.status, 200, r.text.slice(0, 300));
  const sc = r.json.result && r.json.result.structuredContent;
  ok(sc && sc.ok && sc.result_count >= 1, "structured: " + JSON.stringify(r.json).slice(0, 400));
  eq(r.json.result.isError, false);
});

await t("production /v1/ill is not served (or is not this test API)", async () => {
  const r = await get(PROD + "/v1/ill/search?isbn=" + ISBN);
  ok(r.status === 404 || r.status === 405 || !(r.json && r.json.service_id === "ill_search" && r.headers.get("x-afo-ill")), "production unexpectedly serves the ILL test API: " + r.status);
});

console.log("\n" + pass + " passed, " + fail + " failed");
if (failures.length) {
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
