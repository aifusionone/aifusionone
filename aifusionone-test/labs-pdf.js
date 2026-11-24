// api_to_pdf for aifusionone-test. CPU only: a small hand-written PDF 1.4 writer using the
// 14 standard fonts (no embedded fonts, no third-party service, no remote fetching).
// DEV/TEST ONLY until the owner approves a production deploy and a price.

const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
export const PDF_LIMITS = { max_input_bytes: 200000, max_pages: 50, max_lines: 4000, max_depth: 8 };
const PAGE = { letter: [612, 792], a4: [595.28, 841.89] };
const MARGIN = 54;

function charWidth(code, font) {
  if (font === "F3") return 600;
  const w = code >= 32 && code <= 126 ? HELV[code - 32] : 556;
  return font === "F2" ? w * 1.06 : w;
}
function toWinAnsi(s) {
  const map = { "\u2022": "\x95", "\u2013": "\x96", "\u2014": "\x97", "\u2018": "\x91", "\u2019": "\x92", "\u201c": "\x93", "\u201d": "\x94", "\u20ac": "\x80", "\u2026": "\x85", "\u2122": "\x99" };
  let out = "";
  for (const ch of String(s)) {
    if (map[ch]) out += map[ch];
    else { const c = ch.codePointAt(0); out += c === 9 ? "    " : c < 32 ? "" : c <= 255 ? ch : "?"; }
  }
  return out;
}
function textWidth(s, font, size) { let w = 0; for (let i = 0; i < s.length; i++) w += charWidth(s.charCodeAt(i), font); return (w * size) / 1000; }
function esc(s) { return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)"); }

function wrap(text, font, size, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    if (para === "") { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (word === "") continue;
      const cand = line + word;
      if (textWidth(cand, font, size) <= maxW) { line = cand; continue; }
      if (line.trim()) out.push(line.replace(/\s+$/, ""));
      let w = word.replace(/^\s+/, "");
      while (textWidth(w, font, size) > maxW && w.length > 1) { // hard-break very long tokens
        let n = w.length;
        while (n > 1 && textWidth(w.slice(0, n), font, size) > maxW) n--;
        out.push(w.slice(0, n)); w = w.slice(n);
      }
      line = w;
    }
    out.push(line.replace(/\s+$/, ""));
  }
  return out;
}

// blocks: [{ text, style: "h1"|"h2"|"h3"|"p"|"mono"|"li", indent }]
export function renderPdf(blocks, { title = "Document", paper = "letter", footerNote = "" } = {}) {
  const [W, H] = PAGE[paper] || PAGE.letter;
  const styles = { h1: ["F2", 18, 10], h2: ["F2", 14, 8], h3: ["F2", 12, 6], p: ["F1", 10.5, 4], li: ["F1", 10.5, 2], mono: ["F3", 9, 1] };
  const pages = [[]];
  let y = H - MARGIN;
  let lines = 0;
  const push = (font, size, x, s) => { pages[pages.length - 1].push({ font, size, x, y, s }); };
  for (const b of blocks) {
    const [font, size, after] = styles[b.style] || styles.p;
    const indent = Math.min(8, b.indent || 0) * 14;
    const prefix = b.style === "li" ? "\x95 " : "";
    const maxW = W - 2 * MARGIN - indent - (prefix ? 10 : 0);
    const wrapped = wrap(toWinAnsi(b.text), font, size, maxW);
    wrapped.forEach((ln, i) => {
      const lead = size * 1.3;
      if (y - lead < MARGIN + 18) {
        if (pages.length >= PDF_LIMITS.max_pages) throw Object.assign(new Error("document exceeds " + PDF_LIMITS.max_pages + " pages"), { code: "too_many_pages" });
        pages.push([]); y = H - MARGIN;
      }
      y -= lead;
      if (++lines > PDF_LIMITS.max_lines) throw Object.assign(new Error("document exceeds " + PDF_LIMITS.max_lines + " lines"), { code: "too_many_lines" });
      push(font, size, MARGIN + indent + (prefix && i > 0 ? 10 : 0), (i === 0 ? prefix : "") + ln);
    });
    y -= after;
  }
  const n = pages.length;
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const f3 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  const kids = [];
  pages.forEach((items, idx) => {
    let cs = "BT\n";
    for (const it of items) cs += `/${it.font} ${it.size} Tf 1 0 0 1 ${it.x.toFixed(2)} ${it.y.toFixed(2)} Tm (${esc(it.s)}) Tj\n`;
    const foot = toWinAnsi(`${footerNote ? footerNote + "  \x95  " : ""}Page ${idx + 1} of ${n}`);
    cs += `/F1 8 Tf 1 0 0 1 ${MARGIN} ${(MARGIN - 20).toFixed(2)} Tm (${esc(foot)}) Tj\nET\n`;
    const content = add(`<< /Length ${cs.length} >>\nstream\n${cs}endstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${content} 0 R >>`));
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${n} >>`;
  const info = add(`<< /Title (${esc(toWinAnsi(title).slice(0, 200))}) /Producer (AI Fusion One api_to_pdf) >>`);
  let pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return { bytes, pages: n };
}

function scalar(v) {
  if (v === null) return "null";
  if (typeof v === "string") return v;
  return String(v);
}
export function jsonToBlocks(value, depth = 0, key = null, out = []) {
  if (depth > PDF_LIMITS.max_depth) { out.push({ style: "p", text: (key ? key + ": " : "") + "[nested too deep]", indent: depth }); return out; }
  if (value === null || typeof value !== "object") { out.push({ style: "p", text: (key != null ? key + ": " : "") + scalar(value), indent: depth }); return out; }
  if (Array.isArray(value)) {
    if (key != null) out.push({ style: depth === 0 ? "h2" : "h3", text: `${key} (${value.length})`, indent: depth });
    value.forEach((item, i) => {
      if (item !== null && typeof item === "object" && !Array.isArray(item)) {
        const flat = Object.entries(item);
        if (flat.every(([, v]) => v === null || typeof v !== "object")) { out.push({ style: "li", text: flat.map(([k, v]) => `${k}: ${scalar(v)}`).join("   |   "), indent: depth }); return; }
        out.push({ style: "h3", text: `#${i + 1}`, indent: depth });
        jsonToBlocks(item, depth + 1, null, out);
      } else if (Array.isArray(item)) jsonToBlocks(item, depth + 1, `#${i + 1}`, out);
      else out.push({ style: "li", text: scalar(item), indent: depth });
    });
    return out;
  }
  if (key != null) out.push({ style: depth === 0 ? "h2" : "h3", text: key, indent: depth });
  for (const [k, v] of Object.entries(value)) jsonToBlocks(v, key != null ? depth + 1 : depth, k, out);
  return out;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "\u00a9", reg: "\u00ae", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", bull: "\u2022", euro: "\u20ac", pound: "\u00a3" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const c = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ""; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
// Converts HTML to text blocks. Scripts, styles, iframes, and remote resources are dropped; nothing is fetched.
export function htmlToBlocks(html) {
  let s = String(html).replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|iframe|object|embed|svg|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|embed|link|meta|img|video|audio|source)\b[^>]*>/gi, "");
  const blocks = [];
  const re = /<(h1|h2|h3|h4|h5|h6|p|li|pre|div|tr|br|hr|blockquote|section|article|header|footer|table|ul|ol)\b[^>]*>|<\/(h1|h2|h3|h4|h5|h6|p|li|pre|div|tr|blockquote|table|ul|ol)\s*>/gi;
  let style = "p", last = 0, m, inPre = false;
  const flush = (txt) => {
    let t = txt.replace(/<\/?(td|th)\b[^>]*>/gi, (x) => (x[1] === "/" ? "" : "  |  ")).replace(/<[^>]+>/g, "");
    t = decode(t);
    if (!inPre) t = t.replace(/\s+/g, " ").trim().replace(/^\|\s*/, "");
    if (t.trim()) blocks.push({ style: inPre ? "mono" : style, text: t.replace(/\r/g, "") });
  };
  while ((m = re.exec(s))) {
    flush(s.slice(last, m.index));
    last = re.lastIndex;
    const open = m[1] && m[1].toLowerCase(), close = m[2] && m[2].toLowerCase();
    if (open) {
      if (open === "pre") inPre = true;
      style = open === "h1" ? "h1" : open === "h2" ? "h2" : /^h[3-6]$/.test(open) ? "h3" : open === "li" ? "li" : "p";
    } else {
      if (close === "pre") inPre = false;
      style = "p";
    }
  }
  flush(s.slice(last));
  return blocks;
}

function b64(bytes) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
async function sha256hex(bytes) { const d = await crypto.subtle.digest("SHA-256", bytes); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); }

export function pdfError(code, message, status = 400) { return { error: { code, message, status } }; }

// args: { title?, html?, json?, paper?: "letter"|"a4", filename? }
export async function apiToPdf(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return pdfError("invalid_parameter", "body must be a JSON object");
  const hasHtml = args.html !== undefined, hasJson = args.json !== undefined;
  if (hasHtml === hasJson) return pdfError("invalid_parameter", "provide exactly one of `html` (string) or `json` (object/array)");
  if (hasHtml && typeof args.html !== "string") return pdfError("invalid_parameter", "`html` must be a string");
  if (hasJson && (args.json === null || typeof args.json !== "object")) return pdfError("invalid_parameter", "`json` must be an object or array");
  if (args.title !== undefined && typeof args.title !== "string") return pdfError("invalid_parameter", "`title` must be a string");
  const paper = args.paper === undefined ? "letter" : String(args.paper).toLowerCase();
  if (!PAGE[paper]) return pdfError("invalid_parameter", "`paper` must be letter or a4");
  const size = hasHtml ? args.html.length : JSON.stringify(args.json).length;
  if (size > PDF_LIMITS.max_input_bytes) return pdfError("input_too_large", `input exceeds ${PDF_LIMITS.max_input_bytes} bytes`, 413);
  const title = (args.title || "").trim() || (hasHtml ? "HTML document" : "JSON report");
  const body = hasHtml ? htmlToBlocks(args.html) : jsonToBlocks(args.json);
  if (!body.length) return pdfError("empty_document", "no printable text after removing tags and scripts");
  let out;
  try { out = renderPdf([{ style: "h1", text: title }, ...body], { title, paper, footerNote: "Generated by AI Fusion One api_to_pdf" }); }
  catch (e) { return pdfError(e.code || "render_failed", e.message, 422); }
  const filename = (typeof args.filename === "string" && /^[\w .-]{1,80}$/.test(args.filename) ? args.filename : title.replace(/[^\w.-]+/g, "-").slice(0, 60) || "document").replace(/(\.pdf)?$/i, ".pdf");
  return { bytes: out.bytes, pages: out.pages, filename, sha256: await sha256hex(out.bytes), base64: () => b64(out.bytes) };
}
