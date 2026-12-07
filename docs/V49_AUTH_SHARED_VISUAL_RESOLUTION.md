# Authentication shared visual resolution

2026-12-03. Baseline 709dcbf, verified local/remote. Reopened original ZIP; archive SHA256 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9; embedded HTML 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. Inspected reference shell, title, field, provider row, seller and role styles and font link. Kept A01-A06 intact.

Previously blocked external font delivery made raw screenshots unequal. Controlled comparison now serves original reference unchanged and adds a test-only local font stylesheet declaring existing manifest-verified Inter and IBM Plex Sans Arabic assets under original family names. All manifest assets checked against SHA256. No reference file overwritten or external network enabled. Initial harness JSON BOM error corrected before capture. 24/24 scoped baseline samples identified actual shared palette, brand weight and seller spacing differences; heading size, weight and line height already matched.

CSS-only correction: exact measured reference ink/muted/green, mark background and glyph size, brand weight, seller panel padding/gap, seller CTA color/hover. Retained compact language/header accommodation and accessible touch controls. Optimized build PASS. Fresh combined browser matrix 72/72 across six screens, four widths and three locales: all previous structural checks plus common title/intro/brand/mark/submit/seller/divider style subset and loaded locale-specific fonts passed. No horizontal overflow or header overlap in matrix. 144 captures, selected manual review. Private evidence auth-shell-final-20261203/pairs.json SHA256 54a52b16079ccb35c804d300b698712bc7524296731c364c9d083e54ec733945; build index SHA256 2c4f807a42069495c18ce6e9a87f26a48af1e046adef3a1b28c246ee5cfec5b9. Previous 94/94 functional regressions at 709dcbf remain historical evidence; no new functional test count claimed because only CSS changed.

Residual measured heights (actual minus reference), not a pixel-exact acceptance:

- login-buyer: 12 cases; card height delta 46.5625 to 85.890625 px.
- login-supplier: 12 cases; card height delta 46.5625 to 85.890625 px.
- signup-buyer: 12 cases; card height delta 1.921875 to 67.1875 px.
- signup-supplier: 12 cases; card height delta 191.453125 to 252.375 px.
- supplier-business: 12 cases; card height delta 176.359375 to 263.890625 px.
- recovery: 12 cases; card height delta 17.25 to 39.34375 px.

Height and positioning differ with approved real fields, capability notices, language and control sizing; do not arbitrarily squeeze or delete features to match simulated form height. Compact header/seller CTA sizing, copy and specific placements still differ; no blanket exception or pixel-perfect claim. This closes the measured shared-palette/font correction scope only, not full UI-LOCK.3. Remaining integrated authenticated buyer workspace and all-state coverage, physical-device review and owner acceptance of any unresolved visual deviations stay open. Do not restart unchanged correction cycles; track remaining acceptance as one integrated review. No changes to backend, auth functionality, production, DNS, VPS, credentials, dependencies or protections.
