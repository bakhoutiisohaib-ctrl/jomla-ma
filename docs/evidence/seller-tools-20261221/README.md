# Seller tools, 21 December 2026

The starting revision was `3fb6855`. This was a source and local preview check. All accounts, listings, images, prices and orders were synthetic. Browser requests were limited to loopback. No provider, production service, real buyer or payment was involved.

## Checks run

- Reopened the pinned V4.9 ZIP, hashed the archive and its HTML entry and rendered the supplier overview, products, AI and orders views. The hashes matched [the visual lock](../../V49_UI_LOCK.md). Private reference captures remain outside Git. The seller tools add states outside the old prototype. These checks do not certify pixel parity or physical device acceptance.
- The optimized React build succeeded. All 833 frontend tests passed in 65 suites. During development the pending product detail initially fell outside its action. It now forms part of the button, including its accessible name.
- 1,629 server tests passed in 82 suites with a disposable MongoDB 7.0.24 instance per test harness. The Google and SMS Unix IPC suites were excluded. A standalone Unix socket bind returned EPERM in this environment. No external login was accepted through this run.
- Chromium 158.0.8127.0 used 320×720, 360×800, 390×844 and 1440×1000 with Arabic, French and English. Tested both supplier modes on home, demand, bulk selection and review, plus matching leads in the standard workspace. All 108 combinations loaded with the expected direction and no detected horizontal page overflow. At 390px, the standard store summary with one unanswered request measured 137px high, down from 279px with the same seed.
- A French sourcing request for 24 XL cotton shirts matched the Arabic listing. The seller opened the live request for review. A price check for ten pieces showed 25 MAD against one other synthetic supplier at 23 MAD. Automated checks exclude a different size, material, currency, unit or unattainable minimum. This sample cannot establish accuracy on a real catalogue.
- The [Arabic price review](price-review-ar.png) shows a single synthetic listing at 390×844 before confirmation. In a separate run the browser selected and confirmed 500 synthetic listings at +5%. The readback returned 500 distinct rows at 26.25 MAD with revision 1, from 25 MAD and revision 0. Automated tests cover retry, ownership, hidden listings and drafts. No throughput claim is made.
- In the local register a count of 20 units at 12 MAD followed by a three-unit sale at 25 MAD showed 75 MAD revenue, 36 MAD in goods costs, 39 MAD gross profit and 52% gross margin under both product and named customer. Unit tests cover returns, reservations and idle inventory.

## Scope limits

Demand is measured in incoming quote requests. A local nearest-neighbor estimate uses ten trailing weeks, requires six active weeks and is withheld when rolling validation is worse than the previous-week baseline or its absolute error exceeds half the observed validation volume. Public price comparisons are limited to complete sets of at most 500 offers. The lowest comparable offer per other supplier feeds a median, excluding freight. This is an on-platform comparison. Listing names cannot prove identical quality.

The home screen ranks up to 100 loaded open sourcing requests. Other pages are ranked individually. Availability from reconciled stock, description, city and recency inform ordering. The seller chooses whether to respond. No contact is automatic. Profit rankings and dormant stock require the existing local register. The public rollout, production infrastructure, external login, paid media services, real trading pilot and device checks remain separate.
