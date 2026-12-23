// voicemail_digest and receipt_parse for aifusionone-test. DEV/TEST ONLY.
// Uses only the Cloudflare Workers AI binding (env.AI) on the All AI account. No other vendor,
// no API keys, no mailbox/carrier/bank access, no calls placed, and nothing is stored after the request.

export const AI_LIMITS = { max_bytes: 8 * 1024 * 1024, fetch_timeout_ms: 15000, default_max_seconds: 180, hard_max_seconds: 300 };
export const MODELS = {
  asr: "@cf/openai/whisper-large-v3-turbo",
  asr_fallback: "@cf/openai/whisper",
  vision: "@cf/meta/llama-4-scout-17b-16e-instruct",
  vision_fallback: "@cf/llava-hf/llava-1.5-7b-hf",
};
export const VOICEMAIL_RESTRICTIONS = [
  "Recording-consent laws vary by place (some require every party's consent). The caller must have the right and any required consent to process this audio.",
  "This service does not place calls, access a phone carrier or voicemail mailbox, send replies, or store the audio after the request.",
  "Machine transcription can be wrong; this is not a legal or certified transcript.",
];
export const RECEIPT_RESTRICTIONS = [
  "Values are read from the document only. Anything that cannot be read is null and listed in missing_information; nothing is estimated or invented.",
  "This service does not log in to banks, card issuers, or email, and does not store the file after the request.",
  "Not tax, accounting, or legal advice. Verify totals before relying on them.",
];

export function err(code, message, status = 400, extra = {}) { return { error: { code, message, status, ...extra } }; }

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.localdomain|.*\.internal|metadata\.google\.internal)$/i;
export function checkHttpsUrl(raw, field) {
  if (typeof raw !== "string" || !raw.trim()) return err("invalid_parameter", `\`${field}\` is required (https URL)`);
  let u;
  try { u = new URL(raw.trim()); } catch { return err("invalid_parameter", `\`${field}\` is not a valid URL`); }
  if (u.protocol !== "https:") return err("invalid_parameter", `\`${field}\` must use https`);
  if (u.username || u.password) return err("invalid_parameter", `\`${field}\` must not contain credentials`);
  const h = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (PRIVATE_HOST.test(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) return err("invalid_parameter", `\`${field}\` must be a public hostname (no IP literals or local hosts)`);
  return { url: u };
}

export async function fetchLimited(fetchFn, url, { maxBytes = AI_LIMITS.max_bytes, timeoutMs = AI_LIMITS.fetch_timeout_ms } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res;
    try { res = await fetchFn(url, { method: "GET", redirect: "follow", signal: ctrl.signal, headers: { accept: "*/*", "user-agent": "AIFusionOne-test/labs (+https://aifusionone-test.allaihq.workers.dev)" } }); }
    catch (e) { return err(e && e.name === "AbortError" ? "fetch_timeout" : "fetch_failed", e && e.name === "AbortError" ? "timed out fetching the file" : "could not fetch the file", 502); }
    if (res.url) {
      const redirCheck = checkHttpsUrl(String(res.url), "url");
      if (redirCheck.error) return err("invalid_parameter", "file URL redirected to a disallowed location");
    }
    if (!res.ok) return err("fetch_failed", `file URL returned HTTP ${res.status}`, 502, { upstream_status: res.status });
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) return err("file_too_large", `file is larger than ${maxBytes} bytes`, 413);
    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (!reader) { const b = new Uint8Array(await res.arrayBuffer()); return b.length > maxBytes ? err("file_too_large", `file is larger than ${maxBytes} bytes`, 413) : { bytes: b, contentType: res.headers.get("content-type") || "" }; }
    const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { try { await reader.cancel(); } catch {} return err("file_too_large", `file is larger than ${maxBytes} bytes`, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total); let o = 0; for (const c of chunks) { bytes.set(c, o); o += c.length; }
    if (!total) return err("empty_file", "file is empty", 422);
    return { bytes, contentType: res.headers.get("content-type") || "" };
  } finally { clearTimeout(timer); }
}

const asc = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
export function sniff(b) {
  if (b.length >= 12 && asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "WAVE") return { kind: "audio", type: "wav" };
  if (b.length >= 3 && asc(b, 0, 3) === "ID3") return { kind: "audio", type: "mp3" };
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return { kind: "audio", type: "mp3" };
  if (b.length >= 4 && asc(b, 0, 4) === "OggS") return { kind: "audio", type: "ogg" };
  if (b.length >= 4 && asc(b, 0, 4) === "fLaC") return { kind: "audio", type: "flac" };
  if (b.length >= 12 && asc(b, 4, 4) === "ftyp") return { kind: "audio", type: "m4a" };
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: "audio", type: "webm" };
  if (b.length >= 5 && asc(b, 0, 5) === "%PDF-") return { kind: "pdf", type: "pdf" };
  if (b.length >= 8 && b[0] === 0x89 && asc(b, 1, 3) === "PNG") return { kind: "image", type: "png", mime: "image/png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", type: "jpeg", mime: "image/jpeg" };
  if (b.length >= 6 && asc(b, 0, 4) === "GIF8") return { kind: "image", type: "gif", mime: "image/gif" };
  if (b.length >= 12 && asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "WEBP") return { kind: "image", type: "webp", mime: "image/webp" };
  return { kind: "unknown", type: null };
}
export function wavDurationSeconds(b) {
  if (sniff(b).type !== "wav") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 12, byteRate = 0;
  while (o + 8 <= b.length) {
    const id = asc(b, o, 4), size = dv.getUint32(o + 4, true);
    if (id === "fmt ") byteRate = dv.getUint32(o + 16, true);
    if (id === "data") return byteRate ? size / byteRate : null;
    o += 8 + size + (size & 1);
  }
  return null;
}
function b64(bytes) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
async function sha256hex(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); }

// ---------- voicemail: extractive summary and action items (no second model, nothing invented) ----------
export function splitSentences(text) {
  return String(text || "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/).map((s) => s.trim()).filter(Boolean);
}
const ACTION_RE = /\b(please|call (me|us)? ?back|give (me|us) a (call|ring)|return (my|this) call|can you|could you|would you|need (you )?to|make sure|don'?t forget|remember to|let (me|us) know|get back to|text me|email me|send (me|us)|confirm|reply|reach (me|us)|stop by|pick up|bring)\b/i;
const DAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tonight|tomorrow|this (?:morning|afternoon|evening|week)|next week|end of (?:the )?day|eod)";
const TIME = "(?:\\d{1,2}(?::\\d{2})?\\s?(?:a\\.?m\\.?|p\\.?m\\.?)|noon|midnight)";
const DUE_RE = new RegExp(`\\b(?:(?:by|before|until|on|at|after)\\s+)?(?:${DAY}(?:\\s+(?:at|by|before)\\s+${TIME})?|${TIME}(?:\\s+(?:on\\s+)?${DAY})?)`, "i");
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b|\b\d{3}[\s.-]\d{4}\b/g;
export function extractDigest(transcript) {
  const sents = splitSentences(transcript);
  const action_items = [];
  for (const s of sents) {
    if (!ACTION_RE.test(s)) continue;
    const due = DUE_RE.exec(s);
    action_items.push({ text: s, due_hint: due ? due[0].trim() : null, assignee_hint: /\b(you|your)\b/i.test(s) || /^(please|call|send|confirm|reply|let)\b/i.test(s) ? "recipient" : null });
  }
  const caller = /\b(?:this is|it'?s|my name is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)(?:\s+(?:from|with|at)\s+([A-Z][\w&'-]*(?:\s+[A-Z][\w&'-]*){0,3}))?/.exec(transcript || "");
  const callback_numbers = [...new Set((String(transcript || "").match(PHONE_RE) || []).map((p) => p.trim()))];
  const purpose = sents.find((s) => /\b(calling|call) (about|regarding|to|because)|\bregarding\b|\babout (the|your)\b/i.test(s));
  const picked = [];
  if (sents[0]) picked.push(sents[0]);
  if (purpose && !picked.includes(purpose)) picked.push(purpose);
  if (action_items[0] && !picked.includes(action_items[0].text)) picked.push(action_items[0].text);
  let summary = picked.join(" ");
  if (summary.length > 400) summary = summary.slice(0, 397).replace(/\s+\S*$/, "") + "...";
  return {
    summary: summary || null,
    action_items,
    caller_hint: caller ? { name: caller[1], organization: caller[2] || null } : null,
    callback_numbers,
    summary_method: "extractive (sentences copied from the transcript; no generated text)",
  };
}

async function runAsr(env, bytes, language) {
  const tries = [
    [MODELS.asr, { audio: b64(bytes), task: "transcribe", ...(language ? { language } : {}), vad_filter: true }],
    [MODELS.asr_fallback, { audio: [...bytes] }],
  ];
  let lastErr;
  for (const [model, input] of tries) {
    try { const out = await env.AI.run(model, input); if (out && typeof out.text === "string") return { model, out }; lastErr = new Error("no text"); }
    catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("speech-to-text failed");
}

export async function voicemailDigest(args, { env, fetchFn, requestId }) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return err("invalid_parameter", "body must be a JSON object");
  const u = checkHttpsUrl(args.audio_url, "audio_url"); if (u.error) return u;
  if (args.language !== undefined && (typeof args.language !== "string" || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(args.language))) return err("invalid_parameter", "`language` must be a BCP-47 tag like en or es-MX");
  let maxSec = AI_LIMITS.default_max_seconds;
  if (args.max_seconds !== undefined) {
    if (typeof args.max_seconds !== "number" || !(args.max_seconds > 0)) return err("invalid_parameter", "`max_seconds` must be a positive number");
    maxSec = Math.min(args.max_seconds, AI_LIMITS.hard_max_seconds);
  }
  if (!env || !env.AI || typeof env.AI.run !== "function") return err("service_not_configured", "Workers AI binding is not configured on this Worker", 503);
  const got = await fetchLimited(fetchFn, u.url.toString()); if (got.error) return got;
  const kind = sniff(got.bytes);
  if (kind.kind !== "audio") return err("unsupported_file_type", "audio_url did not return wav, mp3, m4a, ogg, flac, or webm audio", 415, { detected: kind.type });
  const wavSec = wavDurationSeconds(got.bytes);
  if (wavSec != null && wavSec > maxSec) return err("audio_too_long", `audio is ${wavSec.toFixed(1)}s; max is ${maxSec}s`, 413);
  const lang = args.language ? args.language.split("-")[0].toLowerCase() : undefined;
  let asr;
  try { asr = await runAsr(env, got.bytes, lang); }
  catch { return err("transcription_failed", "speech-to-text did not return a transcript", 502); }
  const o = asr.out;
  const info = o.transcription_info || {};
  const segs = Array.isArray(o.segments) ? o.segments : [];
  const words = Array.isArray(o.words) ? o.words : [];
  const duration = Number(info.duration) || (segs.length ? Number(segs[segs.length - 1].end) : 0) || (words.length ? Number(words[words.length - 1].end) : 0) || wavSec || null;
  if (duration && duration > maxSec + 1) return err("audio_too_long", `audio is about ${duration.toFixed(1)}s; max is ${maxSec}s`, 413);
  const lp = segs.map((s) => Number(s.avg_logprob)).filter(Number.isFinite);
  const confidence = lp.length ? Math.round(Math.min(1, Math.exp(lp.reduce((a, b) => a + b, 0) / lp.length)) * 100) / 100 : null;
  const transcript = String(o.text || "").trim();
  const d = extractDigest(transcript);
  return {
    service_id: "voicemail_digest",
    request_id: requestId,
    transcript,
    segments: segs.slice(0, 200).map((s) => ({ start: s.start, end: s.end, text: String(s.text || "").trim() })),
    summary: d.summary,
    action_items: d.action_items,
    caller_hint: d.caller_hint,
    callback_numbers: d.callback_numbers,
    duration_seconds: duration ? Math.round(duration * 10) / 10 : null,
    language_detected: info.language || lang || null,
    confidence,
    audio: { format: kind.type, bytes: got.bytes.length, url_sha256: await sha256hex(u.url.toString()), stored: false },
    model: asr.model,
    summary_method: d.summary_method,
    sources: [{ id: "workers_ai", name: "Cloudflare Workers AI", model: asr.model }],
    restrictions: VOICEMAIL_RESTRICTIONS,
    environment: "test",
    pricing: "free on aifusionone-test; production price not set (owner review)",
  };
}

// ---------- receipts ----------
const AMT = "[-]?\\(?(?:[$\\u20ac\\u00a3]\\s?)?\\d{1,3}(?:[,\\s]\\d{3})*(?:[.,]\\d{2})\\)?|[-]?(?:[$\\u20ac\\u00a3]\\s?)?\\d+[.,]\\d{2}";
const AMT_RE = new RegExp(AMT, "g");
function parseAmount(s) {
  if (!s) return null;
  let t = s.replace(/[$\u20ac\u00a3\s()]/g, "");
  if (/,\d{2}$/.test(t) && !/\.\d{2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  t = t.replace(/,/g, "");
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
function lastAmount(line) { const m = line.match(AMT_RE); return m ? parseAmount(m[m.length - 1]) : null; }
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
function iso(y, m, d) { if (y < 100) y += 2000; if (m < 1 || m > 12 || d < 1 || d > 31) return null; return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; }
export function findDate(text) {
  let m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text); if (m) return iso(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(text); if (m) return +m[1] > 12 ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(text); if (m) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/i.exec(text); if (m) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}
function findCurrency(text) {
  const code = /\b(USD|EUR|GBP|CAD|AUD|MXN|JPY|CHF|INR)\b/.exec(text); if (code) return code[1];
  if (/\u20ac/.test(text)) return "EUR"; if (/\u00a3/.test(text)) return "GBP"; if (/\$/.test(text)) return "USD";
  return null;
}
const SKIP = /\b(sub-?total|total|tax|vat|gst|hst|pst|tip|gratuity|change|cash|card|visa|mastercard|amex|discover|debit|credit|balance|amount due|tender|paid|payment|auth|approval|ref)\b/i;
export function parseReceiptText(raw) {
  const text = String(raw || "").replace(/\r/g, "").replace(/[*_`#|]+/g, " ");
  const lines = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const missing = [];
  let merchant = null;
  for (const l of lines.slice(0, 6)) {
    if (l.replace(/[^\d]/g, "").length > l.length / 2) continue;
    if (/^(receipt|invoice|order|date|tel|phone|www\.|http)/i.test(l) || findDate(l) || AMT_RE.test(l)) { AMT_RE.lastIndex = 0; continue; }
    AMT_RE.lastIndex = 0;
    if (/[A-Za-z]{3,}/.test(l)) { merchant = l.replace(/^merchant:\s*/i, ""); break; }
  }
  let subtotal = null, tax = null, total = null, tip = null, subIdx = -1;
  lines.forEach((l, i) => {
    const amt = lastAmount(l);
    if (amt == null) return;
    if (/\bsub-?\s?total\b/i.test(l)) { subtotal = amt; if (subIdx < 0) subIdx = i; }
    else if (/\b(tax|vat|gst|hst|pst)\b/i.test(l)) tax = (tax || 0) + amt;
    else if (/\b(tip|gratuity)\b/i.test(l)) tip = amt;
    else if (/\b(grand total|total|amount due|balance due)\b/i.test(l) && !/\b(items?|qty|savings|discount)\b/i.test(l)) { if (total == null || /grand/i.test(l)) total = amt; }
  });
  if (tax != null) tax = Math.round(tax * 100) / 100;
  const items = [];
  const end = subIdx >= 0 ? subIdx : lines.findIndex((l) => /\btotal\b/i.test(l));
  lines.slice(0, end >= 0 ? end : lines.length).forEach((l) => {
    if (SKIP.test(l) || findDate(l)) return;
    const m = l.match(AMT_RE); if (!m) return;
    const amount = parseAmount(m[m.length - 1]);
    let desc = l.slice(0, l.lastIndexOf(m[m.length - 1])).trim();
    let qty = null;
    const q = /^(\d+(?:\.\d+)?)\s*(?:x|@|\u00d7)\s*/i.exec(desc); if (q) { qty = Number(q[1]); desc = desc.slice(q[0].length); }
    desc = desc.replace(/[\s.:-]+$/, "");
    if (!desc || !/[A-Za-z]/.test(desc)) return;
    items.push({ description: desc, quantity: qty, amount });
  });
  const date = findDate(text), currency = findCurrency(text);
  for (const [k, v] of Object.entries({ merchant, date, currency, subtotal, tax, total })) if (v == null) missing.push(k);
  if (!items.length) missing.push("line_items");
  const sum = Math.round(items.reduce((a, b) => a + (b.amount || 0), 0) * 100) / 100;
  const checks = {
    line_items_sum: items.length ? sum : null,
    line_items_match_subtotal: subtotal != null && items.length ? Math.abs(sum - subtotal) < 0.015 : null,
    subtotal_plus_tax_matches_total: subtotal != null && total != null ? Math.abs(subtotal + (tax || 0) + (tip || 0) - total) < 0.015 : null,
  };
  const found = 6 - missing.filter((m) => m !== "line_items").length;
  let confidence = found / 6 * 0.7 + (checks.subtotal_plus_tax_matches_total ? 0.15 : 0) + (checks.line_items_match_subtotal ? 0.15 : 0);
  confidence = Math.round(confidence * 100) / 100;
  return { merchant, date, currency, subtotal, tax, tip, total, line_items: items, checks, confidence, missing_information: missing };
}

function cleanMarkdown(md) {
  let t = String(md || "");
  const i = t.indexOf("## Contents");
  if (i >= 0) t = t.slice(i + "## Contents".length);
  return t.split("\n").filter((l) => !/^#{1,6}\s*(page \d+|contents|metadata)\b/i.test(l.trim())).join("\n").replace(/Page \d+ of \d+\s*$/gm, "");
}
function errText(e) { return String((e && e.message) || e || "error").replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]").slice(0, 200); }

async function visionTranscribe(env, bytes, mime) {
  const prompt = "Transcribe every line of text on this receipt exactly as printed, one line per output line, keeping prices on the same line as their item. Output only the transcription. If text is unreadable, write [unreadable]. Do not add, guess, or calculate anything.";
  const errors = [];
  try {
    const out = await env.AI.run(MODELS.vision, { messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: `data:${mime};base64,${b64(bytes)}` } }] }], max_tokens: 800, temperature: 0 });
    const t = out && (out.response || (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content));
    if (typeof t === "string" && t.trim()) return { model: MODELS.vision, text: t };
    errors.push(MODELS.vision + ": no text");
  } catch (e) { errors.push(MODELS.vision + ": " + errText(e)); }
  try {
    const out = await env.AI.run(MODELS.vision_fallback, { image: [...bytes], prompt, max_tokens: 600 });
    const t = out && (out.description || out.response);
    if (typeof t === "string" && t.trim()) return { model: MODELS.vision_fallback, text: t };
    errors.push(MODELS.vision_fallback + ": no text");
  } catch (e) { errors.push(MODELS.vision_fallback + ": " + errText(e)); }
  throw Object.assign(new Error("vision model returned no text"), { details: errors });
}

export async function receiptParse(args, { env, fetchFn, requestId }) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return err("invalid_parameter", "body must be a JSON object");
  const u = checkHttpsUrl(args.file_url, "file_url"); if (u.error) return u;
  if (!env || !env.AI || typeof env.AI.run !== "function") return err("service_not_configured", "Workers AI binding is not configured on this Worker", 503);
  const got = await fetchLimited(fetchFn, u.url.toString()); if (got.error) return got;
  const kind = sniff(got.bytes);
  let text, model, method;
  try {
    if (kind.kind === "pdf") {
      if (typeof env.AI.toMarkdown !== "function") return err("service_not_configured", "Workers AI toMarkdown is not available on this Worker", 503);
      const r = await env.AI.toMarkdown([{ name: "receipt.pdf", blob: new Blob([got.bytes], { type: "application/pdf" }) }]);
      const first = Array.isArray(r) ? r[0] : r;
      if (!first || first.format === "error" || typeof first.data !== "string") throw new Error("pdf conversion failed");
      text = cleanMarkdown(first.data); model = "workers-ai toMarkdown (pdf text layer)"; method = "pdf_text";
    } else if (kind.kind === "image") {
      const v = await visionTranscribe(env, got.bytes, kind.mime); text = v.text; model = v.model; method = "vision_ocr";
    } else return err("unsupported_file_type", "file_url did not return a PNG, JPEG, GIF, WEBP image or a PDF", 415, { detected: kind.type });
  } catch (e) { return err("extraction_failed", "could not read text from the file", 502, { details: e.details || [errText(e)] }); }
  const parsed = parseReceiptText(text);
  return {
    service_id: "receipt_parse",
    request_id: requestId,
    ...parsed,
    file: { type: kind.type, bytes: got.bytes.length, url_sha256: await sha256hex(u.url.toString()), stored: false },
    extraction: { method, model, text_chars: text.length, text_preview: text.slice(0, 600) },
    sources: [{ id: "workers_ai", name: "Cloudflare Workers AI", model }],
    restrictions: RECEIPT_RESTRICTIONS,
    environment: "test",
    pricing: "free on aifusionone-test; production price not set (owner review)",
  };
}
