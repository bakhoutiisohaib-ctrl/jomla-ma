# Integrated local readiness checkpoint — 2026-12-03

Runtime baseline 0085b5b499900cf6b8c503ebed02521789ed3610; final optimized build index SHA256 be0e3a47ace690e5185248fd2df8328ecb56afc2d267d2aa6a17c36c2c5d8871. Reopened original V4.9 archive for integrated regression and test correction, verified archive SHA256 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9 and embedded HTML 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. Existing approvals H01-H04 and A01-A06 retain their precise scopes. No additional exceptions approved here.

## Integrated functional regression

Fresh full frontend run on runtime baseline: 58 suites, 714 tests; 55 suites passed, 708 tests passed, six failures in TaxonomyJourneys (2), LocalReviewJourneys (1), RoutingPages (3). All six mismatches concerned the already changed four-stage editor or reference sign-in/recovery titles. Corrected tests only: move through Photo to Name before taxonomy fields, expect reference sign-in and recovery headings. Preserved taxonomy selection, idempotent save, failure recovery, returnTo, no early authentication/transaction and abort/late-session assertions. No runtime edit. Reran all three affected suites: 46/46 passed. Thus all 714 distinct tests have passing evidence across the two runs; NOT a single 714/714 fresh full-suite run after corrections. Earlier unaffected 55 suites account for 668 tests. No fresh full backend regression or live services exercise; older evidence retains its recorded scope. Build unchanged; no need to rebuild after test-only edits.

## Consolidated disposition

- Market/detail/store: prior scoped corrections and evidence; no new whole-screen final acceptance.
- A01-A06: owner-approved authentication differences implemented, shared reference visual correction 72/72 scoped browser comparisons. Residual actual field/position/height and complete state acceptance open.
- Buyer workspace: reference heading/KPI colors, compact language/navigation corrected; 64/64 targeted tests, 12/12 overview pairs with six app states per pair. Synthetic mock API login, not fresh real DB end-to-end acceptance.
- Supplier workspace: see V49_SUPPLIER_VISUAL_CHECKPOINT.md. 113/113 initial targeted tests, 35/35 final dashboard (overlap), 24/24 overview pairs before advanced correction, final advanced 12/12; one add action, reachable dock, truthful task priority, four desktop/two mobile KPI columns. Mock API only. Not full UI parity.
- Mandatory UI-LOCK.3/.4/.5 remain OPEN: equivalent-data comparison for remaining detail dialogs/states, manual review of residual layout, physical device and current real authenticated flows. Do not add scoped test counts as unique full acceptance.

## Identity and release dependencies

Keep Jomla.ma as working identity. Owner must select final brand before changing branding, redirect URIs, domains or buying services. Research both commercial name/trademark (including similar names and relevant classes) through OMPIC and .ma domain availability through official registry WHOIS; availability of one is not proof of the other. Official references: https://www.ompic.ma/fr/recherche-de-marque ; https://www.ompic.ma/fr/le-nom-commercial ; https://www.registre.ma/ressources/servicewhois . No name chosen or registered and no availability asserted for any candidate.

Release remains HOLD: owner visual acceptance under V49_UI_LOCK.md; actual authenticated phone/device journeys; previously blocked independent-service/security acceptance (do not bypass); approved staging/host and actual runtime/dependency/DB/proxy/TLS/backup restore checks; actual email recovery and external provider/OTP readiness, budget and live validation under approved scope. External login stays disabled, and A05 deferral is not proof of live provider readiness. Apple eligibility and Microsoft controlled HTTPS redirect/consent prerequisites remain unresolved. Do not activate, purchase, migrate or deploy without separate authorization. No backend, credentials, dependencies, production, VPS, DNS, security relaxation or original reference changes.

This is a local regression/evidence checkpoint, not a release authorization or a global visual PASS. No automatic gate advancement.
