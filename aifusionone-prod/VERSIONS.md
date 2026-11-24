# Production version labels (as of Nov 23, 2026, 11:15 PM CT)

Two release lines used the same labels, 0.12.21 through 0.12.24, on the production Worker on Nov 23, 2026:

- **Line B** (the `DEPLOY-0.12.2x.md` files in this folder) went out between 3:52 and 5:58 PM CT. Its last release was 0.12.24-B, Cloudflare version `d4abe482`. Line B stopped being live at 10:35 PM CT.
- **Line A** (the expansion rounds) went out from 10:35 PM CT and is the line that is live. At 11:13 PM CT it was `0.12.28-mainnet` (Cloudflare version `41fe5a37`).

Line B's 0.12.22–0.12.24 changes are not in line A:
- the advanced_lookup, advanced_verification and quote_preparation fulfillers
- the /pricing, /terms, /privacy and /health 301 redirects
- the HTML 404 page

Check `GET /v1/health` for the current version.
