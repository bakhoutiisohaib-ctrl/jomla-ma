# Gate 6D.2B - supplier commercial workflows reacceptance (scoped PASS)

Exact source b0316306272b2c28d078643662277986f6ea0916; clean worktree, no runtime changes. Reused the already verified build main.7043c9d5.js and main.92209d60.css. Original V4.9 reference hash unchanged. Replayed seven prior independent Chrome/Express/disposable MongoDB labs in fresh local directories, serially with bounded Mongo cache. Updated only old trade-harness action counts and tab positions for the five-action dock and direct-conversation navigation. All seven exit 0, total 92.44s, 59/59 records, no uncaught browser exceptions. No actual production credentials or data.

| Lab | Records | Result |
|---|---:|---|
| Company/store/staff permissions | 4 | PASS |
| Photo rights/upload/privacy | 3 | PASS |
| Draft/publish/withdraw | 4 | PASS |
| Wholesale opportunities | 5 | PASS |
| Optional verification/admin audit | 7 | PASS |
| Supplier/buyer negotiation and reviews | 27 | PASS |
| Competitive sourcing | 9 | PASS |

Direct DB checks and real HTTP/browser evidence: owner creates pending inactive store, invites store-only staff and revokes membership; employee detached and products/RFQs unavailable to staff. Product upload requires rights, anonymous draft media 401/detail 404, explicit publish media/detail 200, withdrawal returns same product to private draft. Wholesale draft/publish/pause same record with revisions 0/1/2; qty50 tier 18 MAD, no public access when paused. Verification remains optional; unverified/pending/rejected/approved public product/store 200; two submissions, one audited rejection, one audited approval, badge only after approval, unchanged approved resubmission preserves badge. Trade through actual supplier and buyer UI: two offers, one accepted and one superseded, qty50 at 18 MAD total900, one message each, closed thread, notices correct. A single confirmation linked to accepted agreement, both parties attest before one 4/5 review, owner reply does not change score. Sourcing: two competitive offers, one accepted and one rejected, qty100 at 42 MAD total4200, no active quotes after fulfillment; foreign target unchanged, forged/missing notices remain unread, genuine closed target reopens privately. These are synthetic commercial records, not independent proof of payment or delivery.

Evidence: evidence/v49-gate6d2b-20261129/summary.json. Removed synthetic opportunity IDs and retained only checked state/counts/geometry-independent journey names. Raw logs/screenshots/test scripts and browser profiles remain local C:/JomlaLocal/v49-gate6d2b-20261129. Existing Node localstorage-file and mongoose new-option deprecation warnings observed, not uncaught browser errors; no dependency upgrade. Prior full FE 611/611 and BE 1054/1054 reused on unchanged runtime, not newly rerun. No VPS, DNS, public ports, original checkout/database, merge or deployment changes.

Gate 6D.2B scoped PASS. Remaining public page visual/navigation reacceptance, owner review, physical phone/camera/microphone, live Linux systemd video controls, real providers and operational release acceptance remain OPEN. Gate 6 remains OPEN. No new feature work or production activation authorized.
