# V4.9 public market - functional-content exceptions for owner review

Status: APPROVED H01-H04 ONLY, 2026-12-03. This record supplies the explicit owner decisions required by V49_UI_LOCK.md. It does not authorize a redesign, close UI-LOCK.0 by itself, or permit advancement without the remaining acceptance evidence. All other visual requirements remain mandatory.

Reference: approved ZIP SHA256 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9; original index.html SHA256 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. Application source 716bc070523d5fd6e47e69bddb320db11e7b6cea. Isolated synthetic data only.

| ID | Proposed bounded exception | Reason and retained requirements |
|---|---|---|
| H01 | Footer replaces prototype legal/disclaimer text with actual favorites, supplier registration/sign-out and moderation destinations. | Keep reference brand, color, typography, border, desktop height and mobile layout. Actual mobile height differs by 2.189-19.783 CSS px in emulation; native AR/FR/EN approximately -5.5/-2.2/-19.8 px. Keep all destinations usable, touch targets >=44px, no overlap with bottom navigation. No artificial spacing. |
| H02 | Expanded filter panel retains additional actual fields, category and trust controls, live city input, and active-filter reset. | Preserve reference closed row and common controls as closely as actual semantics allow. Current expanded height differs by +401.766 to +569.483px in desktop viewport matrix; native +517.833 to +544.533px. This is a request to retain measured functional additions only, not a blanket exemption for filter styling or future additions. |
| H03 | Empty-result panel retains real sourcing request and truthful messages, including reset action. | Maintain reference surface, typography and common reset dimensions. Additional sourcing control remains accessible, >=44px. No fabricated results. Loading/error behavior without a prototype equivalent remains subject to functional and visual consistency tests. |
| H04 | Real supplier trust state and merchant-entered product names replace prototype translations and fabricated rating/verification values. | Never fabricate reviews or verification. Arabic verified-supplier label is narrower by about 4.387-4.882px than verified-store prototype wording. Equal synthetic trust data matches checked badge styles; rating/star/wrapper geometry within 0.009px. Keep card sizes, clipping and badge placement. |
| H05 | No demo-only controls, false preview disclaimers, simulated metrics or unapproved download/authentication destinations in actual market. | Existing policy already excludes prototype tooling; any consequential visual divergence beyond that policy still needs separate review. Keep real access control, focus indicators, keyboard interaction, and truthful optional-verification wording. |

## Decision record

H01-H04: explicitly approved by the owner on 2026-12-03 within the exact bounds of this document. Owner decision: approve the four functional exceptions H01-H04 within the document, maintain mandatory V4.9 visual parity everywhere else, and complete final acceptance. H05: existing reference policy remains in force; no new blanket exception requested.

Approval cannot be inferred from an instruction to continue testing. Do not modify the reference or relax security to gain visual acceptance. No production, VPS, DNS, backend, or credentials changes. This review is limited to public market home; detail, buyer, supplier and other screens retain their separate acceptance scope. Functional differences and unmeasured states remain OPEN until reviewed against actual evidence.
