// aifusionone-test entry module. DEV/TEST ONLY.
// Wraps the staged 0.12.12-v2 worker: token-gates write/admin routes, does not change payment logic.
// Adds free /v1/ill/* endpoints and matching MCP tools (see ./ill-free.js), plus labs tools
// api_to_pdf / voicemail_digest / receipt_parse (see ./labs-free.js). Staged src/ is not modified.
// Bindings must keep PAYMENTS_MODE off, omit PAY_TO and Stripe secrets, and never set MAINNET_CONFIRM.
import inner from "./worker.js";
import {
  handleIllRequest,
  handleIllToolCall,
  injectOpenApi,
  injectMcpToolsList,
  isIllPath,
  isIllToolName,
} from "./ill-free.js";
import { illSalesResponse, isIllSalesPath } from "./ill-sales.js";
import { handleLabsRequest, handleLabsToolCall, injectLabsTools, isLabsPath, isLabsToolName } from "./labs-free.js";

const WRITE_ADMIN = new Set([
  "/v1/signup",
  "/v1/signup/verify",
  "/signup/verify",
  "/v1/keys/revoke",
  "/v1/billing/checkout",
  "/v1/billing/webhook",
  "/v1/billing/reconcile",
]);

function normPath(url) {
  const p = new URL(url).pathname.replace(/\/+$/, "") || "/";
  return p;
}
async function sha256hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
async function authorized(request, env) {
  if (!env.TEST_ADMIN_TOKEN_SHA256) return false;
  // WO-0004: routes that also need an API key in Authorization (billing checkout/balance) take the
  // test-admin token in X-AFO-Test-Admin instead. Test Worker only.
  const alt = (request.headers.get("x-afo-test-admin") || "").trim();
  if (alt) return timingSafeEq(await sha256hex(alt), String(env.TEST_ADMIN_TOKEN_SHA256).toLowerCase());
  const hdr = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(\S+)$/i.exec(hdr);
  if (!m || !env.TEST_ADMIN_TOKEN_SHA256) return false;
  const got = await sha256hex(m[1]);
  return timingSafeEq(got, String(env.TEST_ADMIN_TOKEN_SHA256).toLowerCase());
}
function deny(status, code, message) {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-afo-environment": "test",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}
function tag(res) {
  const out = new Response(res.body, res);
  out.headers.set("x-afo-environment", "test");
  return out;
}

async function rewriteJson(res, fn) {
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch {
    return tag(new Response(text, res));
  }
  const next = fn(body);
  const out = new Response(JSON.stringify(next), res);
  out.headers.set("x-afo-environment", "test");
  out.headers.set("content-type", res.headers.get("content-type") || "application/json; charset=utf-8");
  return out;
}

function mcpToolResult(id, structured, isError) {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(structured) }],
      structuredContent: structured,
      isError: !!isError,
    },
  };
}

async function handleMcp(request, env, ctx) {
  const buf = await request.arrayBuffer();
  const replay = new Request(request, { body: buf });
  let body;
  try { body = JSON.parse(new TextDecoder().decode(buf)); } catch {
    return tag(await inner.fetch(replay, env, ctx));
  }
  // Single-message ILL tool call: handle here so the inner Worker does not return unknown_tool.
  if (body && !Array.isArray(body) && body.method === "tools/call" && isIllToolName(body.params && body.params.name)) {
    const call = await handleIllToolCall(body.params.name, body.params.arguments || {});
    return tag(new Response(JSON.stringify(mcpToolResult(body.id === undefined ? null : body.id, call.structured, call.isError)), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST,OPTIONS",
        "access-control-allow-headers": "content-type,accept,authorization,x-payment,mcp-protocol-version,mcp-method,mcp-name,mcp-session-id,last-event-id",
        "access-control-expose-headers": "x-payment-response,x-request-id,mcp-protocol-version",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    }));
  }
  // Single-message labs tool call (api_to_pdf, voicemail_digest, receipt_parse).
  if (body && !Array.isArray(body) && body.method === "tools/call" && isLabsToolName(body.params && body.params.name)) {
    const call = await handleLabsToolCall(body.params.name, body.params.arguments || {}, { env, request, authorized: await authorized(request, env) });
    return tag(new Response(JSON.stringify(mcpToolResult(body.id === undefined ? null : body.id, call.structured, call.isError)), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST,OPTIONS",
        "access-control-allow-headers": "content-type,accept,authorization,x-payment,mcp-protocol-version,mcp-method,mcp-name,mcp-session-id,last-event-id",
        "access-control-expose-headers": "x-payment-response,x-request-id,mcp-protocol-version",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    }));
  }
  const res = await inner.fetch(replay, env, ctx);
  if (body && !Array.isArray(body) && body.method === "tools/list" && res.ok) {
    return rewriteJson(res, (j) => {
      if (j && j.result) return { ...j, result: injectLabsTools(injectMcpToolsList(j.result)) };
      return j;
    });
  }
  return tag(res);
}

export default {
  async fetch(request, env, ctx) {
    const path = normPath(request.url);
    // CORS preflight must not require the test-admin token.
    if (WRITE_ADMIN.has(path) && request.method !== "OPTIONS" && !(await authorized(request, env))) {
      return deny(401, "unauthorized", "Bearer test-admin token required for write/admin routes");
    }
    if (isIllSalesPath(path) && (request.method === "GET" || request.method === "HEAD")) {
      return tag(illSalesResponse({ previewNote: true, method: request.method }));
    }
    if (isIllPath(path)) return tag(await handleIllRequest(request, env, ctx));
    if (isLabsPath(path)) return handleLabsRequest(request, env, { authorized: await authorized(request, env) });
    if (path === "/mcp" && request.method === "POST") return handleMcp(request, env, ctx);
    const res = await inner.fetch(request, env, ctx);
    if (request.method === "GET" && path === "/openapi.json" && res.ok) return rewriteJson(res, injectOpenApi);
    if (request.method === "GET" && (path === "/.well-known/mcp.json" || path === "/.well-known/mcp" || path === "/.well-known/mcp/server-card.json") && res.ok) {
      return rewriteJson(res, (j) => {
        if (Array.isArray(j.tools)) return { ...j, tools: injectLabsTools(injectMcpToolsList({ tools: j.tools })).tools };
        return j;
      });
    }
    return tag(res);
  },
};
