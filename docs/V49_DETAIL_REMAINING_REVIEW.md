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
