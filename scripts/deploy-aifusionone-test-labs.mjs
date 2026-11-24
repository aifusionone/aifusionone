#!/usr/bin/env node
// Builds a Cloudflare `execute` payload for the aifusionone-TEST Worker only. Never wrangler.
// ALF-11: same 0.12.24 source as the 5:57 PM CT test deploy, plus labs tools (labs-*.js) and a Workers AI binding (AI).
// Workers AI is the All AI account's existing Cloudflare product; no new vendor, key, or account.
// Embeds TEST_ADMIN_TOKEN hash only, never the raw token. Refuses any target other than aifusionone-test.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const NAME = "aifusionone-test";
const ACCOUNT = "45390ee506a1e65ba5778f74b104c2dc";
const here = dirname(fileURLToPath(import.meta.url));
const src = "/workspace/aifusionone/prod-source-0.12.24";
const testdir = "/workspace/claude-code-phase1/aifusionone-test";
const gate = readFileSync(join(testdir, "test-gate.js"), "utf8");
let worker = readFileSync(join(src, "worker.js"), "utf8");
worker = worker.replace('export const VERSION = "0.12.24-mainnet"', 'export const VERSION = "0.12.24-test"');
if (!worker.includes('export const VERSION = "0.12.24-test"')) throw new Error("VERSION rewrite failed");
if (!worker.includes("buildAdvancedLookup") || !worker.includes("quote_preparation")) throw new Error("0.12.24 advanced tools missing from worker.js");
if (!worker.includes("function termsHtml(") || !worker.includes("wantsHtml ? text(termsHtml")) {
  throw new Error("footer HTML negotiation missing from worker.js");
}

const token = readFileSync("/home/box/secrets/aifusionone_test_token", "utf8").trim();
const tokenSha = createHash("sha256").update(token).digest("hex");

function resolveMod(f) {
  if (f === "worker.js") return worker;
  if (f === "test-gate.js") return gate;
  // test-only overlays (ill-free). Do not prefer older testdir copies of prod modules.
  if ((f === "ill-free.js" || /^labs-[\w-]+\.js$/.test(f)) && existsSync(join(testdir, f))) return readFileSync(join(testdir, f), "utf8");
  if (existsSync(join(src, f))) return readFileSync(join(src, f), "utf8");
  if (existsSync(join(testdir, f))) return readFileSync(join(testdir, f), "utf8");
  return null;
}
const mods = [];
{
  const seen = new Set(["worker.js", "test-gate.js"]);
  const q = ["worker.js", "test-gate.js"];
  while (q.length) {
    const f = q.pop();
    const body = resolveMod(f);
    if (body == null) throw new Error("missing module " + f);
    for (const m of body.matchAll(/from\s+["']\.\/([\w.-]+\.m?js)["']/g)) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        const srcBody = resolveMod(m[1]);
        if (srcBody == null) throw new Error("missing imported module " + m[1]);
        q.push(m[1]);
        if (m[1] !== "worker.js" && m[1] !== "test-gate.js") mods.push([m[1], srcBody]);
      }
    }
  }
}

const bindings = [
  { type: "d1", name: "DB", id: "__DB__" },
  { type: "ai", name: "AI" },
  { type: "plain_text", name: "ENVIRONMENT", text: "test" },
  { type: "plain_text", name: "PAYMENTS_MODE", text: "off" },
  { type: "plain_text", name: "PAYMENTS_KILL_SWITCH", text: "off" },
  { type: "plain_text", name: "CARD_BILLING_MODE", text: "off" },
  { type: "plain_text", name: "TRIAL_CREDITS_ENABLED", text: "false" },
  { type: "plain_text", name: "TEST_ADMIN_TOKEN_SHA256", text: tokenSha },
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
  if (!found) throw new Error("test D1 aifusionone-test not found; refusing to create in this deploy");
  if (found.name !== name) throw new Error("refusing to bind unexpected D1 " + found.name);
  const blocked = new Set(["aifusionone", "alfred-inbox", "workorders-dev"]);
  if (blocked.has(found.name)) throw new Error("refusing to bind a non-test D1");
  out.d1_id = found.uuid;
  out.d1_name = found.name;
  const bindings = ${JSON.stringify(bindings)}.map((b) => b.id === "__DB__" ? { ...b, id: found.uuid } : b);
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
  out.id = up.result && up.result.id;
  const versions = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/workers/scripts/\${name}/deployments\` });
  const dep = (versions.result && (versions.result.deployments || versions.result)) || [];
  out.active_deployment = Array.isArray(dep) ? dep[0] : dep;
  out.url = "https://" + name + ".allaihq.workers.dev";
  return out;
}
`;

if (code.includes(token)) throw new Error("raw token leaked into deploy payload");
if (!code.includes('"aifusionone-test"') || /workers\/scripts\/aifusionone["\/`]/.test(code)) throw new Error("refusing: payload does not target aifusionone-test only");
for (const m of ["labs-free.js", "labs-ai.js", "labs-pdf.js", "labs-fixtures.js"]) if (!mods.some(([n]) => n === m)) throw new Error("labs module missing from payload: " + m);
const out = join(here, "..", "deploy-aifusionone-test-labs.js");
writeFileSync(out, code);
console.log("wrote", out, "bytes", code.length, "modules", mods.length + 2, "token_sha256", tokenSha, "(hash only)");
