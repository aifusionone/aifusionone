#!/usr/bin/env node
// Writes a Cloudflare connector `execute` payload. Never wrangler. Never embeds the raw token
// (only SHA-256 of /home/box/secrets/workorders_dev_token). Targets workorders-dev only.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const worker = readFileSync(join(root, "worker/worker.js"), "utf8");
const schema = readFileSync(join(root, "worker/schema.sql"), "utf8");
const token = readFileSync("/home/box/secrets/workorders_dev_token", "utf8").trim();
const tokenSha = createHash("sha256").update(token).digest("hex");
const out = join(root, "deploy-via-cloudflare-connector.js");

const code = `async () => {
  const accountId = "45390ee506a1e65ba5778f74b104c2dc";
  const name = "workorders-dev";
  const out = { worker: name, environment: "dev/test" };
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
  out.d1_id = db.uuid;
  out.d1_name = db.name;
  if (db.name !== name) throw new Error("refusing to use unexpected D1 name " + db.name);
  const q = await cloudflare.request({
    method: "POST",
    path: \`/accounts/\${accountId}/d1/database/\${db.uuid}/query\`,
    body: { sql: ${JSON.stringify(schema)} },
  });
  out.schema_ok = q.success;
  const bindings = [
    { type: "d1", name: "DB", id: db.uuid },
    { type: "plain_text", name: "TOKEN_SHA256", text: ${JSON.stringify(tokenSha)} },
    { type: "plain_text", name: "ENVIRONMENT", text: "dev/test" },
  ];
  const md = {
    main_module: "worker.js",
    compatibility_date: "2025-09-01",
    bindings,
    observability: { enabled: true, logs: { enabled: true, invocation_logs: false, persist: true } },
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(md)], { type: "application/json" }));
  form.append("worker.js", new Blob([${JSON.stringify(worker)}], { type: "application/javascript+module" }), "worker.js");
  const up = await cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/\${name}\`, body: form });
  out.upload_success = up.success;
  out.etag = up.result && up.result.etag;
  const sd = await cloudflare.request({
    method: "POST",
    path: \`/accounts/\${accountId}/workers/scripts/\${name}/subdomain\`,
    body: { enabled: true, previews_enabled: false },
  });
  out.subdomain = sd.result || sd;
  const versions = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/workers/scripts/\${name}/deployments\` });
  const dep = (versions.result && (versions.result.deployments || versions.result)) || [];
  const first = Array.isArray(dep) ? dep[0] : dep;
  out.active_deployment = first;
  out.url = "https://" + name + ".allaihq.workers.dev";
  return out;
}
`;
writeFileSync(out, code);
console.log("wrote", out, "bytes", code.length, "token_sha256", tokenSha, "(hash only)");
