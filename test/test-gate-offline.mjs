#!/usr/bin/env node
// Offline security & consolidation regression tests for labs-ai, labs-free, ill-resilience, and ill-sales.
import assert from "node:assert/strict";
import { checkHttpsUrl, fetchLimited } from "../aifusionone-test/labs-ai.js";
import { handleLabsRequest } from "../aifusionone-test/labs-free.js";
import * as testResilience from "../aifusionone-test/ill-resilience.js";
import * as prodResilience from "../aifusionone-prod/src/ill-resilience.js";
import * as testSales from "../aifusionone-test/ill-sales.js";
import * as prodSales from "../aifusionone-prod/src/ill-sales.js";

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log("PASS " + name);
    passed++;
  } catch (e) {
    console.error("FAIL " + name + " — " + (e && e.stack ? e.stack : e));
    failed++;
  }
}

await test("Consolidated ill-resilience and ill-sales re-export identical functions", async () => {
  assert.equal(testResilience.makeGetJson, prodResilience.makeGetJson);
  assert.equal(testResilience.isRetryableStatus, prodResilience.isRetryableStatus);
  assert.equal(testSales.illSalesHtml, prodSales.illSalesHtml);
  assert.equal(testSales.illSalesResponse, prodSales.illSalesResponse);
});

await test("checkHttpsUrl rejects trailing-dot localhost and localdomain", async () => {
  assert.ok(checkHttpsUrl("https://localhost./a.mp3", "audio_url").error);
  assert.ok(checkHttpsUrl("https://sub.localhost./a.mp3", "audio_url").error);
  assert.ok(checkHttpsUrl("https://box.localdomain/a.mp3", "audio_url").error);
  assert.ok(checkHttpsUrl("https://metadata.google.internal./x", "audio_url").error);
  assert.ok(!checkHttpsUrl("https://example.com/a.mp3", "audio_url").error);
});

await test("fetchLimited blocks SSRF redirect to localhost or metadata IP", async () => {
  const fakeRedirectLocal = async () => ({
    ok: true,
    status: 200,
    url: "https://localhost/secret",
    headers: new Headers({ "content-type": "audio/mpeg" }),
    arrayBuffer: async () => new ArrayBuffer(4),
  });
  const r1 = await fetchLimited(fakeRedirectLocal, "https://example.com/audio.mp3");
  assert.equal(r1.error.code, "invalid_parameter");

  const fakeRedirectIp = async () => ({
    ok: true,
    status: 200,
    url: "https://169.254.169.254/latest/meta-data",
    headers: new Headers({ "content-type": "audio/mpeg" }),
    arrayBuffer: async () => new ArrayBuffer(4),
  });
  const r2 = await fetchLimited(fakeRedirectIp, "https://example.com/audio.mp3");
  assert.equal(r2.error.code, "invalid_parameter");
});

await test("handleLabsRequest sanitizes Content-Disposition filename and returns empty body on HEAD", async () => {
  const pdfReq = new Request("https://aifusionone-test.example/v1/data/api_to_pdf", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ json: { ok: true }, filename: 'evil"\r\nX-Injected: 1.pdf' }),
  });
  const pdfRes = await handleLabsRequest(pdfReq, {}, { authorized: false });
  assert.equal(pdfRes.status, 200);
  const cd = pdfRes.headers.get("content-disposition") || "";
  assert.ok(!cd.includes("\r") && !cd.includes("\n"), "no CRLF in Content-Disposition");
  assert.match(cd, /^attachment; filename="[A-Za-z0-9._-]+"$/);

  const headRes = await handleLabsRequest(new Request("https://aifusionone-test.example/v1/labs", { method: "HEAD" }), {}, { authorized: false });
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), "");
});

await test("makeGetJson respects __setIllResilienceHooks updated after instantiation", async () => {
  prodResilience.__resetIllCache();
  prodResilience.__resetIllResilienceHooks();
  let calls = 0;
  const getJson = prodResilience.makeGetJson(async () => {
    calls++;
    return new Response("down", { status: 503 });
  });
  prodResilience.__setIllResilienceHooks({ maxAttempts: 2, sleep: async () => {} });
  const out = await getJson("https://hook-test.example/item");
  assert.equal(out.ok, false);
  assert.equal(calls, 2);
  prodResilience.__resetIllResilienceHooks();
});

console.log(`\nTEST GATE & SECURITY OFFLINE RESULTS: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
