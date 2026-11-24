// Offline tests for the production ILL paid routes (x402-gated). Usage: node test/ill.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { SERVICES, VERSION } from "../src/worker.js";
import { ILL_DEFS, isbnPair, parseSearchInput, __resetIllCache } from "../src/ill.js";

let pass = 0, fail = 0; const failures = [];
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; failures.push(n); console.log("FAIL", n, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

const SCHEMA = readFileSync(new URL("../src/schema.sql", import.meta.url), "utf8");
const mkDb = () => { const db = new DatabaseSync(":memory:"); db.exec(SCHEMA); return { raw: db, prepare: (sql) => { let a = []; const st = db.prepare(sql); const o = { bind: (...x) => { a = x; return o; }, run: async () => { st.run(...a); return {}; }, first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }) }; return o; } }; };
const PAY_TO = "0xd5afC82baE6C48A7196Da77EFE56e305b5b444C1";
const env = { DB: mkDb(), PAYMENTS_MODE: "testnet", PAY_TO, LIMIT_IP_PER_MIN: "1000", LIMIT_NET_PER_MIN: "1000", LIMIT_CHALLENGE_PER_IP_MIN: "1000" };

const OL = { numFound: 1, docs: [{ key: "/works/OL166894W", title: "Crime and punishment", author_name: ["Fyodor Dostoyevsky"], isbn: ["9780140449136", "0140449132"], oclc: ["50937668"], lccn: ["2003275315"], publisher: ["Penguin"], edition_key: ["OL23140636M"] }] };
const VOL = { records: { "/books/OL23140636M": { isbns: ["9780140449136"], lccns: ["2003275315"], oclcs: ["50937668"], olids: ["OL23140636M"], recordURL: "https://openlibrary.org/books/OL23140636M", details: { details: { title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], publishers: ["Penguin"], publish_date: "2003" } } } }, items: [{ match: "exact", status: "lendable", itemURL: "https://archive.org/details/x" }] };
const HT = { records: { "000578050": { recordURL: "https://catalog.hathitrust.org/Record/000578050", titles: ["Crime and punishment"], oclcs: ["50937668"], lccns: ["2003275315"] } }, items: [{ htid: "mdp.1", rightsCode: "pdus", usRightsString: "Full view", itemURL: "https://hdl.handle.net/2027/mdp.1", orig: "UM" }] };
const IA = { response: { numFound: 1, docs: [{ identifier: "crimepunishment00dost_0", title: "Crime and punishment", creator: "Fyodor Dostoyevsky", isbn: ["9780140449136"], "oclc-id": ["50937668"], lccn: ["2003275315"], mediatype: "texts", "access-restricted-item": "true", "loans__status__status": "AVAILABLE" }] } };
const BOOKS = { "ISBN:9780140449136": { title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], publishers: [{ name: "Penguin" }], publish_date: "2003", key: "/books/OL23140636M", identifiers: { isbn_13: ["9780140449136"], isbn_10: ["0140449132"], lccn: ["2003275315"], oclc: ["50937668"] }, works: [{ key: "/works/OL166894W" }] } };

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  const R = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (u.includes("openlibrary.org/api/books")) return R(BOOKS);
  if (u.includes("openlibrary.org/search.json")) return R(OL);
  if (u.includes("openlibrary.org/isbn/")) return R({ key: "/books/OL23140636M", title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], isbn_13: ["9780140449136"], works: [{ key: "/works/OL166894W" }] });
  if (u.includes("openlibrary.org/api/volumes/brief")) return R(VOL);
  if (u.includes("catalog.hathitrust.org")) return R(HT);
  if (u.includes("archive.org/advancedsearch.php")) return R(IA);
  if (u.includes("loc.gov")) return R({ results: [] });
  if (u.includes("x402.org") || u.includes("facilitator")) return new Response("{}", { status: 200 });
  return realFetch(url, init);
};

let n = 0;
const call = async (method, path, body, headers = {}) => {
  const req = new Request("https://test.local" + path, { method, headers: { "cf-connecting-ip": `198.51.100.${(n++ % 200) + 1}`, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const pending = []; const r = await worker.fetch(req, env, { waitUntil: (p) => pending.push(p) }); await Promise.all(pending);
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
};
const atomic = (r) => (r.json && r.json.accepts && r.json.accepts[0] && r.json.accepts[0].maxAmountRequired) || (r.json && r.json.accepts && r.json.accepts[0] && r.json.accepts[0].amount) || null;

await t("VERSION is 0.12.14-mainnet", () => eq(VERSION, "0.12.14-mainnet"));
await t("ILL_DEFS prices match the lookup tiers ($0.05 / $0.05 / $0.10)", () => {
  eq(ILL_DEFS.find((d) => d.id === "ill_search").price, "0.05");
  eq(ILL_DEFS.find((d) => d.id === "ill_availability").price, "0.05");
  eq(ILL_DEFS.find((d) => d.id === "ill_request_packet").price, "0.10");
  for (const d of ILL_DEFS) ok(SERVICES.some((s) => s.id === d.id && s.path === d.path && s.price === d.price && s.method === "POST"));
});
await t("existing lookup prices are unchanged", () => {
  eq(SERVICES.find((s) => s.id === "basic_lookup").price, "0.05");
  eq(SERVICES.find((s) => s.id === "basic_verification").price, "0.10");
  eq(SERVICES.find((s) => s.id === "currency_convert").price, "0.05");
  eq(SERVICES.find((s) => s.id === "time_lookup").price, "0.005");
});

await t("GET /v1/ill is free (200) and describes paid endpoints", async () => {
  const r = await call("GET", "/v1/ill");
  eq(r.status, 200);
  eq(r.json.ok, true);
  eq(r.json.pricing.ill_search.amount, "0.05");
  eq(r.json.pricing.ill_request_packet.amount, "0.10");
  ok(r.json.free && r.json.free.path === "/v1/ill");
});

await t("unpaid POST /v1/ill/search returns 402 at $0.05 (50000 atomic)", async () => {
  const r = await call("POST", "/v1/ill/search", { isbn: "9780140449136" });
  eq(r.status, 402);
  eq(atomic(r), "50000", JSON.stringify(r.json).slice(0, 400));
  ok((r.json.payments_mode || r.json.accepts) && (r.json.payments_mode === "testnet" || r.json.accepts[0].network === "base-sepolia"));
});
await t("unpaid POST /v1/ill/availability returns 402 at $0.05", async () => {
  const r = await call("POST", "/v1/ill/availability", { isbn: "9780140449136" });
  eq(r.status, 402); eq(atomic(r), "50000");
});
await t("unpaid POST /v1/ill/request-packet returns 402 at $0.10 (100000 atomic)", async () => {
  const r = await call("POST", "/v1/ill/request-packet", { isbn: "9780140449136" });
  eq(r.status, 402); eq(atomic(r), "100000");
});
await t("GET on a paid ILL path is a 402 probe and does not run the lookup", async () => {
  const r = await call("GET", "/v1/ill/search?isbn=9780140449136");
  eq(r.status, 402);
});
await t("invalid ISBN is 422 and does not ask for payment", async () => {
  const r = await call("POST", "/v1/ill/availability", { isbn: "1234567890" });
  eq(r.status, 422);
  eq(r.json.error.code, "invalid_parameter");
});

await t("trial POST search returns bibliographic results and does not submit anything", async () => {
  __resetIllCache();
  const r = await call("POST", "/v1/ill/search", { isbn: "9780140449136", limit: 3, trial: true });
  eq(r.status, 200, JSON.stringify(r.json).slice(0, 400));
  eq(r.json.mode, "trial");
  ok(r.json.result_count >= 1);
  ok(r.json.results[0].title);
  ok(r.json.results[0].links.worldcat.includes("worldcat.org"));
});
await t("trial POST request-packet is not_submitted", async () => {
  __resetIllCache();
  const r = await call("POST", "/v1/ill/request-packet", { isbn: "9780140449136", trial: true });
  eq(r.status, 200, JSON.stringify(r.json).slice(0, 400));
  eq(r.json.submission_status, "not_submitted");
  eq(r.json.submits_to_library, false);
  ok(r.json.bibliographic && r.json.bibliographic.title);
});

await t("GET /v1/pricing lists ILL tools at the chosen prices; other amounts unchanged", async () => {
  const r = await call("GET", "/v1/pricing");
  eq(r.status, 200);
  const by = Object.fromEntries(r.json.prices.map((p) => [p.service_id, p]));
  eq(by.ill_search.amount, "0.05"); eq(by.ill_search.enabled, true);
  eq(by.ill_availability.amount, "0.05"); eq(by.ill_availability.enabled, true);
  eq(by.ill_request_packet.amount, "0.10"); eq(by.ill_request_packet.enabled, true);
  eq(by.basic_lookup.amount, "0.05");
  eq(by.basic_verification.amount, "0.10");
  eq(by.supplier_matching.amount, "0.25");
});
await t("OpenAPI includes free GET /v1/ill and the three paid POSTs", async () => {
  const r = await call("GET", "/openapi.json");
  eq(r.status, 200);
  ok(r.json.paths["/v1/ill"].get);
  ok(r.json.paths["/v1/ill/search"].post);
  ok(r.json.paths["/v1/ill/availability"].post);
  ok(r.json.paths["/v1/ill/request-packet"].post);
  ok(!r.json.paths["/v1/ill/search"].get);
});
await t("MCP tools/list includes the three paid ILL tools", async () => {
  const r = await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  eq(r.status, 200);
  const tools = r.json.result.tools;
  const names = tools.map((x) => x.name);
  ok(names.includes("ill_search") && names.includes("ill_availability") && names.includes("ill_request_packet"));
  const s = tools.find((x) => x.name === "ill_search");
  eq(s._meta["aifusionone/price_usd"], "0.05");
  const p = tools.find((x) => x.name === "ill_request_packet");
  eq(p._meta["aifusionone/price_usd"], "0.10");
});
await t("isbn helpers still work", () => {
  eq(isbnPair("978-0-14-044913-6").isbn_10, "0140449132");
  const q = parseSearchInput({ isbn: "9780140449136", limit: 3 });
  eq(q.isbn.isbn_13, "9780140449136");
});


await t("GET /ill is the sales page with the owner's copy, a top Pay button, and no preview line", async () => {
  const r = await call("GET", "/ill");
  eq(r.status, 200);
  ok(/text\/html/.test(r.headers.get("content-type") || ""), "html");
  const h = r.text;
  ok(h.includes("Find the Book. Prepare the Request."), "headline");
  ok(h.includes("Search multiple library collections. Build a ready-to-send interlibrary loan request packet."), "sub");
  ok(h.includes("Stop jumping between catalogs to research a hard-to-find book."), "pain");
  ok(h.includes("Open Library, Internet Archive, HathiTrust, Library of Congress."), "sources");
  ok(h.includes("One request. Organized results. A prepared loan-request packet."), "one request");
  ok(h.includes("Libraries, researchers, academic teams, and developers building book-discovery tools."), "built for");
  ok(h.includes("Consolidated bibliographic search results"), "get 1");
  ok(h.includes("Source links and available identifiers"), "get 2");
  ok(h.includes("A structured request packet"), "get 3");
  ok(h.includes("API-ready output for automated workflows"), "get 4");
  ok(h.includes("Pay &amp; Generate Request Packet"), "button");
  ok(h.includes('href="#pay"') && h.includes('id="pay"'), "pay anchor");
  ok(h.includes("https://theaiworldnetwork.com/v1/ill/request-packet"), "endpoint");
  ok(h.includes("https://theaiworldnetwork.com/mcp"), "mcp");
  ok(h.includes("$0.10"), "price");
  ok(h.includes("Availability, lending eligibility, and fulfillment depend on participating institutions. This service prepares research and request information; it does not guarantee a loan or submit a request on your behalf. Source coverage and API functionality are subject to verification."), "fine print");
  ok(h.includes("font-size:.7em") && h.includes(".fine{margin:36px 0 0;padding:0;border:none;background:none"), "borderless 0.7em fine print");
  ok(!h.includes("Preview on the test Worker"), "no test preview");
  ok(!/buy\.stripe|stripe\.com/i.test(h), "no stripe links");
  ok(h.includes("All AI LLC") && h.includes("https://github.com/aifusionone/aifusionone/issues"), "business contact");
  ok(!/@(gmail|yahoo|hotmail|outlook|icloud)\.com/i.test(h), "no personal contact");
});
await t("HEAD /ill is 200; POST is not allowed", async () => {
  const h = await call("HEAD", "/ill");
  eq(h.status, 200);
  eq(h.text, "");
  const p = await call("POST", "/ill", {});
  eq(p.status, 405);
});

console.log("\nILL RESULTS: " + pass + " passed, " + fail + " failed");
if (failures.length) { for (const f of failures) console.log("  - " + f); process.exit(1); }
