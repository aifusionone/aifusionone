// Labs endpoints for aifusionone-test (ALF-11 backlog items 2-4). DEV/TEST ONLY.
//   POST /v1/data/api_to_pdf        (CPU only, public on test)
//   POST /v1/data/voicemail_digest  (Workers AI speech-to-text; test-admin token required on test)
//   POST /v1/data/receipt_parse     (Workers AI vision / toMarkdown; test-admin token required on test)
//   GET  /v1/labs                   index;  GET /v1/labs/fixtures/*  synthetic fixtures
// Payments stay off on this Worker. No production prices are set or changed here.
import { apiToPdf, renderPdf } from "./labs-pdf.js";
import { voicemailDigest, receiptParse, VOICEMAIL_RESTRICTIONS, RECEIPT_RESTRICTIONS, MODELS } from "./labs-ai.js";
import { VOICEMAIL_MP3_B64, RECEIPT_PNG_B64 } from "./labs-fixtures.js";

export const LABS_VERSION = "0.1.0-test";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,accept,authorization",
  "access-control-expose-headers": "x-request-id,x-pdf-pages,x-pdf-sha256",
};
const BASE_HEADERS = { ...CORS, "x-content-type-options": "nosniff", "cache-control": "no-store", "x-afo-environment": "test" };

export const LABS_TOOLS = [
  {
    name: "api_to_pdf",
    title: "API to PDF",
    description: "Turn a JSON object/array or a simple HTML string into a downloadable PDF (letter or A4). Scripts and remote resources are stripped; nothing is fetched. Returns base64 PDF, page count, and sha256. Test Worker only; production price not set.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      title: { type: "string", maxLength: 200 },
      html: { type: "string", description: "HTML string (max 200 KB). Provide html OR json." },
      json: { type: ["object", "array"], description: "JSON payload to render. Provide html OR json." },
      paper: { type: "string", enum: ["letter", "a4"] },
      filename: { type: "string", maxLength: 80 },
      response_format: { type: "string", enum: ["pdf", "base64"] },
    } },
  },
  {
    name: "voicemail_digest",
    title: "Voicemail digest",
    description: "Voicemail audio URL (https wav/mp3/m4a/ogg, max 8 MB, max 180 s by default) to transcript, extractive summary, and action items using Cloudflare Workers AI speech-to-text. Does not place calls, access mailboxes or carriers, or store audio. Caller must have recording consent. Test Worker only; requires the test-admin token.",
    inputSchema: { type: "object", additionalProperties: false, required: ["audio_url"], properties: {
      audio_url: { type: "string", format: "uri" },
      language: { type: "string", description: "BCP-47 hint, e.g. en" },
      max_seconds: { type: "number", minimum: 1, maximum: 300 },
    } },
  },
  {
    name: "receipt_parse",
    title: "Receipt reader",
    description: "Receipt image or PDF URL (https, max 8 MB) to structured JSON: merchant, date, currency, subtotal, tax, total, line_items, arithmetic checks, confidence, and missing_information. Unreadable values are null, never invented. No bank or email access; file not stored. Test Worker only; requires the test-admin token.",
    inputSchema: { type: "object", additionalProperties: false, required: ["file_url"], properties: { file_url: { type: "string", format: "uri" } } },
  },
];
const AI_TOOLS = new Set(["voicemail_digest", "receipt_parse"]);
const PATHS = { "/v1/data/api_to_pdf": "api_to_pdf", "/v1/data/voicemail_digest": "voicemail_digest", "/v1/data/receipt_parse": "receipt_parse" };

export function isLabsPath(path) { return path in PATHS || path === "/v1/labs" || path.startsWith("/v1/labs/"); }
export function isLabsToolName(name) { return LABS_TOOLS.some((t) => t.name === name); }
export function injectLabsTools(result) {
  const tools = Array.isArray(result && result.tools) ? result.tools.filter((t) => !isLabsToolName(t.name)) : [];
  return { ...result, tools: [...tools, ...LABS_TOOLS] };
}
function rid() { const b = new Uint8Array(8); crypto.getRandomValues(b); return "req_" + [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function json(body, status = 200, extra = {}) { return new Response(JSON.stringify(body, null, 2), { status, headers: { ...BASE_HEADERS, "content-type": "application/json; charset=utf-8", ...extra } }); }
function fromB64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }

export const RECEIPT_PDF_LINES = ["PRAIRIE HARDWARE CO.", "123 Main St, Topeka KS", "Date: 11/20/2026 14:32", "", "2 x Wood Screws 1lb      $9.98", "Paint Roller             $6.49", "Duct Tape                $4.25", "", "Subtotal                $20.72", "Tax 8.5%                 $1.76", "TOTAL                   $22.48", "", "VISA ****4242", "Thank you!"];
export function fixtureResponse(name) {
  if (name === "voicemail.mp3") return new Response(fromB64(VOICEMAIL_MP3_B64), { headers: { ...BASE_HEADERS, "content-type": "audio/mpeg" } });
  if (name === "receipt.png") return new Response(fromB64(RECEIPT_PNG_B64), { headers: { ...BASE_HEADERS, "content-type": "image/png" } });
  if (name === "receipt.pdf") {
    const { bytes } = renderPdf(RECEIPT_PDF_LINES.map((t) => ({ style: "mono", text: t || " " })), { title: "Synthetic receipt (test fixture)" });
    return new Response(bytes, { headers: { ...BASE_HEADERS, "content-type": "application/pdf" } });
  }
  if (name === "not-audio.txt") return new Response("this is plain text, not audio", { headers: { ...BASE_HEADERS, "content-type": "text/plain" } });
  return null;
}
// Fixture URLs on this Worker's own host are served in-process (a Worker cannot reliably fetch itself on workers.dev).
export function makeFetch(selfHost, baseFetch = fetch) {
  return async (url, init) => {
    const u = new URL(url);
    if (u.hostname === selfHost && u.pathname.startsWith("/v1/labs/fixtures/")) {
      const r = fixtureResponse(u.pathname.slice("/v1/labs/fixtures/".length));
      return r || new Response("not found", { status: 404 });
    }
    return baseFetch(url, init);
  };
}

async function rateLimited(env, request) {
  try {
    if (env && env.RL_IP && typeof env.RL_IP.limit === "function") {
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const { success } = await env.RL_IP.limit({ key: "labs:" + ip });
      return !success;
    }
  } catch {}
  return false;
}

export async function runLabsTool(name, args, { env, request, authorized }) {
  const requestId = rid();
  if (AI_TOOLS.has(name) && !authorized) {
    return { error: { code: "unauthorized", message: "On aifusionone-test this Workers AI tool requires the test-admin bearer token (limits model spend).", status: 401 }, request_id: requestId };
  }
  if (request && await rateLimited(env, request)) return { error: { code: "rate_limited", message: "too many requests; retry in a minute", status: 429 }, request_id: requestId };
  const fetchFn = makeFetch(request ? new URL(request.url).hostname : "aifusionone-test.allaihq.workers.dev");
  if (name === "api_to_pdf") return { pdf: await apiToPdf(args), request_id: requestId };
  if (name === "voicemail_digest") return voicemailDigest(args, { env, fetchFn, requestId });
  if (name === "receipt_parse") return receiptParse(args, { env, fetchFn, requestId });
  return { error: { code: "unknown_tool", message: "unknown labs tool", status: 404 } };
}

function labsIndex(origin) {
  return {
    service: "AI Fusion One labs (test Worker only)",
    version: LABS_VERSION,
    environment: "test",
    payments: "off; production prices not set (owner review)",
    endpoints: [
      { method: "POST", path: "/v1/data/api_to_pdf", mcp_tool: "api_to_pdf", auth: "none on test", engine: "CPU-only PDF writer (standard fonts)" },
      { method: "POST", path: "/v1/data/voicemail_digest", mcp_tool: "voicemail_digest", auth: "test-admin bearer token", engine: "Workers AI " + MODELS.asr, restrictions: VOICEMAIL_RESTRICTIONS },
      { method: "POST", path: "/v1/data/receipt_parse", mcp_tool: "receipt_parse", auth: "test-admin bearer token", engine: "Workers AI toMarkdown (PDF) / " + MODELS.vision + " (images)", restrictions: RECEIPT_RESTRICTIONS },
    ],
    fixtures: ["voicemail.mp3", "receipt.png", "receipt.pdf", "not-audio.txt"].map((f) => origin + "/v1/labs/fixtures/" + f),
  };
}

export async function handleLabsRequest(request, env, { authorized }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: BASE_HEADERS });
  if (path === "/v1/labs" && (request.method === "GET" || request.method === "HEAD")) {
    const r = json(labsIndex(url.origin));
    return request.method === "HEAD" ? new Response(null, { status: r.status, headers: r.headers }) : r;
  }
  if (path.startsWith("/v1/labs/fixtures/") && (request.method === "GET" || request.method === "HEAD")) {
    const r = fixtureResponse(path.slice("/v1/labs/fixtures/".length)) || json({ ok: false, error: { code: "not_found", message: "unknown fixture" } }, 404);
    return request.method === "HEAD" ? new Response(null, { status: r.status, headers: r.headers }) : r;
  }
  const name = PATHS[path];
  if (!name) return json({ ok: false, error: { code: "not_found", message: "unknown labs route" } }, 404);
  if (request.method !== "POST") return json({ ok: false, error: { code: "method_not_allowed", message: "use POST with a JSON body" } }, 405, { allow: "POST, OPTIONS" });
  const raw = await request.text();
  if (raw.length > 300000) return json({ ok: false, error: { code: "input_too_large", message: "body too large", status: 413 } }, 413);
  let args;
  try { args = raw ? JSON.parse(raw) : {}; } catch { return json({ ok: false, error: { code: "invalid_json", message: "body must be JSON", status: 400 } }, 400); }
  const out = await runLabsTool(name, args, { env, request, authorized });
  if (out.error) return json({ ok: false, error: out.error, request_id: out.request_id }, out.error.status || 400, { "x-request-id": out.request_id || "" });
  if (name === "api_to_pdf") {
    const pdf = out.pdf;
    if (pdf.error) return json({ ok: false, error: pdf.error, request_id: out.request_id }, pdf.error.status || 400, { "x-request-id": out.request_id });
    const wantJson = (args && args.response_format === "base64") || /^application\/json\b/i.test(request.headers.get("accept") || "");
    if (wantJson) return json({ ok: true, service_id: "api_to_pdf", request_id: out.request_id, filename: pdf.filename, pages: pdf.pages, bytes: pdf.bytes.length, sha256: pdf.sha256, content_type: "application/pdf", pdf_base64: pdf.base64(), environment: "test" }, 200, { "x-request-id": out.request_id });
    return new Response(pdf.bytes, { status: 200, headers: { ...BASE_HEADERS, "content-type": "application/pdf", "content-disposition": `attachment; filename="${String(pdf.filename || "document.pdf").replace(/[^A-Za-z0-9._-]/g, "_")}"`, "x-pdf-pages": String(pdf.pages), "x-pdf-sha256": pdf.sha256, "x-request-id": out.request_id } });
  }
  return json({ ok: true, ...out }, 200, { "x-request-id": out.request_id });
}

export async function handleLabsToolCall(name, args, ctx) {
  const out = await runLabsTool(name, args || {}, ctx);
  if (out.error) return { structured: { error: out.error, request_id: out.request_id }, isError: true };
  if (name === "api_to_pdf") {
    const pdf = out.pdf;
    if (pdf.error) return { structured: { error: pdf.error, request_id: out.request_id }, isError: true };
    return { structured: { service_id: "api_to_pdf", request_id: out.request_id, filename: pdf.filename, pages: pdf.pages, bytes: pdf.bytes.length, sha256: pdf.sha256, content_type: "application/pdf", pdf_base64: pdf.base64(), environment: "test" }, isError: false };
  }
  return { structured: out, isError: false };
}
