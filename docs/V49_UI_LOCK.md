# Mandatory V4.9 visual acceptance — owner-approved

This policy supplements AGENTS.md, existing security, functional and Git synchronization rules. It applies to every development phase and future branch. The owner explicitly requires visual parity, not a redesign inspired by V4.9.

## Immutable reference

- Archive: Jomla_V4_9_Local_Browser_Preview(1).zip
- SHA-256: 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9
- Original index.html SHA-256: 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903
- Verify both hashes before baseline capture. Missing or changed reference blocks acceptance. Never overwrite the original or substitute a redraw. Review toolbar, device simulator frame and demo disclaimer are prototype tooling, not production requirements.
- Do not introduce fictitious supplier trust, ratings, transactions, unapproved app-download links or external authentication merely to reproduce prototype content. Keep visual layout and styling and reconcile semantic conflicts without relaxing protections. Any visual exception requires explicit owner approval.

## Mandatory reference re-review before every work batch

Before starting any phase, subphase, corrective batch, or resuming after an interruption, reopen the original approved ZIP itself. Verify its SHA-256 and the SHA-256 of the HTML entry read directly from the archive. Inspect the actual markup, final active styles and interactions for the affected screen; when behavior is involved, render the original in the controlled browser and record the relevant baseline. A prior report, screenshot, extracted copy, memory, or similar-looking redesign is not a substitute. Record the source hashes, scope, inspected elements and baseline evidence in the private evidence/checkpoint. If the original ZIP cannot be reopened or verified, stop before changing the interface. This entry check is additional to, not a replacement for, final parity acceptance. Do not automatically promote a partial corrective checkpoint to PASS.

## Required acceptance per phase

1. Inventory affected screens and states. Freeze reference hashes, application commit, fixture, locale, viewport, browser/font environment and motion settings. Capture before/after in the same controlled environment with equivalent synthetic content. Unrelated datasets are not valid pixel-parity evidence.
2. Preserve layout, typography, colors, spacing, hierarchy, dimensions, iconography, cards, navigation and interactions. No restyling or densification without explicit owner approval.
3. Compare desktop 1440x1000 and mobile 390x844, 360x800, 320x720; Arabic RTL and French/English where affected. Include scroll positions, opened menus/modals, active filters, detail tabs, loading/empty/error states and relevant authenticated states. Use real browser navigation, not HTTP 200 alone. Exclude prototype device frame from application geometry.
4. Review screenshot differences, geometry and computed styles, with manual visual review. Any tolerance must be narrow, justified and documented (e.g. rasterization). No blanket masking, automatic baseline replacement or approval based solely on a percentage.
5. Run affected functional and security regressions. Preserve React/Express/MongoDB and authorization/privacy boundaries; use isolated synthetic data. No VPS, DNS, production, or real credential changes.
6. PASS only if differences are resolved or explicitly approved by owner and applicable regressions pass. FAIL for unapproved drift or failed checks; BLOCKED if reference, environment, state or evidence cannot be verified. Neither FAIL nor BLOCKED permits phase advancement or a claim of completion. A documented non-acceptance checkpoint may be saved without claiming PASS.
7. Retain private evidence: reference hash, commit, fixtures, screenshot pairs/diffs, test results and approvals. Do not publish original archive, raw screenshots or private evidence to public Git. Commit and push reviewed policy/code/docs under existing synchronization rules; verify remote HEAD.

## Gate sequence

- UI-LOCK.0 — establish immutable reference, policy and inventory.
- UI-LOCK.1 — market/home/header/categories/cards.
- UI-LOCK.2 — product detail/quick actions/store.
- UI-LOCK.3 — authentication/buyer workspace.
- UI-LOCK.4 — supplier simple/advanced workspace and tasks.
- UI-LOCK.5 — integrated desktop/mobile, languages, functional and security acceptance.

Work only on the current gate. No global parity claim from a sample. The previous functional/security evidence remains valid only within its stated scope; visual acceptance has not been established.
