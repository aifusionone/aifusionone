// Offline tests for the aifusionone-test ILL module. Upstream HTTP is stubbed.
import {
  normalizeIsbn, isbnCheckOk, isbn13from10, isbn10from13, isbnPair,
  createIll, handleIllRequest, handleIllToolCall, injectOpenApi, injectMcpToolsList,
  isIllToolName, isIllPath, __resetIllCache, ILL_TOOLS, SOURCE_NOTES,
} from "../aifusionone-test/ill-free.js";

let pass = 0, fail = 0;
const failures = [];
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; failures.push(n + " — " + e.message); console.log("FAIL", n, "-", e.message); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "eq"}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };

const OL_SEARCH = {
  numFound: 1,
  docs: [{
    key: "/works/OL166894W",
    title: "Crime and punishment",
    author_name: ["Fyodor Dostoyevsky"],
    first_publish_year: 1866,
    isbn: ["9780140449136", "0140449132"],
    oclc: ["50937668"],
    lccn: ["2003275315"],
    publisher: ["Penguin"],
    edition_key: ["OL23140636M"],
    ebook_access: "borrowable",
    has_fulltext: true,
    ia: ["crimepunishment00dost_0"],
    lending_identifier_s: "crimepunishment00dost_0",
    editions: { docs: [{ key: "/books/OL23140636M", title: "Crime and punishment", isbn: ["9780140449136"], publisher: ["Penguin"], publish_year: 2003 }] },
  }],
};
const OL_VOL = {
  records: {
    "/books/OL23140636M": {
      isbns: ["0140449132", "9780140449136"],
      lccns: ["2003275315"],
      oclcs: ["50937668"],
      olids: ["OL23140636M"],
      recordURL: "https://openlibrary.org/books/OL23140636M/Crime_and_punishment",
      details: { details: { title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], publishers: ["Penguin"], publish_date: "2003" } },
    },
  },
  items: [{ match: "exact", status: "lendable", itemURL: "https://archive.org/details/crimepunishment00dost_0" }],
};
const HT = {
  records: { "000578050": { recordURL: "https://catalog.hathitrust.org/Record/000578050", titles: ["Infinite series"], isbns: ["0030110408"], oclcs: ["424023"], lccns: ["62009520"] } },
  items: [{ htid: "mdp.39015025315527", rightsCode: "pdus", usRightsString: "Full view", itemURL: "https://hdl.handle.net/2027/mdp.39015025315527", orig: "University of Michigan" }],
};
const IA = { response: { numFound: 1, docs: [{ identifier: "crimepunishment00dost_0", title: "Crime and punishment", creator: "Fyodor Mikhailovich Dostoyevsky", isbn: ["9780140449136"], "oclc-id": ["50937668"], lccn: ["2003275315"], mediatype: "texts", "access-restricted-item": "true", "loans__status__status": "AVAILABLE" }] } };
const LOC = { pagination: { total: 1 }, results: [{ title: "Crime and punishment", contributor: ["Dostoyevsky, Fyodor"], date: "2003", url: "https://www.loc.gov/item/2003275315/", item: { lccn: "2003275315" } }] };

function stubFetch(overrides = {}) {
  const hits = [];
  const fetchFn = async (url) => {
    const u = String(url);
    hits.push(u);
    const R = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
    if (overrides[u]) return overrides[u]();
    if (u.includes("openlibrary.org/search.json")) return R(OL_SEARCH);
    if (u.includes("openlibrary.org/api/books")) return R({ "ISBN:9780140449136": { title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], publishers: [{ name: "Penguin" }], publish_date: "2003", key: "/books/OL23140636M", url: "https://openlibrary.org/books/OL23140636M/Crime_and_punishment", identifiers: { isbn_13: ["9780140449136"], isbn_10: ["0140449132"], lccn: ["2003275315"], oclc: ["50937668"], openlibrary: ["OL23140636M"] }, works: [{ key: "/works/OL166894W" }] } });
    if (u.includes("openlibrary.org/isbn/")) return R({ key: "/books/OL23140636M", title: "Crime and punishment", authors: [{ name: "Fyodor Dostoyevsky" }], publishers: ["Penguin"], publish_date: "2003", isbn_13: ["9780140449136"], isbn_10: ["0140449132"], lccn: ["2003275315"], oclc_numbers: ["50937668"], works: [{ key: "/works/OL166894W" }] });
    if (u.includes("openlibrary.org/api/volumes/brief")) return R(OL_VOL);
    if (u.includes("catalog.hathitrust.org")) return R(HT);
    if (u.includes("archive.org/advancedsearch.php")) return R(IA);
    if (u.includes("loc.gov")) return R(LOC);
    throw new Error("unexpected url " + u);
  };
  fetchFn.hits = hits;
  return fetchFn;
}

await t("ISBN normalize, check digits, and 10/13 conversion", () => {
  eq(normalizeIsbn("978-0-14-044913-6"), "9780140449136");
  ok(isbnCheckOk("9780140449136"));
  ok(isbnCheckOk("0140449132"));
  ok(!isbnCheckOk("9780140449137"));
  ok(!isbnCheckOk("0140449133"));
  eq(isbn13from10("0140449132"), "9780140449136");
  eq(isbn10from13("9780140449136"), "0140449132");
  eq(isbnPair("978-0-14-044913-6").isbn_10, "0140449132");
  eq(isbnPair("not-an-isbn"), null);
});

await t("isIllPath and tool names", () => {
  ok(isIllPath("/v1/ill"));
  ok(isIllPath("/v1/ill/search"));
  ok(!isIllPath("/v1/health"));
  ok(isIllToolName("ill_search") && isIllToolName("ill_availability") && isIllToolName("ill_request_packet"));
  ok(!isIllToolName("basic_lookup"));
  eq(ILL_TOOLS.length, 3);
  ok(SOURCE_NOTES.worldcat.rate_limit.includes("No keyless"));
});

await t("search merges Open Library and LOC, with WorldCat link and identifiers", async () => {
  __resetIllCache();
  const ill = createIll({ fetch: stubFetch() });
  const r = await ill.search({ q: "crime and punishment", isbn: null, title: null, author: null, limit: 5 });
  eq(r.service_id, "ill_search");
  ok(r.result_count >= 1);
  const first = r.results[0];
  eq(first.title, "Crime and punishment");
  ok(first.identifiers.isbn_13 === "9780140449136");
  ok(first.identifiers.oclc.includes("50937668"));
  ok(first.identifiers.lccn.includes("2003275315"));
  ok(first.links.worldcat.includes("/isbn/9780140449136"));
  ok(r.sources.some((s) => s.id === "openlibrary"));
  ok(r.sources.some((s) => s.id === "loc"));
  ok(r.restrictions.some((x) => /UNTRUSTED/.test(x)));
});

await t("search invalid ISBN is rejected at the HTTP layer", async () => {
  const res = await handleIllRequest(new Request("https://aifusionone-test.allaihq.workers.dev/v1/ill/search?isbn=1234567890"), {}, {}, { fetch: stubFetch() });
  eq(res.status, 422);
  const j = await res.json();
  eq(j.error.code, "invalid_parameter");
});

await t("search requires a query", async () => {
  const res = await handleIllRequest(new Request("https://example.com/v1/ill/search"), {}, {}, { fetch: stubFetch() });
  eq(res.status, 400);
});

await t("availability: Open Library lendable, IA available, HathiTrust full view, WorldCat link only", async () => {
  __resetIllCache();
  const ill = createIll({ fetch: stubFetch() });
  const r = await ill.availability(isbnPair("9780140449136"));
  eq(r.summary.can_borrow_free, true);
  eq(r.summary.hathitrust_full_view, true);
  eq(r.summary.can_read_free, true);
  eq(r.openlibrary.status, "lendable");
  eq(r.internetarchive.can_borrow, true);
  eq(r.hathitrust.status, "full_view");
  eq(r.worldcat.api_used, false);
  ok(r.worldcat.find_in_a_library.endsWith("/isbn/9780140449136"));
  eq(r.bibliographic.identifiers.oclc[0], "50937668");
});

await t("availability without isbn is 422", async () => {
  const res = await handleIllRequest(new Request("https://example.com/v1/ill/availability"), {}, {}, { fetch: stubFetch() });
  eq(res.status, 422);
});

await t("request packet does not submit and can enrich from Open Library", async () => {
  __resetIllCache();
  const ill = createIll({ fetch: stubFetch() });
  const r = await ill.requestPacket({ isbn: "9780140449136", need_before: "2026-12-01", notes: "for a class", requesting_library: "Example Public Library" });
  eq(r.submission_status, "not_submitted");
  eq(r.submits_to_library, false);
  eq(r.bibliographic.title, "Crime and punishment");
  eq(r.bibliographic.isbn_13, "9780140449136");
  eq(r.bibliographic.oclc, "50937668");
  eq(r.requester.requesting_library, "Example Public Library");
  ok(r.citations.chicago.includes("Crime and punishment"));
  ok(r.links.worldcat_find_in_a_library.includes("worldcat.org"));
  ok(/never places|Never submits|not_submitted|does not place/i.test(r.notice));
});

await t("request packet without isbn or title is 422", async () => {
  const res = await handleIllRequest(new Request("https://example.com/v1/ill/request-packet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ notes: "hi" }) }), {}, {}, { fetch: stubFetch() });
  eq(res.status, 422);
});

await t("request packet with title only and enrich=false stays caller-supplied", async () => {
  __resetIllCache();
  const fetchFn = stubFetch();
  const ill = createIll({ fetch: fetchFn });
  const r = await ill.requestPacket({ title: "Moby-Dick", author: "Herman Melville", enrich: false });
  eq(r.bibliographic.title, "Moby-Dick");
  eq(r.verification_status, "caller_supplied_unverified");
  eq(fetchFn.hits.length, 0);
});

await t("upstream failure on one source is declared; the other still returns results", async () => {
  __resetIllCache();
  const fetchFn = stubFetch({
    // force loc timeout
  });
  const orig = fetchFn;
  const wrapped = async (url) => {
    if (String(url).includes("loc.gov")) throw new Error("The operation was aborted");
    return orig(url);
  };
  const ill = createIll({ fetch: wrapped });
  const r = await ill.search({ q: "crime", isbn: null, title: null, author: null, limit: 5 });
  ok(r.result_count >= 1);
  ok(r.missing_information.some((m) => /Library of Congress/.test(m)));
});

await t("all upstreams down on search is 502", async () => {
  __resetIllCache();
  const down = async () => new Response("no", { status: 503 });
  const res = await handleIllRequest(new Request("https://example.com/v1/ill/search?q=test"), {}, {}, { fetch: down });
  eq(res.status, 502);
  const j = await res.json();
  eq(j.error.code, "upstream_error");
});

await t("responses are cached so a second search does not refetch", async () => {
  __resetIllCache();
  const fetchFn = stubFetch();
  const ill = createIll({ fetch: fetchFn });
  await ill.search({ q: "crime", isbn: null, title: null, author: null, limit: 5 });
  const n = fetchFn.hits.length;
  const r2 = await ill.search({ q: "crime", isbn: null, title: null, author: null, limit: 5 });
  eq(fetchFn.hits.length, n);
  ok(r2.sources.every((s) => s.cache_hit === true) || r2.sources.some((s) => s.cache_hit === true));
});

await t("MCP tool call ill_search returns structured content", async () => {
  __resetIllCache();
  const call = await handleIllToolCall("ill_search", { isbn: "9780140449136" }, { fetch: stubFetch() });
  eq(call.isError, false);
  eq(call.structured.ok, true);
  ok(call.structured.result_count >= 1);
});

await t("MCP tool call with a bad argument is an error result, not a throw", async () => {
  const call = await handleIllToolCall("ill_availability", { isbn: "nope" }, { fetch: stubFetch() });
  eq(call.isError, true);
  eq(call.structured.error.status, 422);
});

await t("OpenAPI and tools/list injection", () => {
  const spec = injectOpenApi({ openapi: "3.1.0", paths: { "/v1/health": {} }, tags: [] });
  ok(spec.paths["/v1/ill/search"].get);
  ok(spec.paths["/v1/ill/availability"].get);
  ok(spec.paths["/v1/ill/request-packet"].post);
  const listed = injectMcpToolsList({ tools: [{ name: "get_pricing" }] });
  eq(listed.tools.length, 4);
  ok(listed.tools.some((t) => t.name === "ill_request_packet"));
});

await t("search falls back to the Books API when search.json is blocked", async () => {
  __resetIllCache();
  const base = stubFetch();
  const fetchFn = async (url) => {
    if (String(url).includes("openlibrary.org/search.json")) return new Response("blocked", { status: 403 });
    if (String(url).includes("loc.gov")) return new Response("no", { status: 503 });
    return base(url);
  };
  const ill = createIll({ fetch: fetchFn });
  const r = await ill.search({ q: null, isbn: isbnPair("9780140449136"), title: null, author: null, limit: 5 });
  ok(r.result_count >= 1, "expected fallback results");
  eq(r.results[0].identifiers.isbn_13, "9780140449136");
  ok(r.sources.some((s) => s.id === "openlibrary" && s.via === "api/books"));
});

await t("GET /v1/ill returns the index", async () => {
  const res = await handleIllRequest(new Request("https://aifusionone-test.allaihq.workers.dev/v1/ill"), {}, {}, { fetch: stubFetch() });
  eq(res.status, 200);
  const j = await res.json();
  ok(j.endpoints.search && j.mcp_tools.includes("ill_search"));
  eq(j.price, "free");
});

console.log("\n" + pass + " passed, " + fail + " failed");
if (failures.length) {
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
