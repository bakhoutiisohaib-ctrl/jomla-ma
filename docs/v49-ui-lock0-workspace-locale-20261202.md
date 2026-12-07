# UI-LOCK.0 — workspace and locale inventory, 2026-12-02

## Scope and evidence

Source checkpoint 5ac6b3736a6257bff57b3e3b3d0ebb47f508a29d. Reference archive and HTML SHA-256 reverified per V49_UI_LOCK.md. Fresh synthetic application preview 127.0.0.1:5057 and unchanged original prototype 127.0.0.1:8765. Same Windows Chrome/CDP browser configuration as public inventory, separate temporary browser profiles. No production, real account, VPS or DNS access. The application was entered via its actual email/password UI using the existing synthetic buyer and supplier fixtures; both sign-ins reached their expected protected pages. No token injection or security bypass. Supplier advanced and simple modes selected using the application controls.

- Buyer overview: 4 paired states, 8 screenshots.
- Supplier simple overview: 4 paired states, 8 screenshots.
- Supplier advanced overview: 4 paired states, 8 screenshots.
- FR/EN home and sign-in at desktop 1440x1000 and mobile 390x844: 8 paired states, 16 screenshots. Language selector tested; document language and LTR direction asserted.
- Total new: 20 paired states, 40 unique screenshots, zero captured JS exceptions or blocked captures. No whole-document horizontal overflow observed. Combined with the earlier public inventory: 44 paired states, 88 screenshots (not 88 parity passes).
- Private evidence: C:/JomlaLocal/v49-ui-lock0-20261202/workspace-buyer, workspace-supplier, locale-inventory, workspace-desktop.jpg; scripts and metrics alongside. Raw screenshots and prototype excluded from public Git.

## Observed differences

Manual desktop contact-sheet review:
- Buyer: reference uses the market header, compact KPI row and recent RFQ list; current protected app has a workspace header, sidebar, additional real workflow controls and separate request filters. First heading Y 123/201 CSS px (reference/app); at 390px 125/462. Different RFQ counts arise from unequal fixtures, not evidence of a data bug.
- Supplier simple: reference has a dark sidebar, compact office header and two areas for daily tasks and product operations. Current app uses light navigation, a separate page heading and vertically arranged task overview. At 390px first heading Y 17/369. These positions are descriptive, not direct equal-component assertions.
- Supplier advanced: reference changes the overview layout itself, with additional analytics sections, while the current application mainly expands the sidebar and retains the same overview structure. The prototype's numerical metrics, ratings, promotion and analytics are simulated; no invented business metrics, claims or provider features may be introduced to match appearance.
- Locale selection works for sampled pages, but visual parity is not established. Different fixture content and non-normalized motion remain limitations. No exhaustive translation audit.

## Acceptance

UI-LOCK.0 OPEN. Visual parity FAIL for observed unapproved drift. This checkpoint records inventory, not visual or functional acceptance. Remaining: paired interactive states (menus, filter/search, product tabs and gallery, populated cart, store detail, registration/recovery, supplier/buyer subpages and dialogs), equivalent synthetic fixture alignment, remaining locale/device combinations and explicit handling of functional differences. Do not advance to UI-LOCK.1 until inventory criteria are met. Runtime sources and protection unchanged. No new full regression claim.
