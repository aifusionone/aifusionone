# Next 5 APIs for AI Fusion One (draft for owner review)

Date: 22 November 2026, America/Chicago (UTC-6)  
Work order: WO-0005 (phase2-batch-1)  
Status: draft only. No prices were changed and nothing was published.

## Current catalog (assumptions)

AI Fusion One already sells paid, source-attributed lookups (x402 USDC on Base) across ~40 tools: entity lookup and verification, supplier matching, a wide set of public-data tools (SEC, weather, recalls, NIH, USAspending, DOI, etc.), cheap utilities, and the new interlibrary loan tools ($0.05 / $0.05 / $0.10). Several paid data tools need owner-held upstream keys (EIA, NASS, FIRMS). Sanctions screening and some EU/Nordic registries already live *inside* `basic_verification`; they are not standalone tools.

Assumptions used in the ranking:

- The immediate business goal is a first real sale, so the next APIs should have buyers who already pay for the same job, a clear “use when” sentence, and a build path that starts from keyless or already-approved sources.
- Sister-brand pull matters: ALL AI Forms customers already pay $4.99+ to file Kansas (and other) business and vehicle forms.
- Prices below are **suggested ranges for owner review only**. They are not live prices.

## Ranking (likely paying demand)

| Rank | Proposed tool | Suggested price range (owner review) | Effort | Why this rank |
|---|---|---|---|---|
| 1 | `trademark_search` | $0.25–$1.00 per clearance-style search; $0.10–$0.25 for a serial-number status check | M | Multiple vendors already sell this exact job in 2026. |
| 2 | `business_entity_lookup` | $0.10–$0.50 per lookup | M | Cross-sell into ALL AI Forms; commercial entity APIs are expensive. |
| 3 | `address_standardize` | $0.05–$0.15 per address | S–M | High-volume paid market; start keyless, upgrade later. |
| 4 | `federal_opportunities` | $0.10–$0.25 per search | M | Complements existing USAspending / NIH tools; paid GovCon APIs exist. |
| 5 | `case_docket_search` | $0.10–$0.25 per search | M | CourtListener is keyless; legal-research buyers already pay. |

---

### 1. Trademark / brand clearance search (`trademark_search`)

**Problem.** A founder, agency, or agent needs a first-pass “is this name already a mark?” report with official record links, before paying an attorney.

**Who would pay.** Naming tools, brand agencies, law-firm docketing, e-commerce sellers, ALL AI Forms customers filing a DBA or LLC name.

**Why they would pay.** Official USPTO search/status APIs now require keys and do not do confusingly-similar search. Commercial APIs already charge for that job: Goalie IP at $19 / $49 / $149 per month (5k / 30k / 150k calls) ([Goalie IP](https://www.goalieip.com/trademark-api)); WikiTrademarks at $29 / $99 / $299 per month with a clearance report costing 25 credits ([WikiTrademarks API docs, updated 22 Nov 2026](https://wikitrademarks.com/api/docs)); Markbase at $49 or $149 per month ([Markbase comparison, 2026](https://markbase.co/compare/best-uspto-trademark-api)). Attorney-grade platforms start much higher. A per-call x402 tool can undercut monthly plans for occasional agent use.

**Suggested price range (owner review).** $0.25–$1.00 per scored search; $0.10–$0.25 for a known serial/registration status check.

**Effort.** M. A keyless starting point is EUIPO TMview restricted to the US office ([write-up, Oct 2026](https://dev.to/fetchsmith/usptos-own-trademark-apis-now-all-require-a-key-the-keyless-answer-is-a-different-offices-3814)). Fuzzy ranking is extra work. Official USPTO TSDR would need an owner-approved API key later.

**Dependencies and risks.** Not legal advice and not a clearance. TMview coverage and rate limits must be verified. Do not scrape USPTO HTML. If an official key is required later, that is an owner spend/credentials decision.

**Evidence.** Paid 2026 trademark API market above; direct overlap with business-name filing.

### 2. US business entity / good-standing lookup (`business_entity_lookup`)

**Problem.** “Does this Kansas (or Delaware, etc.) entity exist, and what status does the register report?” — a question ALL AI Forms customers and procurement/KYC flows ask before filing or paying.

**Who would pay.** ALL AI Forms users, lenders, vendor onboarding, investigators, AI agents doing KYC-lite.

**Why they would pay.** OpenCorporates self-serve API plans are £2,250 / £6,600 / £12,000 per year for 500 / 2,500 / 5,000 calls a month ([OpenCorporates pricing](https://opencorporates.com/pricing/)). That is a large premium over a $0.10–$0.50 per-call tool. `basic_verification` already covers some EU/Nordic registries and GLEIF, but not US Secretaries of State.

**Suggested price range (owner review).** $0.10–$0.50 per lookup.

**Effort.** M. Start with keyless official registers where they exist (and documented ToS); add more states incrementally. Kansas first would serve the home market.

**Dependencies and risks.** Status text is register-specific; `inactive=false` is not proof of good standing ([OpenCorporates data dictionary](https://knowledge.opencorporates.com/knowledge-base/data-dictionary-companies/)). Do not use OpenCorporates as a production backend without a paid license (owner spend). Some state sites have no official API and must be skipped rather than scraped. Not a legal opinion.

**Evidence.** Commercial entity-API pricing above; sister-brand form demand.

### 3. Address standardization (`address_standardize`)

**Problem.** Forms, shipping, and KYC need a parsed, standardized US address (and optionally a deliverability flag) from messy input.

**Who would pay.** ALL AI Forms, any checkout or KYC agent, logistics tools.

**Why they would pay.** USPS Addresses API became a paid product in 2026 (about $10/month for 2,000 requests, then roughly $4.00–$4.50 per 1,000) ([address.cc summary of USPS 2026 prices](https://address.cc/usps-address-api-alternatives/)). Smarty and similar vendors charge from a few hundred dollars a year for tens of thousands of lookups ([Smarty pricing](https://www.smarty.com/pricing)). There is a clear willingness to pay per address.

**Suggested price range (owner review).** $0.05–$0.15 per address.

**Effort.** S if the first version uses the free US Census geocoder (parse + coordinates only, not USPS CASS/DPV). M if the owner later approves a USPS or Smarty key for delivery-point validation.

**Dependencies and risks.** Census is not a postal-accuracy substitute. A USPS or Smarty backend needs owner approval for spend and credentials. Store no full address longer than the existing 30-day request-log policy; never log to a third party beyond the chosen official API.

**Evidence.** USPS and Smarty 2026 price lists above.

### 4. Federal contract and grant opportunities (`federal_opportunities`)

**Problem.** A bidder or grant-seeker wants current SAM.gov contract notices and Grants.gov opportunities in one structured search (keyword, NAICS, agency, dates), not just *past awards*.

**Who would pay.** GovCon consultants, nonprofit development offices, university sponsored-research shops, AI agents that already call `usaspending_awards` and `nih_grants`.

**Why they would pay.** Official Grants.gov `search2` is free and keyless; official SAM.gov Opportunities v2 is free but **requires an API key** and daily role-based caps ([GSA Opportunities API](https://open.gsa.gov/api/get-opportunities-public-api/)). Commercial wrappers already sell the same job: GovCon API at $19 and $39 per month ([GovCon API pricing](https://govconapi.com/pricing)); samgovapi.io at $49 / $149 / $499 per month ([samgovapi.io pricing](https://samgovapi.io/pricing)); Instrumentl grant discovery from $299 per month ([comparison, Nov 2026](https://owlabee.com/compare/grants-gov-api-alternatives/)). AI Fusion One already has awards and NIH tools; opportunities are the missing “what can I bid on now?” half.

**Suggested price range (owner review).** $0.10–$0.25 per search.

**Effort.** M. Grants.gov can ship first with no key. SAM.gov needs an owner-approved public API key (credentials, possibly a SAM login). Normalize to one schema.

**Dependencies and risks.** SAM key is an owner credentials decision. Not a bid-matching or win-probability product. Attribute every row to SAM.gov or Grants.gov. Honor their rate limits and terms.

**Evidence.** Official APIs and 2026 commercial pricing above.

### 5. Court docket / case search (`case_docket_search`)

**Problem.** A researcher, journalist, or legal-ops agent needs to find a federal (and, where public, state) case, docket entries, and opinion links without a Westlaw or PACER seat for a first look.

**Who would pay.** Journalists, investigators, in-house legal ops, academic researchers, adjacent to ILL and `doi_lookup` buyers.

**Why they would pay.** PACER and commercial legal research are metered or subscription-priced. CourtListener / RECAP exposes a documented, largely keyless API for opinions and dockets, which we can wrap with the same source-attribution and “not legal advice” pattern as ILL. This is a natural second research product after the ILL launch.

**Suggested price range (owner review).** $0.10–$0.25 per search or docket pull.

**Effort.** M. CourtListener API integration and careful citation of dockets vs. opinions. PACER itself should not be called (fees, terms).

**Dependencies and risks.** Not legal advice; coverage is uneven for state courts. Respect CourtListener terms and rate limits. Do not fetch sealed or non-public documents. No PACER login without a separate owner decision (spend + credentials).

**Evidence.** Adjacent to the just-launched research/ILL product; commercial legal-research pricing is well above this range. CourtListener is the keyless source.

---

## What was deliberately not ranked in the top 5

- Standalone sanctions screening: already bundled in `basic_verification`.
- Property / parcel records: high demand, but higher legal and ToS risk.
- Shipping rate quotes: would pull AI Fusion One toward logistics marketplaces and live carrier contracts.
- Finishing stubbed catalog items (`advanced_lookup`, `advanced_verification`, `quote_preparation`): valuable, but they are completions of existing SKUs, not new APIs.

## Owner decisions needed

1. Approve, drop, or reorder any of the five (this is a spend-adjacent product decision).
2. For any approved item, confirm the suggested price range or name a price before implementation.
3. If SAM.gov, USPS, USPTO TSDR, or OpenCorporates are chosen as backends, that is a separate credentials/spend approval.

## Draft work orders (v1)

The five draft work orders are in `docs/proposals/next-5-apis.work-orders.json`. They are drafts for owner approval only and have not been opened in workorders-dev as implementation work.
