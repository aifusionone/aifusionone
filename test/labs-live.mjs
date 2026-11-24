#!/usr/bin/env node
// Live checks for the labs tools on aifusionone-test ONLY. Makes at most 2 Workers AI model calls
// (one speech-to-text, one vision) plus one PDF toMarkdown. Reads the test-admin token from its file; never prints it.
import { readFileSync, writeFileSync } from "node:fs";
const BASE = process.env.AIFUSIONONE_TEST_URL || "https://aifusionone-test.allaihq.workers.dev";
if (!/^https:\/\/aifusionone-test\./.test(BASE)) { console.error("refusing: live labs tests run against aifusionone-test only"); process.exit(2); }
const TOKEN = readFileSync("/home/box/secrets/aifusionone_test_token", "utf8").trim();
const out = process.argv.includes("--evidence") ? process.argv[process.argv.indexOf("--evidence") + 1] : null;
const evidence = { base: BASE, started_at: new Date().toISOString(), checks: [] };
let pass = 0, fail = 0;
async function call(method, path, body, { auth = false, accept } = {}) {
  const t0 = Date.now();
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(accept ? { accept } : {}), ...(auth ? { authorization: "Bearer " + TOKEN } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = res.headers.get("content-type") || "";
  const buf = new Uint8Array(await res.arrayBuffer());
  let json = null; if (/json/.test(ct)) { try { json = JSON.parse(new TextDecoder().decode(buf)); } catch {} }
  return { status: res.status, ct, buf, json, ms: Date.now() - t0, headers: res.headers };
}
function rec(name, ok, r, sample) {
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + "  [" + r.status + ", " + r.ms + " ms]");
  evidence.checks.push({ name, ok, url: r.url, status: r.status, ms: r.ms, sample });
}
const mcp = (method, params, opts) => call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method, params }, { accept: "application/json", ...opts });

let r = await call("GET", "/v1/health"); r.url = BASE + "/v1/health";
rec("health is test with payments off", r.status === 200 && /-test$/.test(r.json.version) && r.json.payments_mode === "off", r, { version: r.json.version, payments_mode: r.json.payments_mode });
r = await call("GET", "/v1/labs"); r.url = BASE + "/v1/labs";
rec("GET /v1/labs lists 3 endpoints", r.status === 200 && r.json.endpoints.length === 3, r, { version: r.json.version, endpoints: r.json.endpoints.map((e) => e.path) });

r = await call("POST", "/v1/data/api_to_pdf", { title: "Invoice INV-1001", json: { customer: "Acme Co", items: [{ sku: "A1", qty: 2, price: 9.99 }], total: 19.98 } }); r.url = BASE + "/v1/data/api_to_pdf";
const head = String.fromCharCode(...r.buf.subarray(0, 8));
rec("api_to_pdf JSON -> application/pdf", r.status === 200 && r.ct === "application/pdf" && head.startsWith("%PDF-1.4") && r.headers.get("x-pdf-pages") === "1", r, { content_type: r.ct, bytes: r.buf.length, first_bytes: head, pages: r.headers.get("x-pdf-pages"), sha256: r.headers.get("x-pdf-sha256") });
writeFileSync("/tmp/labs-live-invoice.pdf", r.buf);
r = await call("POST", "/v1/data/api_to_pdf", { html: "<h1>Report</h1><script>x()</script><p>Hello &amp; welcome</p><ul><li>One</li></ul>", paper: "a4", response_format: "base64" }); r.url = BASE + "/v1/data/api_to_pdf (base64)";
rec("api_to_pdf HTML base64 mode", r.status === 200 && r.json.ok && atob(r.json.pdf_base64).startsWith("%PDF-") && r.json.pages === 1, r, { pages: r.json && r.json.pages, bytes: r.json && r.json.bytes, sha256: r.json && r.json.sha256 });
r = await call("POST", "/v1/data/api_to_pdf", { html: "<p>x</p>", json: {} }); r.url = BASE + "/v1/data/api_to_pdf (invalid)";
rec("api_to_pdf invalid input -> structured 400", r.status === 400 && r.json.error.code === "invalid_parameter", r, r.json.error);

r = await mcp("tools/list", {}); r.url = BASE + "/mcp tools/list";
const names = r.json.result.tools.map((t) => t.name);
rec("MCP tools/list includes api_to_pdf, voicemail_digest, receipt_parse", ["api_to_pdf", "voicemail_digest", "receipt_parse"].every((n) => names.includes(n)), r, { tool_count: names.length });
r = await mcp("tools/call", { name: "api_to_pdf", arguments: { json: { a: 1 } } }); r.url = BASE + "/mcp tools/call api_to_pdf";
const sc = r.json.result.structuredContent;
rec("MCP api_to_pdf returns base64 PDF", r.status === 200 && r.json.result.isError === false && sc.pages === 1 && atob(sc.pdf_base64).startsWith("%PDF-"), r, { pages: sc.pages, bytes: sc.bytes });

const vmUrl = BASE + "/v1/labs/fixtures/voicemail.mp3";
r = await call("POST", "/v1/data/voicemail_digest", { audio_url: vmUrl }); r.url = BASE + "/v1/data/voicemail_digest (no token)";
rec("voicemail_digest without token -> 401 (no model call)", r.status === 401 && r.json.error.code === "unauthorized", r, r.json.error);
r = await call("POST", "/v1/data/voicemail_digest", { audio_url: vmUrl, language: "en" }, { auth: true }); r.url = BASE + "/v1/data/voicemail_digest";
rec("voicemail_digest fixture -> transcript + summary + action items + consent notice", r.status === 200 && /Prairie Plumbing/i.test(r.json.transcript) && r.json.summary && r.json.action_items.length >= 1 && r.json.restrictions.some((x) => /consent/i.test(x)) && r.json.audio.stored === false, r,
  r.json && { transcript: r.json.transcript, summary: r.json.summary, action_items: r.json.action_items, callback_numbers: r.json.callback_numbers, duration_seconds: r.json.duration_seconds, confidence: r.json.confidence, model: r.json.model });
r = await call("POST", "/v1/data/voicemail_digest", { audio_url: BASE + "/v1/labs/fixtures/not-audio.txt" }, { auth: true }); r.url = BASE + "/v1/data/voicemail_digest (not audio)";
rec("voicemail_digest non-audio -> 415", r.status === 415 && r.json.error.code === "unsupported_file_type", r, r.json.error);
r = await call("POST", "/v1/data/voicemail_digest", { audio_url: "http://example.com/a.mp3" }, { auth: true }); r.url = BASE + "/v1/data/voicemail_digest (http url)";
rec("voicemail_digest http URL -> 400", r.status === 400 && r.json.error.code === "invalid_parameter", r, r.json.error);

r = await call("POST", "/v1/data/receipt_parse", { file_url: BASE + "/v1/labs/fixtures/receipt.png" }, { auth: true }); r.url = BASE + "/v1/data/receipt_parse (png)";
const pick = (j) => j && ({ merchant: j.merchant, date: j.date, currency: j.currency, subtotal: j.subtotal, tax: j.tax, total: j.total, line_items: j.line_items, checks: j.checks, confidence: j.confidence, missing_information: j.missing_information, model: j.extraction && j.extraction.model, error: j.error });
rec("receipt_parse PNG (vision) -> totals 20.72 / 1.76 / 22.48", r.status === 200 && r.json.total === 22.48 && r.json.subtotal === 20.72 && r.json.tax === 1.76 && r.json.file.stored === false, r, pick(r.json));
r = await call("POST", "/v1/data/receipt_parse", { file_url: BASE + "/v1/labs/fixtures/receipt.pdf" }, { auth: true }); r.url = BASE + "/v1/data/receipt_parse (pdf)";
rec("receipt_parse PDF (text layer) -> merchant + totals + checks", r.status === 200 && r.json.merchant === "PRAIRIE HARDWARE CO." && r.json.total === 22.48 && r.json.checks.subtotal_plus_tax_matches_total === true, r, pick(r.json));
r = await call("POST", "/v1/data/receipt_parse", { file_url: vmUrl }, { auth: true }); r.url = BASE + "/v1/data/receipt_parse (audio)";
rec("receipt_parse unsupported type -> 415", r.status === 415, r, r.json && r.json.error);

evidence.finished_at = new Date().toISOString();
evidence.summary = { passed: pass, failed: fail };
if (out) writeFileSync(out, JSON.stringify(evidence, null, 2));
console.log(`\nLABS LIVE RESULTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
