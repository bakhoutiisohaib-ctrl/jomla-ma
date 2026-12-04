# Gate 6D.1 - current-source full regression and catalog/reference reacceptance (scoped PASS)

Runtime source 07ae6a360feeafd10acf7e58e4c344215c4eb578 on feat/v49-ui-integration. No runtime edits. Original checkout remains 3b4f13a8125d439c278afff025840e0de0632d43; original V4.9 reference SHA256 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. No package manifest/lock changes since prior Gate 6A.

## Full regression on exact same source

- Frontend 611/611, 54/54 suites, single full Jest run, console summary 107.645s, process exit 0. Backend 1054/1054, 58/58 suites, eight separate successful Jest processes, all tracked suite paths exactly once, every assertion passed; no pending/todo/runtime error suites. 1665 passing assertions across 112 suites, not one uninterrupted combined run.
- First backend all-in-one run aborted with exit 134 / V8 heap limit near 2GB after 47 reported passing suites. Those results are not counted. Repeated in isolated sequential batches; connection loss interrupted third batch. Retained validated JSON for first two completed batches (157 and 179). Third-batch resume generated 75/75 JSON but PowerShell stderr wrapper exited 1; discarded that attempt, reran with separate stdout/stderr and exact process exit check. Final six smaller batches 75,140,127,108,154,114 tests, all exit 0. No skipped suites, assertion changes, timeout relaxation or application changes. Verified complete inventory and per-suite assertion statuses from eight successful raw Jest JSON files.
- Tests used isolated MongoDB and synthetic data, original DB URI disabled, cached binary, Redis/external discovery disabled, offline cost input hash previously verified. No original DB mutation or deployment.
- Fresh strict CI production build exit 0: main.7043c9d5.js (229.04 kB gzip), main.599f009b.css (21.23 kB gzip), 173.deef7d1a.chunk.js. Portable video harness 19/19 and policy fixtures 23/23 were separately rechecked before this run; not live Linux acceptance.

## Fresh catalog/browser and original reference comparison

Actual original HTML captured locally in Chrome with external HTTP/HTTPS blocked (reference capture exit 0); actual app build served through local Express with disposable MongoDB and synthetic data. First replay failed because the old Gate 1 harness expected the obsolete card text-match badge rather than the structured search summary, and the old file-input selector. Reviewed current Gate 5 components and updated only harness expectations to the actual structured summary, verified supplier badge, exact product, quantity price and current upload dialog. Next replay returned expected HTTP 422 for the old uniform-color fixture (insufficient detail); used previously tested Gate 5 detailed synthetic image pattern rather than weakening production validation. Final fresh run exit 0: 10/10 records, direct database PASS, no runtime exceptions. Five visual geometries AR320, AR390, FR390, AR1280, EN1280; two mobile/five desktop columns, square images, ellipsis, four controls each >=44px and hit-testable, no horizontal overflow. Structured search retains taxonomy, business type, verified supplier and price 18 MAD for quantity 50; image search replaces text per current contract, retains filters and matches exact image file. Preview Escape/focus, guest-cart transfer once, A/B favorites/cart isolation, RFQ submission and cart consumption all passed. DB checks confirmed one correctly scoped RFQ, thread, initial message and notification; one A favorite, zero B favorites.

| Width | Current card height px | Original reference height px |
|---|---:|---:|
| 320 | 261.14 | 236.73 |
| 390 | 298.64 | 271.73 |
| 1280 | 359.53 | 328.92 |

These measurements reproduce the already accepted Gate 1 density geometry. Difference ~24-31px retains direct commercial actions, metadata and 44px targets. Not pixel equivalence, not a complete visual review of every page, and not owner or physical-device acceptance. Synthetic screenshot captures remain local; only sanitized counts and geometry are committed. No reference HTML or reference screenshot, raw logs, data, local profiles, credentials or lab scripts committed.

Evidence: evidence/v49-gate6d-regression-20261129/backend-summary.json and summary.json. Raw private lab evidence remains in C:/JomlaLocal/v49-gate6d-regression-batched-20261129, v49-gate6d-regression-final-20261129, v49-gate6d-visual-20261129 and v49-gate6d-visual-final-20261129.

## Disposition

Gate 6D.1 regression + catalog/reference scoped acceptance PASS. Gate 6 remains OPEN: independent live Linux systemd/cgroup video acceptance, consolidated other-page visual and cross-role owner review, physical microphone/camera/device, actual Google/SMS/mail and related operational controls, production host/TLS/backup/restore/load and historical migration remain unresolved. Google and phone are explicitly disabled, no real external registration or delivery claimed. No production authorization, no VPS/DNS/DB modification, no deployment or merge. Freeze runtime and design; only fix demonstrated blockers, preserve prior acceptance and do not waive open required gates.
