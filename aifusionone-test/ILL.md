# Interlibrary loan API (test Worker only)

Free, keyless bibliographic helpers on https://aifusionone-test.allaihq.workers.dev. Implemented in `ill-free.js` and routed by `test-gate.js`. The staged production source tree is not modified. Nothing is submitted to any library.

## Endpoints

```
GET  /v1/ill
GET  /v1/ill/search?q=crime+and+punishment&limit=5
GET  /v1/ill/search?isbn=9780140449136
GET  /v1/ill/availability?isbn=9780140449136
POST /v1/ill/request-packet
     { "isbn": "9780140449136", "need_before": "2026-12-15", "notes": "optional" }
```

Example:

```bash
curl -sS 'https://aifusionone-test.allaihq.workers.dev/v1/ill/search?isbn=9780140449136&limit=3'
```

Matching free MCP tools on `POST /mcp`: `ill_search`, `ill_availability`, `ill_request_packet`.

## Sources and limits

| Source | Use | Key | Limits / terms |
|---|---|---|---|
| Open Library search, books, volumes/brief | Bibliographic records + borrow/read items | No | 1 req/s default; 3 req/s with User-Agent + email. Cache. Not a bulk-data backend. |
| Library of Congress loc.gov JSON API | Digitized website collections (not the full LC catalog) | No | Rate limited; loc.gov can be slow (6s timeout). No deep paging. |
| HathiTrust Bibliographic API (brief, by ISBN) | Full-view / limited-view digital items | No | Small identifier lookups only, not search or bulk. |
| Internet Archive advanced search | Lending / digital copies | No | Identify User-Agent; cache; availability changes. |
| WorldCat.org | Find-in-a-library URL only | n/a | OCLC WorldCat Search API needs a cataloging + Discovery subscription and a WSKey. Not called. Future paid/approval option. |

Results are cached in the Worker isolate (bibliographic 6 hours, availability 1 hour).

## Production rollout

Requires explicit owner approval. Do not deploy this to the `aifusionone` Worker, bind it to theaiworldnetwork.com, or turn it into a paid route without that approval.

## Production status (after owner approval)

As of 0.12.13-mainnet, the same ILL tools are live on production AI Fusion One as paid x402 routes. See `../aifusionone-prod/PRODUCTION-ILL.md`. This test Worker remains free via `test-gate.js`.
