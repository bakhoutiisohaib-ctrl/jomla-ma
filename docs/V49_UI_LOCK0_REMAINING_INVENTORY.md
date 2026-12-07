# UI-LOCK.0 - remaining-screen inventory and acceptance disposition

Date: 2026-12-03. Source: 11f491bc2cbdff5a12566b5c28c73454c8d72a45. Optimized served index SHA256 2DC274FF704BB24E4D6950578D06327DC438F4E030EC579C40B326874CD6DBB6. Reference archive and direct HTML entry hashes reverified against V49_UI_LOCK.md; inspected final original navigation, detail/tier, fullscreen, auth and supplier workspace functions. No original or application runtime source changes in this checkpoint.

## Capture evidence

Same Windows Chrome/CDP, loopback reference 8765 and matched synthetic application 5058, four required CSS viewports 1440x1000, 390x844, 360x800, 320x720 and AR/FR/EN. Real local synthetic buyer/supplier UI logins, no token injection, no external auth enablement. Original demo controls hidden during capture. Reduced motion requested; transitions/animations suppressed for public screen captures. No claim of identical fixtures beyond the previously matched product fields; workspace records, supplier metadata, translated merchant text, photo count, simulated metrics and trust data differ. No real records or credentials used.

| Scope | Captures | Disposition |
|---|---:|---|
| Public pages and detail interactions | 360 | 180 complete pairs: 15 states x 3 locales x 4 viewports. |
| Buyer | 84 | 12 overview pairs, 60 additional actual tab captures (five tabs). |
| Supplier | 300 | 24 simple/advanced overview pairs, six additional reference tabs and 15 actual tab captures per locale and viewport (252 other captures, including repeated actual overview). |
| Total | 744 | 216 directly grouped pairs plus 312 additional workspace views, not parity passes. |

Public states: detail overview, tier selection, detail section, recommendations, fullscreen gallery, quick preview, store detail, directory, opportunities, empty cart, populated cart, sign-in, buyer registration, supplier registration, recovery. Initial 10 blocked harness cases (six in initial capture, four in recovery capture) were resolved in final coverage by correcting stale reference fullscreen selector (#fs37-root), actual fragment (#product-discover), and independent locale runs with settled navigation. French detail diagnostic returned 200; exact cause of earlier navigation timeouts not established. Final public grouping contains 180 pairs, zero unmatched groups. No captured JS exceptions or whole-document horizontal overflow in the 744 views. All workspace tab captures completed. Actual product editor observed without submission; no business records deliberately created. Captures are inventory, not exhaustive transactional journeys or every dialog/error/loading/authenticated role variant.

Private evidence: matched-fixture/ordinary-card-detail-runtime/{remaining-public-inventory,remaining-detail-recovery-inventory,remaining-detail-final-fr,remaining-detail-final-en,remaining-workspace-buyer,remaining-workspace-supplier}/metrics.json, remaining-inventory-summary.json, detail-fr-diagnostic.json, inventory-public-review.png, inventory-workspace-review.png, inventory-mobile-review.png. Manual contact sheet review covered matched Arabic desktop detail/gallery/store/sign-in/buyer/supplier modes and French/English mobile detail/register/cart. Raw captures remain private.

## Unapproved drift and corrective order

| ID | Observed difference | Required subsequent treatment |
|---|---|---|
| I01 | Detail page reference uses compact tabs, gallery and horizontal tier cards; app uses breadcrumb, different tabs, one actual photo and stacked tier table. Footer action arrangement differs. | Reconcile layout with original while retaining safe real media, quantity validation, price tiers, RFQ/contact/comparison and focus targets. No fake photos/video. |
| I02 | Fullscreen gallery black reference versus light dialog, quick preview presentation differs. | Match reference visual hierarchy while retaining actual zoom/media auth and keyboard/close behavior. |
| I03 | Store detail compact reference versus app hero/sidebar/search and contextual card. | Reconcile layout and genuine business features; do not copy fake trust. |
| I04 | Sign-in/register/recovery reference light compact flow versus dark illustrated app and different account fields. | Reconcile original design without enabling unavailable auth providers or weakening validation; actual required fields and provider limits require explicit disposition when visually consequential. |
| I05 | Cart and opportunities have different heading/panel hierarchy and real quote controls. | Keep quote-not-payment semantics, supplier isolation, quantity and retry protections. |
| I06 | Buyer reference uses market header and compact KPIs/recent RFQs; app has workspace header/sidebar and additional real tabs. | Reconcile reference hierarchy without removing actual buyer workflows. |
| I07 | Supplier reference dark sidebar, priority dashboard and distinct simple/advanced layouts; app light navigation, different task placement and expanded sidebar. | Reconcile both modes with reference, preserve role/permission separation and real workflow states, no fabricated analytics. |
| I08 | Remaining detailed modal, error/loading, role/permission and transactional state coverage, complete equivalent fixtures and native recheck of latest build. | Document per-screen state inventory and complete within applicable gate, without treating earlier scoped evidence as universal. |

H01-H04 remain approved only within the existing public-home document. They do not apply to I01-I08. No new exception or redesign approved. No source edits, deployments, backend, production, VPS, DNS, or protection changes.

## Regression and acceptance

Fresh 14-suite targeted frontend run: 195/196; one ProductDetailAfter recommendation error/retry assertion failed. Isolated rerun of unchanged ProductDetailAfter suite: 30/30, including previously failing test. Thus all 196 distinct tests passed across runs, not a clean single-run pass; cause of intermittent failure not established. Includes ExternalAuthPanel.security, ProtectedImage, PublicMedia, actual UI routing/registration/recovery/buyer/supplier/cart/detail tests. No fresh full backend security regression claimed. Native phone ADB list empty; earlier native acceptance remains scoped to prior build.

Inventory of the listed primary screens and sampled states is complete, with 180 public pairs and workspace overview/tab coverage. Global UI-LOCK.0 acceptance remains OPEN / FAIL for unapproved visual drift; additional state evidence remains OPEN. No advancement or full visual parity claim. Next correction scope: I01, beginning with actual reference detail top navigation and gallery hierarchy; verify current policy and original archive before any corrective batch. Retain approved home state and existing protections.
