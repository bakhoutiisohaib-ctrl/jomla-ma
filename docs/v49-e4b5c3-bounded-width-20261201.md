# E4B.5C.3 — bounded GIS width CSP candidate — 2026-12-01

**PASS scoped Windows browser/strict CSP candidate qualification.** Baseline e2bafdad89701f1719a7b95d0be15a59e3260954. This is not production CSP or release acceptance.

Built an isolated archive of the baseline with only ExternalAuthPanel width selection changed to the largest fitting value in [320,304,240,200] (existing zero-width fallback now resolves to 240; known positive widths below 200 refuse). Existing official Google button configuration, nonce, callbacks and authentication fences unchanged. CI strict build passed; main.d49efe85.js, unchanged CSS main.8ac26b65.css (same SHA256). Two narrow viewport button sizes visually differ; no CSS or overall layout change. Owner review remains E5.

First live run under unchanged old CSP failed 3/8 positive cases (240 and 200 width-generated attributes), while 48/48 negative controls blocked. Manually reviewed exact observed Chrome hashes linked to the two width samples; added only those two SHA256 style-src-attr entries to the disposable candidate. No automatic learning, no broad inline/eval/script permission or new host. This is a limited allowlist extension, not a guarantee against future provider changes.

Two final independent fresh-profile runs, 8/8 each, 48/48 intended negative blocks each, zero unexpected provider CSP/runtime errors and no completion requests; second run used 16-file pinned build guard (11/11). Actual Google GIS HTTP 200 and button geometry verified, cancel and email fallback verified. Existing auth regression 15/15, new width-boundary tests 14/14. No real login in this scope.

| Locale | Viewport width | Target | Official iframe | Final |
|---|---:|---:|---:|---|
| en | 1280 | 358 | 340 | PASS |
| ar | 390 | 304 | 324 | PASS |
| fr | 390 | 304 | 324 | PASS |
| ar | 360 | 274 | 260 | PASS |
| fr | 414 | 328 | 340 | PASS |
| en | 768 | 358 | 340 | PASS |
| ar | 320 | 234 | 228 | PASS |
| fr | 375 | 289 | 260 | PASS |

Source blobs panel 1a70971800fd042a15ff3692a0fbb65e9b6481c2, tests c86e24fd6eeb0e520a64b62cac708dacfcdc4af6. The candidate build was kept as local test evidence outside Git; disposable HTTPS runtime and profiles removed. Evidence scripts are not installed or wired to production. Prior drift evidence remains intact.

Next E4B.5D security review: verify policy lifecycle, whole SPA compatibility, exact provider allowlist and operational release requirements; future GIS drift must block promotion and require fresh review, not automatically expand CSP. E5 owner full V4.9 link/login remains open. No VPS/DNS, production auth activation, package upgrade or database change.
