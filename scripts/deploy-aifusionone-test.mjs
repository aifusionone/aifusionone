#!/usr/bin/env node
// Builds a Cloudflare `execute` payload for the aifusionone-TEST Worker only. Never wrangler.
// Reads staged 0.12.12-v2 source in place (does not modify it). Embeds TOKEN hash only, never the raw token.
// Refuses any target other than worker+D1 name "aifusionone-test".
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const NAME = "aifusionone-test";
const ACCOUNT = "45390ee506a1e65ba5778f74b104c2dc";
const root = fileURLToPath(new URL("..", import.meta.url));
const staged = "/workspace/aifusionone/staged/0.12.12-v2/src";
const gate = readFileSync(join(root, "aifusionone-test/test-gate.js"), "utf8");
let worker = readFileSync(join(staged, "worker.js"), "utf8");
if (!worker.includes('allowedOrigins: ["*"]')) {
  throw new Error("staged worker.js is missing the MCP Origin allowlist fix; refusing to deploy a copy without WO-4");
}
// Version rewrite in the UPLOADED copy only; the staged file on disk is left unchanged.
worker = worker.replace('export const VERSION = "0.12.15-mainnet"', 'export const VERSION = "0.12.16-test"');
if (!worker.includes('export const VERSION = "0.12.16-test"')) throw new Error("VERSION rewrite failed (expected staged 0.12.15-mainnet)");

const schema = readFileSync(join(staged, "schema.sql"), "utf8");
const token = readFileSync("/home/box/secrets/aifusionone_test_token", "utf8").trim();
const tokenSha = createHash("sha256").update(token).digest("hex");

const testdir = join(root, "aifusionone-test");
function resolveMod(f) {
  if (f === "worker.js") return worker;
  if (f === "test-gate.js") return gate;
  if (existsSync(join(testdir, f))) return readFileSync(join(testdir, f), "utf8");
  if (existsSync(join(staged, f))) return readFileSync(join(staged, f), "utf8");
  return null;
}
const mods = [];
{ const seen = new Set(["worker.js", "test-gate.js"]), q = ["worker.js", "test-gate.js"];
  while (q.length) {
    const f = q.pop();
    const src = resolveMod(f);
    if (src == null) throw new Error("missing module " + f);
    for (const m of src.matchAll(/from\s+["']\.\/([\w.-]+\.m?js)["']/g)) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        const body = resolveMod(m[1]);
        if (body == null) throw new Error("missing imported module " + m[1]);
        q.push(m[1]);
        if (m[1] !== "worker.js" && m[1] !== "test-gate.js") mods.push([m[1], body]);
      }
    }
  }
}

const bindings = [
  { type: "d1", name: "DB", id: "__DB__" },
  { type: "plain_text", name: "ENVIRONMENT", text: "test" },
  { type: "plain_text", name: "PAYMENTS_MODE", text: "off" },
  { type: "plain_text", name: "PAYMENTS_KILL_SWITCH", text: "off" },
  { type: "plain_text", name: "CARD_BILLING_MODE", text: "off" },
  { type: "plain_text", name: "TRIAL_CREDITS_ENABLED", text: "false" },
  { type: "plain_text", name: "TEST_ADMIN_TOKEN_SHA256", text: tokenSha },
  // Distinct rate-limit namespaces so this Worker cannot share counters with production (4101-4104).
  { type: "ratelimit", name: "RL_IP", namespace_id: "5101", simple: { limit: 30, period: 60 } },
  { type: "ratelimit", name: "RL_PAYER", namespace_id: "5102", simple: { limit: 20, period: 60 } },
  { type: "ratelimit", name: "RL_NET", namespace_id: "5103", simple: { limit: 120, period: 60 } },
  { type: "ratelimit", name: "RL_CHAL", namespace_id: "5104", simple: { limit: 20, period: 60 } },
];

function appendMod(n, s) {
  if (s.length > 200000) {
    const b64 = gzipSync(Buffer.from(s, "utf8"), { level: 9 }).toString("base64");
    return ` form.append(${JSON.stringify(n)},new Blob([await gunzip(${JSON.stringify(b64)})],{type:"application/javascript+module"}),${JSON.stringify(n)});\n`;
  }
  return ` form.append(${JSON.stringify(n)},new Blob([${JSON.stringify(s)}],{type:"application/javascript+module"}),${JSON.stringify(n)});\n`;
}

const code = `async () => {
  const gunzip=async(b64)=>{const bin=atob(b64);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const ds=new DecompressionStream("gzip");const w=ds.writable.getWriter();w.write(u);w.close();return new Uint8Array(await new Response(ds.readable).arrayBuffer());};
  const accountId = ${JSON.stringify(ACCOUNT)};
  const name = ${JSON.stringify(NAME)};
  if (name !== "aifusionone-test") throw new Error("refusing unexpected worker name");
  const out = { worker: name, environment: "test", payments_mode: "off" };
  const list = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/d1/database\`, query: { name } });
  const found = (list.result || []).find((d) => d.name === name);
  let db = found;
  if (!db) {
    const c = await cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/d1/database\`, body: { name } });
    db = c.result;
    out.d1_created = true;
  } else {
    out.d1_created = false;
  }
  if (!db || db.name !== name) throw new Error("refusing to bind unexpected D1 " + (db && db.name));
  // Never touch aifusionone, alfred-inbox, or workorders-dev databases.
  const blocked = new Set(["aifusionone", "alfred-inbox", "workorders-dev"]);
  if (blocked.has(db.name)) throw new Error("refusing to bind a non-test D1");
  out.d1_id = db.uuid;
  out.d1_name = db.name;
  const q = await cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/d1/database/\${db.uuid}/query\`, body: { sql: ${JSON.stringify(schema)} } });
  out.schema_ok = q.success;
  const bindings = ${JSON.stringify(bindings)}.map((b) => b.id === "__DB__" ? { ...b, id: db.uuid } : b);
  const md = {
    main_module: "test-gate.js",
    compatibility_date: "2025-09-01",
    bindings,
    observability: { enabled: true, head_sampling_rate: 1, redact_query_string: true, logs: { enabled: true, head_sampling_rate: 1, persist: true, invocation_logs: false } },
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(md)], { type: "application/json" }));
  form.append("test-gate.js", new Blob([${JSON.stringify(gate)}], { type: "application/javascript+module" }), "test-gate.js");
  form.append("worker.js", new Blob([${JSON.stringify(worker)}], { type: "application/javascript+module" }), "worker.js");
${mods.map(([n, s]) => appendMod(n, s)).join("")}  const up = await cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/\${name}\`, body: form });
  out.upload_success = up.success;
  out.etag = up.result && up.result.etag;
  const sd = await cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/workers/scripts/\${name}/subdomain\`, body: { enabled: true, previews_enabled: false } });
  out.subdomain = sd.result || sd;
  const versions = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/workers/scripts/\${name}/deployments\` });
  const dep = (versions.result && (versions.result.deployments || versions.result)) || [];
  out.active_deployment = Array.isArray(dep) ? dep[0] : dep;
  out.url = "https://" + name + ".allaihq.workers.dev";
  return out;
}
`;

if (code.includes(token)) throw new Error("raw token leaked into deploy payload");
const out = join(root, "deploy-aifusionone-test.js");
writeFileSync(out, code);
console.log("wrote", out, "bytes", code.length, "modules", mods.length, "token_sha256", tokenSha, "(hash only)");
