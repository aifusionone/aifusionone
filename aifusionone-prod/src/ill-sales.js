// ILL API sales page HTML. Served on the test Worker at GET /ill.
// Pay links describe the production x402 path (theaiworldnetwork.com); no Stripe, no new prices.
export const PROD_ORIGIN = "https://theaiworldnetwork.com";
export const CONTACT_EMAIL = "https://github.com/aifusionone/aifusionone/issues";
export const OWNER_ORG = "All AI LLC";

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 512 512" role="img" aria-hidden="true"><rect width="512" height="512" rx="96" fill="#0b1b3a"/><circle cx="196" cy="176" r="84" fill="none" stroke="#2fd4c0" stroke-width="22"/><circle cx="316" cy="176" r="84" fill="none" stroke="#f5b942" stroke-width="22"/></svg>`;

export function illSalesHtml({ previewNote = false } = {}) {
  const mcp = `${PROD_ORIGIN}/mcp`;
  const packet = `${PROD_ORIGIN}/v1/ill/request-packet`;
  const discover = `${PROD_ORIGIN}/v1/ill`;
  const curl = `curl -sS -X POST ${packet} \\
  -H 'content-type: application/json' \\
  -d '{"isbn":"9780140449136","need_before":"2026-12-15"}'

# Unpaid calls return HTTP 402 with x402 payment
# requirements: $0.10 USDC on Base (100000 atomic).
# Retry the same request with an X-PAYMENT header.`;

  const preview = previewNote
    ? `<p class="preview">Preview on the test Worker. Paid calls run on ${PROD_ORIGIN.replace("https://", "")}.</p>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Find the Book. Prepare the Request. — AI Fusion One</title>
<meta name="description" content="Search multiple library collections. Build a ready-to-send interlibrary loan request packet. x402 USDC on Base, $0.10 per packet.">
<link rel="canonical" href="${PROD_ORIGIN}/ill">
<meta name="theme-color" content="#070b16">
<style>
:root{--bg:#070b16;--txt:#e7ecf6;--mut:#9aa7c2;--teal:#2fd4c0;--gold:#f5b942;--dim:#6b7a99}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--txt);font:18px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--teal)}
a:hover{text-decoration:underline}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
.wrap{max-width:720px;margin:0 auto;padding:0 22px}
header{padding:18px 0 0}
.brand{display:inline-flex;align-items:center;gap:10px;color:var(--txt);font-weight:700;text-decoration:none;letter-spacing:-.01em}
.brand svg{display:block;border-radius:8px}
.hero{padding:36px 0 28px}
h1{font-size:clamp(2rem,7.2vw,3.15rem);line-height:1.08;letter-spacing:-.04em;margin:0 0 14px;font-weight:800}
.sub{font-size:clamp(1.05rem,2.6vw,1.25rem);color:var(--mut);margin:0 0 26px;max-width:36rem}
.pay{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:16px 28px;font-size:1.15rem;font-weight:800;letter-spacing:-.01em;border-radius:12px;background:linear-gradient(135deg,var(--gold),#e8a01c);color:#1a1204;text-decoration:none;box-shadow:0 10px 28px -10px rgba(245,185,66,.55)}
.pay:hover{text-decoration:none;filter:brightness(1.05)}
.pay-meta{margin:12px 0 0;color:var(--mut);font-size:.95rem}
.pain{margin:28px 0 0;font-size:1.12rem;color:var(--txt);max-width:36rem}
.sources{padding:8px 0 0}
.sources p{margin:0 0 14px;color:var(--txt)}
.catalogs{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:8px 10px}
.catalogs li{color:var(--teal);font-weight:600}
.line{margin:22px 0 0;font-size:1.2rem;font-weight:700;letter-spacing:-.02em}
.built,.gets{padding:28px 0 0}
h2{font-size:0.82rem;letter-spacing:.14em;text-transform:uppercase;color:var(--teal);margin:0 0 10px;font-weight:700}
.built p,.gets ul{margin:0}
.gets ul{padding:0;list-style:none}
.gets li{padding:6px 0 6px 1.1em;position:relative;color:var(--txt)}
.gets li:before{content:"→";position:absolute;left:0;color:var(--gold)}
#pay{padding:40px 0 16px;scroll-margin-top:16px}
#pay h2{margin-bottom:8px}
#pay .price{font-size:1.35rem;font-weight:800;color:var(--gold);margin:0 0 8px}
#pay .lead{margin:0 0 16px;color:var(--mut)}
dl{margin:0 0 18px}
dt{color:var(--dim);font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;margin:12px 0 4px}
dd{margin:0;overflow-wrap:anywhere}
dd a{font-weight:600}
pre{margin:0;padding:0;font-size:.82rem;line-height:1.6;color:#cfe3ff;white-space:pre-wrap;overflow-wrap:anywhere;background:none;border:none}
.fine{margin:36px 0 0;padding:0;border:none;background:none;font-size:.7em;line-height:1.5;color:var(--dim);max-width:42rem}
footer{padding:28px 0 48px;color:var(--dim);font-size:.85rem}
footer a{color:var(--dim)}
footer a:hover{color:var(--txt)}
.preview{margin:8px 0 0;color:var(--dim);font-size:.8rem}
@media (max-width:640px){
  .wrap{padding:0 18px}
  .hero{padding:28px 0 20px}
  .pay{width:100%;padding:18px 20px;font-size:1.08rem}
}
</style>
</head>
<body>
<header class="wrap"><a class="brand" href="${PROD_ORIGIN}/">${LOGO_SVG} AI Fusion One</a></header>
<main class="wrap">
  <section class="hero">
    <h1>Find the Book. Prepare the Request.</h1>
    <p class="sub">Search multiple library collections. Build a ready-to-send interlibrary loan request packet.</p>
    <a class="pay" href="#pay">Pay &amp; Generate Request Packet</a>
    <p class="pay-meta">$0.10 · x402 · USDC on Base</p>
    <p class="pain">Stop jumping between catalogs to research a hard-to-find book.</p>
  </section>

  <section class="sources">
    <p>AI Fusion One's Interlibrary Loan Research API is designed to search across: Open Library, Internet Archive, HathiTrust, Library of Congress.</p>
    <ul class="catalogs" aria-label="Collections">
      <li>Open Library</li>
      <li>Internet Archive</li>
      <li>HathiTrust</li>
      <li>Library of Congress</li>
    </ul>
    <p class="line">One request. Organized results. A prepared loan-request packet.</p>
  </section>

  <section class="built">
    <h2>Built for</h2>
    <p>Libraries, researchers, academic teams, and developers building book-discovery tools.</p>
  </section>

  <section class="gets">
    <h2>What you get</h2>
    <ul>
      <li>Consolidated bibliographic search results</li>
      <li>Source links and available identifiers</li>
      <li>A structured request packet</li>
      <li>API-ready output for automated workflows</li>
    </ul>
  </section>

  <section id="pay">
    <h2>How to pay</h2>
    <p class="price">$0.10 USDC on Base</p>
    <p class="lead">The request-packet tool is paid per call with x402. There is no Stripe checkout and no API key. Call the endpoint once; the 402 response is the payment requirement. Retry with <code>X-PAYMENT</code>.</p>
    <dl>
      <dt>Endpoint</dt>
      <dd><code>POST</code> <a href="${packet}">${packet}</a></dd>
      <dt>Price</dt>
      <dd>$0.10 per call (100000 atomic USDC on Base, chain 8453)</dd>
      <dt>MCP connector</dt>
      <dd><a href="${mcp}">${mcp}</a> — tool <code>ill_request_packet</code></dd>
      <dt>Related tools</dt>
      <dd>Bibliographic search (<code>ill_search</code>, <code>POST ${PROD_ORIGIN}/v1/ill/search</code>) and digital availability (<code>ill_availability</code>, <code>POST ${PROD_ORIGIN}/v1/ill/availability</code>) are $0.05 each on the same x402 flow. Free discovery only: <a href="${discover}">GET ${discover}</a>.</dd>
    </dl>
    <pre>${curl}</pre>
  </section>

  <p class="fine">Availability, lending eligibility, and fulfillment depend on participating institutions. This service prepares research and request information; it does not guarantee a loan or submit a request on your behalf. Source coverage and API functionality are subject to verification.</p>
</main>
<footer class="wrap">
  <div>${OWNER_ORG} · <a href="${CONTACT_EMAIL}">Support</a></div>
  <div><a href="${PROD_ORIGIN}/v1/terms">Terms</a> · <a href="${PROD_ORIGIN}/v1/privacy">Privacy</a> · <a href="${PROD_ORIGIN}/">AI Fusion One</a></div>
  ${preview}
</footer>
</body>
</html>
`;
}

export function illSalesResponse({ previewNote = false, method = "GET" } = {}) {
  const html = illSalesHtml({ previewNote });
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=60",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(html, { status: 200, headers });
}

export function isIllSalesPath(path) {
  return path === "/ill";
}
