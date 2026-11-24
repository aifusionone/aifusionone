// v0.10.8: x402 v2 challenge (PAYMENT-REQUIRED header) + Bazaar discovery metadata (extensions.bazaar). Facilitator: PayAI (no CDP). Metadata is descriptive text only.
// (https://docs.cdp.coinbase.com/x402/seller/get-discovered). Active only when env.BAZAAR_V2 === "1". Metadata is descriptive text only
// (Bazaar content policy: nothing that reads as an instruction to an agent), descriptions <= 500 chars, icon is PNG (SVG unsupported).
import { DATA_DEFS } from "./data.js";
import { ILL_DEFS } from "./ill.js";

const CORE = {
  basic_lookup: { input: { query: "Siemens AG", tier: "basic", limit: 3 }, schema: { type: "object", required: ["query"], properties: { query: { type: "string", minLength: 3, maxLength: 200 }, tier: { enum: ["basic"] }, limit: { type: "integer", minimum: 1, maximum: 5 } } }, output: { service_id: "basic_lookup", results: [{ name: "Siemens AG", source_url: "https://www.wikidata.org/wiki/Q81230", verification_status: "source_reported_unverified" }], sources: [{ name: "Wikidata", license: "CC0 1.0" }] } },
  basic_verification: { input: { subject_type: "supplier", subject: "Siemens AG", website: "siemens.com", tier: "basic" }, schema: { type: "object", required: ["subject_type", "subject"], properties: { subject_type: { enum: ["supplier", "product"] }, subject: { type: "string", minLength: 3, maxLength: 200 }, website: { type: "string" }, tier: { enum: ["basic"] } } }, output: { service_id: "basic_verification", checks: [{ check: "dns", status: "verified" }], verification_status: "partially_verified" } },
  supplier_matching: { input: { service: "supplier_matching", requirement: "stainless steel water bottle manufacturers", limit: 5 }, schema: { type: "object", required: ["service", "requirement"], properties: { service: { enum: ["supplier_matching"] }, requirement: { type: "string", minLength: 3, maxLength: 1000 }, limit: { type: "integer", minimum: 1, maximum: 20 } } }, output: { service_id: "supplier_matching", candidates: [{ name: "Example Manufacturer", wikidata_id: "Q0", verification_status: "source_reported_unverified" }] } },
};
export const CDP_NETWORK_CAIP2 = { "base-sepolia": "eip155:84532", base: "eip155:8453" };

export function examplesFor(svcId) {
  if (CORE[svcId]) return CORE[svcId];
  const d = DATA_DEFS.find((x) => x.id === svcId) || ILL_DEFS.find((x) => x.id === svcId);
  if (!d || !d.example) return null;
  return { input: d.example.request, schema: d.inputSchema, output: d.example.response_excerpt };
}

// extensions.bazaar for a POST/JSON route (shape from @x402/extensions/bazaar declareDiscoveryExtension)
export function bazaarExtension(svcId) {
  const ex = examplesFor(svcId); if (!ex) return null;
  return {
    info: { input: { type: "http", method: "POST", bodyType: "json", body: ex.input }, output: { type: "json", example: ex.output } },
    schema: { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", properties: { input: { type: "object", properties: { type: { type: "string", const: "http" }, method: { type: "string", enum: ["POST"] }, bodyType: { type: "string", enum: ["json"] }, body: ex.schema }, required: ["type", "method", "bodyType", "body"], additionalProperties: false }, output: { type: "object", properties: { type: { type: "string" }, example: { type: "object" } } } }, required: ["input"] },
  };
}

// v0.12.10: documented x402 "outputSchema" (Bazaar HTTP request/response structure): input = method + bodyFields as flat FieldDefs, output = response fields as FieldDefs.
const fdType = (v) => { const t = v && (Array.isArray(v.type) ? v.type.find((x) => x !== "null") : v.type); return ["string", "number", "boolean", "object", "array"].includes(t) ? t : t === "integer" ? "number" : Array.isArray(v && v.enum) ? "string" : "string"; };
export function legacyFields(schema) {
  const props = (schema && schema.properties) || {}, req = new Set((schema && schema.required) || []), out = {};
  for (const [k, v] of Object.entries(props)) out[k] = { type: fdType(v), required: req.has(k), ...(v && v.description ? { description: String(v.description).slice(0, 200) } : {}), ...(v && Array.isArray(v.enum) ? { enum: v.enum.map(String) } : {}), ...(v && v.default !== undefined ? { default: v.default } : {}) };
  return out;
}
export function legacyOutputSchema(ex) {
  const o = ex.output && typeof ex.output === "object" ? ex.output : {};
  const output = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { type: Array.isArray(v) ? "array" : v === null ? "string" : typeof v === "object" ? "object" : typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string", required: false }]));
  return { input: { type: "http", method: "POST", bodyType: "json", bodyFields: legacyFields(ex.schema), required: (ex.schema && ex.schema.required) || [], example: ex.input }, output, outputExample: ex.output || null };
}

// x402 v2 PaymentRequired object (goes base64 in the PAYMENT-REQUIRED header). `v1req` is the existing v1 requirements object.
export function v2PaymentRequired(svc, v1req, origin, errorText, rich = false) {
  const ext = bazaarExtension(svc.id), ex = rich ? examplesFor(svc.id) : null;
  const caip = CDP_NETWORK_CAIP2[v1req.network] || v1req.network;
  return {
    x402Version: 2,
    error: errorText || "payment_required",
    resource: { url: origin + svc.path, description: String(svc.description || svc.name).slice(0, 500), mimeType: "application/json", iconUrl: origin + "/logo.png" },
    // rich=true (challenge only): description, resource, mimeType and the documented outputSchema ride along in the accept entry for catalogs; the payment path (rich=false) rebuilds the plain 7-field entry for the facilitator.
    accepts: [{ scheme: "exact", network: caip, amount: v1req.maxAmountRequired, asset: v1req.asset, payTo: v1req.payTo, maxTimeoutSeconds: v1req.maxTimeoutSeconds, extra: v1req.extra, ...(rich ? { resource: origin + svc.path, description: String(svc.description || svc.name).slice(0, 500), mimeType: "application/json", ...(ex ? { outputSchema: legacyOutputSchema(ex) } : {}) } : {}) }],
    ...(ext ? { extensions: { bazaar: ext } } : {}),
  };
}
// Bazaar/validator probes send an EMPTY body; paid routes normally validate input first (422). With BAZAAR_V2=1 an unpaid, body-less POST gets the 402 instead (nothing is charged either way).
export async function isEmptyProbe(req) {
  const cl = Number(req.headers.get("content-length") || 0); if (cl > 2) return false;
  try { const t = (await req.clone().text()).trim(); return t === "" || t === "{}"; } catch { return false; }
}
