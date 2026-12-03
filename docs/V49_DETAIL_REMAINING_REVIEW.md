# V4.9 I01/I02 remaining acceptance review

2026-12-03. Original ZIP and index hashes verified at start and before final refinement. H01-H04 remain scoped to home.

Implemented: compact quick preview with visible price context, MOQ and two primary actions; explicit disclosure for real additional information and actions. Fullscreen close/compare/share, real cart CTA, accessible zoom, actual photo count, protected media and focus behavior retained. Compact supplier links, quantity estimate and full-width specifications followed by real description.

Final optimized build SHA256 DFFECBEB6207B07F910FAB5F2C826E0534AC8E17DB662F8EA6B7F1CE5AFE5B7C. Final 194/194 tests in 15 suites, including new preview disclosure and fullscreen cart tests. Intermediate 192/193 favorites timeout; isolated 9/9; final clean run. Existing React act warnings. Two 48-pair matrices and 24-pair specification/recommendation matrix: 240 screenshots, 144 on final build. 18/18 final browser checks, zero JS exceptions or document overflow. Later locale cart checks verified existing selection. Fullscreen dialog/stage/image/bottom dimensions match 12/12 within .02px, as do detail tabs/frame/tier rows; title 11/12. Preview width and image match, height delta -8.2538 to +51.0682px. AR1440 preview +350.1147 to +28.2133px; AR320 hero +117.5318 to -42.3464px. Manual review AR mobile gallery/preview and FR narrow quantity. Physical phone disconnected.

Private evidence: detail-compact-final/, detail-cart-final/, detail-section-final/ under ordinary-card-detail-runtime.

Remaining review (proposed, not approved):
- D01: actual merchant text, units, currency, verified ratings and actual protected media instead of prototype sample data. No simulated duplicate slide, video or rating.
- D02: actual quantity validation, estimate warning, quote/contact/cart/store/comparison controls; their additional space is not automatically approved. Quantity spacing and mobile dock still need independent review.
- D03: preview disclosure for additional actual fields/actions, fullscreen zoom controls and real cart feedback. No blanket exception for avoidable header, typography, spacing or other drift.

I01/I02 improved, still OPEN. I03-I08 not started in this batch. Further avoidable differences, equivalent fixtures, detailed states and native recheck remain open. No new exceptions approved or backend, production, security, reference changes.

## Physical Android checkpoint (2026-12-03)

Reconnected Redmi model 24117RN76G, Android 16 (device OS property), Chrome 158, native viewport 384 x 710 CSS px at DPR 2.8125 (no viewport emulation). Original ZIP and HTML hashes reverified; served build index SHA256 unchanged from above. Used USB loopback forwarding to local synthetic preview, same device for reference and app. Actual CDP touch events on app controls with hit-testing. 30 screenshots, 15 pairs across detail, selected tier, specifications, fullscreen and preview, AR/FR/EN. 27/27 touch checks: tier quantity 50, unit MAD21 and total1050, +/- stepper, detail/recommendation fragments, zoom/reset, share destination, cart state, fullscreen close, preview disclosure/close. Added one synthetic guest cart item, confirmed state in later locales, removed only this test-added item, restored original English locale and opened product detail. No personal browsing data or accounts changed. Zero recorded JS exceptions and document overflow.

Measured native gallery outer/stage/image/bottom positions and dimensions 3/3 each within .02 CSS px. Detail tabs/frame/first-tier/tier-row dimensions 3/3 each. Preview width/image dimensions match 3/3, height difference AR +44.5500px, FR -8.0555px, EN +25.5444px. Detail hero height difference AR -35.7000px, FR -21.9000px, EN -39.5000px; initial tab/frame vertical offsets -5px AR and -3.2px FR/EN. Specification section heights differ (-163.3944 to -182.1444px); the French spec table also differs in height (-38.4px). Reviewed Arabic gallery and preview paired native screenshots: actual zoom controls, real 1/1 photo count, quote-cart wording and expandable preview differ from reference mock content. No blanket approval inferred. Native scoped functional acceptance PASS, previous native blocker resolved for these states only. Full I01/I02 visual acceptance remains OPEN, including avoidable geometry/wording review and additional state coverage. D01-D03 remain proposed, not approved. No source/runtime changes in this checkpoint; no phase advancement.

Private evidence: ordinary-card-detail-runtime/physical-detail-final/metrics.json, geometry-summary.json, 30 PNGs. Earlier 194/194 frontend result remains scoped to identical build, not a fresh test run.
