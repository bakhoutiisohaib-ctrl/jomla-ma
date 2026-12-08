# Inventory I1C.2B — access audit and operation admission (2026-12-08)

Baseline: `6b13b745d26e30272ad01db1e6441d782b782807`. The locked V4.9 archive was reopened from the user's Downloads folder and verified directly: archive SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9`; `index.html` read from the ZIP SHA-256 `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. Inspected the supplier-office mode selector markup (`.sos44-mode-seg`). This backend-only phase has no affected UI screen; no V4.9 visual change or acceptance is claimed.

## Change

- Added hash-checked, revisioned grant-change records in `inventory_access_events_i1c`, with unique grant/revision identity, before/after rights, owner actor, membership snapshot, chained hashes and durable states (`prepared`, `draining`, `applied`). The grant points to its latest applied audit event. Changed or missing committed events fail closed during grant updates/audit readback.
- Added owner-only internal readback methods `getStaffGrant` and `listStaffGrantAudit`. New audit records begin with this phase; earlier I1C.1 changes have no reconstructed historical actor/time log.
- Added a single-document admission gate to staff inventory grants. Staff reads, item registration and inventory movements acquire a persisted admission before work and release it in `finally`. The gate bounds concurrent admissions at 64.
- Grant changes atomically close that gate using a revision and state predicate. New admissions stop at that write. Already admitted work may finish; the owner change becomes effective after those admissions drain.
- If draining exceeds 1.5 seconds, the command returns `pending: true` and leaves the gate closed. Owner readback reports the active count and target revision. Resume by repeating the same staff ID, permission set and unchanged expected revision after the active work finishes. Never advance the expected revision while a change is pending.
- Added write-ahead change records before changing the gate. A retry can reconcile a lost response from the grant's audit ID/hash without applying the permission change twice.

The gate uses MongoDB single-document conditional writes because the grant is the shared serialization point for admission and revocation. MongoDB documents single-document atomicity and matching the expected current value as its concurrency control pattern; this does not make the separate grant and event collections one transaction. See [MongoDB atomicity and transactions](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/). The audit intent is therefore written before the gate change and is reconciled from the grant's committed audit ID after an uncertain response.

## Verification

- `node --check` passed for the access service, ledger repository and test file.
- Inventory regression: **76/76 tests passed in 3 suites**, using disposable MongoDB with WiredTiger.
- Four added cases cover grant audit chaining/tampering, deterministic revocation while an operation is paused at the position CAS, blocking new work during a drain, pending-drain resume, and lost grant-acknowledgement recovery.
- `git diff --check` passed. No frontend tests were relevant because no UI or route was changed.

## Still open

- A process crash can leave a durable admission behind. The current implementation intentionally has no lease expiry or automatic deletion, because an expired live operation could write stock after revocation. A safe restart/reconciliation procedure and crash acceptance test are still required before enabling this path.
- Membership status lives in a separate collection. Active membership and its snapshot are checked at admission and before movement CAS, but a status change is not atomically serialized with the inventory-grant gate; an operation already admitted may drain. This boundary must be integrated with membership lifecycle handling before production exposure.
- The 64-admission ceiling returns `INVENTORY_ACCESS_BUSY`; queueing/backpressure has not been operationally accepted.
- Reservation authorization remains owner-manual and is not tied to a verified market agreement/order. Backups, process-crash recovery and load/performance acceptance remain separate blockers.

No HTTP route, application startup, frontend, database migration, production database, VPS, DNS, security setting or production activation changed. I1C.2B is scoped internal PASS. I1C overall, I1D/I2 and release remain OPEN/HOLD.
