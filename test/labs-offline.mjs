#!/usr/bin/env node
// Offline unit tests for aifusionone-test labs tools (ALF-11). No network, Workers AI is mocked.
import { apiToPdf, htmlToBlocks, renderPdf } from "../aifusionone-test/labs-pdf.js";
import { extractDigest, parseReceiptText, sniff, wavDurationSeconds, checkHttpsUrl } from "../aifusionone-test/labs-ai.js";
import { handleLabsRequest, handleLabsToolCall, injectLabsTools, LABS_TOOLS } from "../aifusionone-test/labs-free.js";
import { execFileSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";

let pass = 0, fail = 0;
const t = async (n, fn) => { try { await fn(); pass++; console.log("PASS", n); } catch (e) { fail++; console.log("FAIL", n, "-", e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const latin1 = (b) => Buffer.from(b).toString("latin1");
const HOST = "https://aifusionone-test.allaihq.workers.dev";
const hasPdftotext = (() => { try { execFileSync("pdftotext", ["-v"], { stdio: "ignore" }); return true; } catch { return false; } })();
function pdfText(bytes) { writeFileSync("/tmp/labs-test.pdf", bytes); return execFileSync("pdftotext", ["-layout", "/tmp/labs-test.pdf", "-"]).toString(); }
function validXref(bytes) {
  const s = latin1(bytes);
  const start = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert(s.slice(start, start + 4) === "xref", "startxref does not point at xref");
  const rows = s.slice(start).split("\n").slice(3).filter((l) => / 00000 n $/.test(l));
  rows.forEach((r, i) => { const off = Number(r.slice(0, 10)); assert(s.slice(off).startsWith(`${i + 1} 0 obj`), "bad offset for obj " + (i + 1)); });
  return rows.length;
}

// ---- api_to_pdf ----
await t("JSON invoice renders a valid 1-page PDF with correct xref offsets", async () => {
  const r = await apiToPdf({ title: "Invoice INV-1001", json: { customer: "Acme Co", items: [{ sku: "A1", qty: 2, price: 9.99 }, { sku: "B2", qty: 1, price: 4.5 }], total: 24.48 } });
  assert(!r.error, JSON.stringify(r.error));
  const s = latin1(r.bytes);
  assert(s.startsWith("%PDF-1.4") && s.trimEnd().endsWith("%%EOF"), "header/trailer");
  assert(r.pages === 1 && /^[0-9a-f]{64}$/.test(r.sha256) && r.filename === "Invoice-INV-1001.pdf");
  assert(validXref(r.bytes) >= 6);
  if (hasPdftotext) { const txt = pdfText(r.bytes); assert(/Invoice INV-1001/.test(txt) && /customer: Acme Co/.test(txt) && /total: 24\.48/.test(txt) && /sku: A1/.test(txt), txt); }
});
await t("HTML page: scripts/styles/iframes dropped, headings + list + table kept, entities decoded", async () => {
  const html = `<html><head><title>x</title><style>p{}</style></head><body><h1>Quarterly report</h1><script>alert('pwn')</script><iframe src="https://evil"></iframe><img src="https://tracker/x.gif"><p>Revenue &amp; costs &lt;draft&gt;</p><ul><li>One</li><li>Two</li></ul><table><tr><td>a</td><td>b</td></tr></table></body></html>`;
  const blocks = htmlToBlocks(html);
  const all = blocks.map((b) => b.text).join("\n");
  assert(!/alert|evil|tracker|p\{\}/.test(all), all);
  assert(blocks.some((b) => b.style === "h1" && b.text === "Quarterly report"));
  assert(blocks.filter((b) => b.style === "li").length === 2);
  assert(/Revenue & costs <draft>/.test(all) && /a\s+\|\s+b/.test(all), all);
  const r = await apiToPdf({ html, paper: "a4" });
  assert(!r.error && r.pages === 1);
  assert(/MediaBox \[0 0 595\.28 841\.89\]/.test(latin1(r.bytes)), "A4 media box");
});
await t("long HTML paginates and every page has a footer", async () => {
  const r = await apiToPdf({ html: "<p>" + "lorem ipsum dolor sit amet ".repeat(1500) + "</p>" });
  assert(!r.error && r.pages >= 3, "pages " + r.pages);
  assert((latin1(r.bytes).match(/Page \d+ of \d+/g) || []).length === r.pages);
  validXref(r.bytes);
});
await t("non-Latin text does not crash (mapped to ?), parentheses/backslashes escaped", async () => {
  const r = await apiToPdf({ json: { note: "naïve café — 東京 (x) \\ y" } });
  assert(!r.error); validXref(r.bytes);
  if (hasPdftotext) assert(/naïve café — \?\? \(x\) \\ y/.test(pdfText(r.bytes)), pdfText(r.bytes));
});
await t("invalid api_to_pdf input is a structured 4xx", async () => {
  for (const [a, code] of [[{}, "invalid_parameter"], [{ html: "<p>x</p>", json: {} }, "invalid_parameter"], [{ html: 5 }, "invalid_parameter"], [{ json: "str" }, "invalid_parameter"], [{ json: {}, paper: "legal" }, "invalid_parameter"], [{ html: "x".repeat(200001) }, "input_too_large"], [{ html: "<script>only()</script>" }, "empty_document"], [[], "invalid_parameter"]]) {
    const r = await apiToPdf(a);
    assert(r.error && r.error.code === code && r.error.status >= 400 && r.error.status < 500, JSON.stringify(a).slice(0, 40) + " -> " + JSON.stringify(r.error));
  }
});

// ---- voicemail helpers ----
await t("extractive digest finds caller, callback number, due hint, and two action items", () => {
  const d = extractDigest("Hi, this is Dana from Prairie Plumbing. I'm calling about the water heater installation at your shop. Please call me back at 555 0142 before Friday at 3 PM to confirm the appointment. Also, can you send me the gate code by email? Thanks, bye.");
  assert(d.caller_hint.name === "Dana" && d.caller_hint.organization === "Prairie Plumbing", JSON.stringify(d.caller_hint));
  assert(d.callback_numbers.includes("555 0142"), JSON.stringify(d.callback_numbers));
  assert(d.action_items.length === 2 && d.action_items[0].due_hint === "before Friday at 3 PM" && d.action_items[0].assignee_hint === "recipient", JSON.stringify(d.action_items));
  assert(/water heater/.test(d.summary));
});
await t("digest of a message with no requests has no action items (nothing invented)", () => {
  const d = extractDigest("Hey, it's Sam. Just saying hi. Have a good weekend.");
  assert(d.action_items.length === 0 && d.callback_numbers.length === 0);
});
await t("sniff + WAV duration", () => {
  const wav = new Uint8Array(44 + 32000); const dv = new DataView(wav.buffer);
  wav.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0); wav.set([..."WAVEfmt "].map((c) => c.charCodeAt(0)), 8);
  dv.setUint32(16, 16, true); dv.setUint32(28, 32000, true); wav.set([..."data"].map((c) => c.charCodeAt(0)), 36); dv.setUint32(40, 32000, true);
  assert(sniff(wav).type === "wav" && Math.abs(wavDurationSeconds(wav) - 1) < 1e-9);
  assert(sniff(new TextEncoder().encode("%PDF-1.4")).kind === "pdf" && sniff(new TextEncoder().encode("hello world!")).kind === "unknown");
});
await t("URL guard: https only, no IP literals, localhost, or credentials", () => {
  for (const u of ["http://example.com/a.mp3", "https://127.0.0.1/a.mp3", "https://[::1]/a", "https://localhost/a", "https://u:p@example.com/a", "nope", ""]) assert(checkHttpsUrl(u, "audio_url").error, u);
  assert(checkHttpsUrl("https://example.com/a.mp3", "audio_url").url);
});

// ---- receipt parser ----
await t("receipt text -> schema with arithmetic checks", () => {
  const r = parseReceiptText("PRAIRIE HARDWARE CO.\n123 Main St, Topeka KS\nDate: 11/20/2026 14:32\n2 x Wood Screws 1lb $9.98\nPaint Roller $6.49\nDuct Tape $4.25\nSubtotal $20.72\nTax 8.5% $1.76\nTOTAL $22.48\nVISA ****4242");
  assert(r.merchant === "PRAIRIE HARDWARE CO." && r.date === "2026-11-20" && r.currency === "USD");
  assert(r.subtotal === 20.72 && r.tax === 1.76 && r.total === 22.48 && r.line_items.length === 3 && r.line_items[0].quantity === 2);
  assert(r.checks.line_items_match_subtotal && r.checks.subtotal_plus_tax_matches_total && r.missing_information.length === 0);
});
await t("unreadable totals are null and listed in missing_information (never invented)", () => {
  const r = parseReceiptText("CORNER CAFE\nLatte 4.50\nMuffin 3.25\n[unreadable]");
  assert(r.total === null && r.subtotal === null && r.tax === null && r.date === null);
  for (const k of ["total", "subtotal", "tax", "date"]) assert(r.missing_information.includes(k), k);
  assert(r.line_items.length === 2 && r.confidence < 0.6);
});
await t("European formats: 1.234,56 EUR and 20.11.2026", () => {
  const r = parseReceiptText("Bäckerei Müller\n20.11.2026\nBrot 3,50 EUR\nSumme Total 3,50 EUR\nMwSt VAT 0,23");
  assert(r.total === 3.5 && r.currency === "EUR" && r.date === "2026-11-20" && r.tax === 0.23, JSON.stringify(r));
});

// ---- HTTP handler + MCP with mocked Workers AI ----
const calls = [];
const env = {
  AI: {
    async run(model, input) {
      calls.push(model);
      if (/whisper/.test(model)) return { text: "Hi, this is Dana from Prairie Plumbing. Please call me back at 555 0142 before Friday at 3 PM.", transcription_info: { language: "en", duration: 9.5 }, segments: [{ start: 0, end: 9.5, text: "Hi...", avg_logprob: -0.2 }] };
      if (/scout|llava/.test(model)) return { response: "PRAIRIE HARDWARE CO.\nDate: 11/20/2026\nPaint Roller $6.49\nSubtotal $6.49\nTax $0.55\nTOTAL $7.04" };
      throw new Error("unexpected model " + model);
    },
    async toMarkdown(files) { calls.push("toMarkdown"); return [{ name: files[0].name, format: "markdown", data: "PRAIRIE HARDWARE CO.\nDate: 11/20/2026\nDuct Tape $4.25\nSubtotal $4.25\nTax $0.36\nTOTAL $4.61" }]; },
  },
};
const post = (path, body, headers = {}) => new Request(HOST + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

await t("POST /v1/data/api_to_pdf returns application/pdf bytes; base64 mode returns JSON", async () => {
  const r = await handleLabsRequest(post("/v1/data/api_to_pdf", { json: { a: 1 } }), env, { authorized: false });
  assert(r.status === 200 && r.headers.get("content-type") === "application/pdf" && r.headers.get("x-pdf-pages") === "1");
  assert(latin1(new Uint8Array(await r.arrayBuffer())).startsWith("%PDF-"));
  const j = await (await handleLabsRequest(post("/v1/data/api_to_pdf", { json: { a: 1 }, response_format: "base64" }), env, { authorized: false })).json();
  assert(j.ok && j.pages === 1 && atob(j.pdf_base64).startsWith("%PDF-"));
});
await t("AI tools require the test-admin token (401) and make no model call", async () => {
  const before = calls.length;
  const r = await handleLabsRequest(post("/v1/data/voicemail_digest", { audio_url: HOST + "/v1/labs/fixtures/voicemail.mp3" }), env, { authorized: false });
  assert(r.status === 401 && (await r.json()).error.code === "unauthorized" && calls.length === before);
});
await t("voicemail_digest on the fixture returns transcript, summary, action items, consent notice", async () => {
  const r = await handleLabsRequest(post("/v1/data/voicemail_digest", { audio_url: HOST + "/v1/labs/fixtures/voicemail.mp3" }), env, { authorized: true });
  const j = await r.json();
  assert(r.status === 200 && j.ok, JSON.stringify(j).slice(0, 300));
  assert(/Prairie Plumbing/.test(j.transcript) && j.summary && j.action_items.length === 1 && j.duration_seconds === 9.5 && j.language_detected === "en");
  assert(j.restrictions.some((x) => /consent/i.test(x)) && j.audio.stored === false && j.audio.format === "mp3");
});
await t("voicemail_digest errors are structured: not audio 415, http URL 400, bad language 400", async () => {
  let r = await handleLabsRequest(post("/v1/data/voicemail_digest", { audio_url: HOST + "/v1/labs/fixtures/not-audio.txt" }), env, { authorized: true });
  assert(r.status === 415 && (await r.json()).error.code === "unsupported_file_type");
  r = await handleLabsRequest(post("/v1/data/voicemail_digest", { audio_url: "http://example.com/a.mp3" }), env, { authorized: true });
  assert(r.status === 400 && (await r.json()).error.code === "invalid_parameter");
  r = await handleLabsRequest(post("/v1/data/voicemail_digest", { audio_url: HOST + "/v1/labs/fixtures/voicemail.mp3", language: "english!!" }), env, { authorized: true });
  assert(r.status === 400);
});
await t("voicemail_digest upstream 404 -> 502 fetch_failed; oversize -> 413; no AI binding -> 503", async () => {
  const { voicemailDigest } = await import("../aifusionone-test/labs-ai.js");
  let o = await voicemailDigest({ audio_url: "https://example.com/missing.mp3" }, { env, fetchFn: async () => new Response("no", { status: 404 }), requestId: "r" });
  assert(o.error.code === "fetch_failed" && o.error.status === 502 && o.error.upstream_status === 404);
  o = await voicemailDigest({ audio_url: "https://example.com/big.mp3" }, { env, fetchFn: async () => new Response("x", { headers: { "content-length": String(9e6) } }), requestId: "r" });
  assert(o.error.code === "file_too_large" && o.error.status === 413);
  o = await voicemailDigest({ audio_url: "https://example.com/big.mp3" }, { env: {}, fetchFn: fetch, requestId: "r" });
  assert(o.error.code === "service_not_configured");
});
await t("receipt_parse: PNG fixture via vision, PDF fixture via toMarkdown, unsupported 415", async () => {
  let j = await (await handleLabsRequest(post("/v1/data/receipt_parse", { file_url: HOST + "/v1/labs/fixtures/receipt.png" }), env, { authorized: true })).json();
  assert(j.ok && j.total === 7.04 && j.extraction.method === "vision_ocr" && j.file.stored === false, JSON.stringify(j).slice(0, 300));
  j = await (await handleLabsRequest(post("/v1/data/receipt_parse", { file_url: HOST + "/v1/labs/fixtures/receipt.pdf" }), env, { authorized: true })).json();
  assert(j.ok && j.total === 4.61 && j.extraction.method === "pdf_text" && j.checks.subtotal_plus_tax_matches_total === true);
  const r = await handleLabsRequest(post("/v1/data/receipt_parse", { file_url: HOST + "/v1/labs/fixtures/voicemail.mp3" }), env, { authorized: true });
  assert(r.status === 415);
});
await t("toMarkdown metadata header is stripped before parsing (merchant is the first receipt line)", async () => {
  const env2 = { AI: { run: env.AI.run, async toMarkdown() { return [{ name: "receipt.pdf", format: "markdown", data: "# receipt.pdf\n## Metadata\n- PDFFormatVersion=1.4\n- Title=x\n\n## Contents\n### Page 1\nPRAIRIE HARDWARE CO.\nDate: 11/20/2026\nDuct Tape $4.25\nSubtotal $4.25\nTax $0.36\nTOTAL $4.61Page 1 of 1\n" }]; } } };
  const j = await (await handleLabsRequest(post("/v1/data/receipt_parse", { file_url: HOST + "/v1/labs/fixtures/receipt.pdf" }), env2, { authorized: true })).json();
  assert(j.ok && j.merchant === "PRAIRIE HARDWARE CO." && j.total === 4.61, JSON.stringify(j).slice(0, 300));
});
await t("vision failure returns structured 502 with model error details", async () => {
  const env3 = { AI: { async run(m) { throw new Error("AiError: not allowed " + m); } } };
  const r = await handleLabsRequest(post("/v1/data/receipt_parse", { file_url: HOST + "/v1/labs/fixtures/receipt.png" }), env3, { authorized: true });
  const j = await r.json();
  assert(r.status === 502 && j.error.code === "extraction_failed" && j.error.details.length === 2, JSON.stringify(j));
});
await t("fixture receipt.pdf has a real text layer", async () => {
  const r = await handleLabsRequest(new Request(HOST + "/v1/labs/fixtures/receipt.pdf"), env, { authorized: false });
  const b = new Uint8Array(await r.arrayBuffer());
  assert(r.status === 200 && latin1(b).startsWith("%PDF-")); validXref(b);
  if (hasPdftotext) assert(/TOTAL\s+\$22\.48/.test(pdfText(b)));
});
await t("MCP: tools/list injection adds 3 tools once; tool call returns structured content", async () => {
  const res = injectLabsTools(injectLabsTools({ tools: [{ name: "x", inputSchema: { type: "object" } }] }));
  assert(res.tools.length === 4 && LABS_TOOLS.every((tl) => tl.inputSchema.type === "object"));
  const c = await handleLabsToolCall("api_to_pdf", { json: { a: 1 } }, { env, request: post("/mcp", {}), authorized: false });
  assert(!c.isError && c.structured.pages === 1 && c.structured.pdf_base64);
  const bad = await handleLabsToolCall("api_to_pdf", {}, { env, request: post("/mcp", {}), authorized: false });
  assert(bad.isError && bad.structured.error.code === "invalid_parameter");
  const unauth = await handleLabsToolCall("receipt_parse", { file_url: "https://example.com/r.png" }, { env, request: post("/mcp", {}), authorized: false });
  assert(unauth.isError && unauth.structured.error.code === "unauthorized");
});
await t("OPTIONS preflight is 204; GET on a POST route is 405; GET /v1/labs index lists 3 endpoints", async () => {
  assert((await handleLabsRequest(new Request(HOST + "/v1/data/api_to_pdf", { method: "OPTIONS" }), env, {})).status === 204);
  assert((await handleLabsRequest(new Request(HOST + "/v1/data/api_to_pdf"), env, {})).status === 405);
  const j = await (await handleLabsRequest(new Request(HOST + "/v1/labs"), env, {})).json();
  assert(j.endpoints.length === 3 && j.environment === "test");
});

console.log(`\nLABS OFFLINE RESULTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
