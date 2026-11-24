// Generates deploy-via-cloudflare-connector.js: an async arrow function for the user-Cloudflare `execute` tool
// (never wrangler). Usage: node build-deploy.mjs [--emergency-shutdown]
//   --emergency-shutdown  -> writes deploy-emergency-shutdown.js instead (same code, EMERGENCY_SHUTDOWN=1 binding).
// Every generated bundle is also archived in rollback/ with its version and sha256 so any previous build can be redeployed.
// The IP_HASH_SALT secret is NOT in this file: it is set once via the secrets API and kept with keep_bindings ["secret_text"].
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
const emergency = process.argv.includes("--emergency-shutdown");
// --mainnet builds a REAL-MONEY bundle (Base mainnet, Circle USDC, PayAI facilitator). It is NEVER deployed by default and needs --i-understand-real-money.
// The mainnet code path also self-gates at runtime: it only activates with MAINNET_CONFIRM + MAINNET_COPY_REVIEWED (set below only with --copy-reviewed).
const mainnet = process.argv.includes("--mainnet");
if (mainnet && !process.argv.includes("--i-understand-real-money")) throw new Error("--mainnet moves REAL money; add --i-understand-real-money (and only after the owner approves the cutover)");
let worker = readFileSync(new URL("./src/worker.js", import.meta.url), "utf8");
if (mainnet) {
  const needle = 'allowedOrigins: ["*"], // public MCP; CORS is already *; needed so Claude/browser Origin headers are not 403';
  if (!worker.includes(needle)) throw new Error("expected staged allowedOrigins * so it can be stripped; the MCP Origin allowlist is not approved for production");
  worker = worker.replace(needle, "allowedOrigins: [], // MCP Origin allowlist change is not approved for production");
}
// extra ES modules: every ./x.js reachable from worker.js imports (mcp.js, intl.js, sanctions*.js, sectors.js ...) is uploaded as its own module
const mods = []; { const seen = new Set(["worker.js"]), q = ["worker.js"]; while (q.length) { const f = q.pop(); const src = readFileSync(new URL("./src/" + f, import.meta.url), "utf8"); for (const m of src.matchAll(/from\s+["']\.\/([\w.-]+\.m?js)["']/g)) if (!seen.has(m[1]) && existsSync(new URL("./src/" + m[1], import.meta.url))) { seen.add(m[1]); q.push(m[1]); mods.push([m[1], readFileSync(new URL("./src/" + m[1], import.meta.url), "utf8")]); } } }
const schema = readFileSync(new URL("./src/schema.sql", import.meta.url), "utf8");
const PAY_TO = JSON.parse(readFileSync(mainnet ? "/home/box/secrets/aifusionone_mainnet_receiver" : "/home/box/secrets/aifusionone_testnet_wallet", "utf8")).address; // address only, never the key
const VERSION = /export const VERSION = "([^"]+)"/.exec(worker)[1];
const bindings = [
  { type: "d1", name: "DB", id: "__DB__" },
  { type: "plain_text", name: "TRIAL_CREDITS_ENABLED", text: "false" },
  { type: "plain_text", name: "TRIAL_CREDIT_USD", text: "1.00" },
  { type: "plain_text", name: "TRIAL_MONTHLY_CAP_USD", text: "50.00" },
  { type: "plain_text", name: "CARD_BILLING_MODE", text: "live" }, // v0.12.9: owner-approved (owner, 6:44 PM CT Nov 19 2026 "Live yes"); live needs BOTH this and CARD_BILLING_LIVE_CONFIRM, plus the 2 live secrets; test checkout stays available when the test secrets exist
  { type: "plain_text", name: "CARD_BILLING_LIVE_CONFIRM", text: "OWNER_APPROVED_LIVE_CARD_BILLING" },
  { type: "plain_text", name: "SIGNUP_EMAIL_MODE", text: "email" },
  { type: "plain_text", name: "SIGNUP_EMAIL_FROM", text: "noreply@theaiworldnetwork.com" },
  { type: "send_email", name: "EMAIL", allowed_sender_addresses: ["noreply@theaiworldnetwork.com"] }, // v0.12.2 Cloudflare Email Service (Workers Paid), domain onboarded with SPF/DKIM/DMARC
  { type: "plain_text", name: "PAYMENTS_MODE", text: mainnet ? "mainnet" : "testnet" },
  { type: "plain_text", name: "PAY_TO", text: PAY_TO },
  { type: "plain_text", name: "FACILITATOR_URL", text: mainnet ? (process.argv.find((a) => a.startsWith("--facilitator=")) || "--facilitator=https://facilitator.payai.network").slice(14) : "https://x402.org/facilitator" },
  ...(mainnet ? [{ type: "plain_text", name: "MAINNET_CONFIRM", text: "I_UNDERSTAND_REAL_MONEY" }, ...(process.argv.includes("--copy-reviewed") ? [{ type: "plain_text", name: "MAINNET_COPY_REVIEWED", text: "1" }] : [])] : []),
  { type: "analytics_engine", name: "AE", dataset: "aifusionone_requests" }, // v0.9.0: free-plan Workers Analytics Engine, aggregate per-request data points (no IP/PII)
  ...(mainnet ? [{ type: "plain_text", name: "MAINNET_DAILY_MAX_SETTLEMENTS", text: "5000" }, { type: "plain_text", name: "PAYMENTS_KILL_SWITCH", text: "none" }, { type: "plain_text", name: "TESTNET_PAY_TO", text: JSON.parse(readFileSync("/home/box/secrets/aifusionone_testnet_wallet", "utf8")).address }] : []), // v0.10.4 production: daily safety cap + kill switch ("off" | "testnet")
  { type: "ratelimit", name: "RL_IP", namespace_id: "4101", simple: { limit: 30, period: 60 } },
  { type: "ratelimit", name: "RL_PAYER", namespace_id: "4102", simple: { limit: 20, period: 60 } },
  { type: "ratelimit", name: "RL_NET", namespace_id: "4103", simple: { limit: 120, period: 60 } },
  { type: "ratelimit", name: "RL_CHAL", namespace_id: "4104", simple: { limit: 20, period: 60 } }, // v0.12.3 per-IP unpaid-challenge flood limit
  ...(emergency ? [{ type: "plain_text", name: "EMERGENCY_SHUTDOWN", text: "1" }] : []),
];
const code = `async () => {
 // big modules (sanctions index) travel gzip+base64 to stay under the 4 MB request limit of the connector; decompressed here and uploaded as plain ES modules
 const gunzip=async(b64)=>{const bin=atob(b64);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const ds=new DecompressionStream("gzip");const w=ds.writable.getWriter();w.write(u);w.close();return new Uint8Array(await new Response(ds.readable).arrayBuffer());};
 const out={version:${JSON.stringify(VERSION)}, emergency:${emergency}};
 const list=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/d1/database\`,query:{name:"aifusionone"}});
 let db=list.result.find(d=>d.name==="aifusionone");
 if(!db){ const c=await cloudflare.request({method:"POST",path:\`/accounts/\${accountId}/d1/database\`,body:{name:"aifusionone"}}); db=c.result; out.d1_created=true; }
 out.d1_id=db.uuid;
 const q=await cloudflare.request({method:"POST",path:\`/accounts/\${accountId}/d1/database/\${db.uuid}/query\`,body:{sql:${JSON.stringify(schema)}}});
 out.schema_ok=q.success;
 const bindings=${JSON.stringify(bindings)}.map(b=>b.id==="__DB__"?{...b,id:db.uuid}:b);
 const md={main_module:"worker.js",compatibility_date:"2025-09-01",bindings,observability:{enabled:true,head_sampling_rate:1,redact_query_string:true,logs:{enabled:true,head_sampling_rate:1,persist:true,invocation_logs:false}},keep_bindings:["secret_text"]};
 const form=new FormData();
 form.append("metadata",new Blob([JSON.stringify(md)],{type:"application/json"}));
 form.append("worker.js",new Blob([${JSON.stringify(worker)}],{type:"application/javascript+module"}),"worker.js");
${mods.map(([n, s]) => s.length > 200000 ? ` form.append(${JSON.stringify(n)},new Blob([await gunzip(${JSON.stringify(gzipSync(Buffer.from(s, "utf8"), { level: 9 }).toString("base64"))})],{type:"application/javascript+module"}),${JSON.stringify(n)});\n` : ` form.append(${JSON.stringify(n)},new Blob([${JSON.stringify(s)}],{type:"application/javascript+module"}),${JSON.stringify(n)});\n`).join("")} const up=await cloudflare.request({method:"PUT",path:\`/accounts/\${accountId}/workers/scripts/aifusionone\`,body:form});
 out.upload_success=up.success; out.etag=up.result&&up.result.etag;
 // v0.9.0: cron trigger for the heartbeat + hourly rollup (Cloudflare Workers Schedules API; body is an array). NOT exercised yet - verify "schedules" in the output.
 const sch=await cloudflare.request({method:"PUT",path:\`/accounts/\${accountId}/workers/scripts/aifusionone/schedules\`,body:[{cron:"*/5 * * * *"}]}); out.schedules=sch.success?(sch.result&&sch.result.schedules):sch.errors;
 const sd=await cloudflare.request({method:"POST",path:\`/accounts/\${accountId}/workers/scripts/aifusionone/subdomain\`,body:{enabled:true,previews_enabled:false}});
 out.subdomain=sd.result;
 const d=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/workers/scripts/aifusionone/deployments\`});
 out.active_deployment=(d.result.deployments||[])[0];
 return out;
}
`;
const outName = mainnet ? "./deploy-MAINNET.js" : emergency ? "./deploy-emergency-shutdown.js" : "./deploy-via-cloudflare-connector.js";
writeFileSync(new URL(outName, import.meta.url), code);
mkdirSync(new URL("./rollback/", import.meta.url), { recursive: true });
const sha = createHash("sha256").update(code).digest("hex");
const arch = `./rollback/deploy-${VERSION}${emergency ? "-EMERGENCY" : ""}${mainnet ? "-MAINNET" : ""}.js`;
writeFileSync(new URL(arch, import.meta.url), code);
console.log("wrote", outName, code.length, "bytes; version", VERSION, "; modules", ["worker.js", ...mods.map((m) => m[0])].join("+"), "; archived", arch, "sha256", sha.slice(0, 16), "; PAY_TO", PAY_TO);
