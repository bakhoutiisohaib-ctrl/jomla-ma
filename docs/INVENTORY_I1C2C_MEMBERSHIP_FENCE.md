# I1C.2C membership inventory fence

Date: 2026-12-08
Scope: serialize inventory staff admission against owner membership permission/status updates.
Reference gate: V4.9 UI lock rechecked before this backend-only phase. Archive SHA-256 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9; direct ZIP entry index.html SHA-256 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. Inspected the actual supplier-office reference markup; no referenced screen or frontend file was changed.

## Change

Inventory staff operations now acquire an admission lease in the same Membership document whose status and permissions the company owner changes. Admission requires the membership to remain active, match the observed version, have an open gate, and remain under the 64-operation cap. A failed second grant-level admission releases the membership lease.

The existing owner membership PATCH uses one conditional Mongo update to change status/permissions only when the observed membership version still matches and there are zero active inventory admissions. This update also sets the inventory gate closed on revocation and open for active membership. If staff work is in progress, the owner receives a 409 STAFF_INVENTORY_BUSY and may retry after it finishes. A race is resolved by whichever single-document update occurs first: either the staff operation is admitted and the membership update is rejected, or the membership is changed and later admission fails.

Invitation acceptance resets the hidden inventory gate to open with an empty admission list. Internal fields use select:false and are not included in the membership response. No route was added or mounted, and no database migration is required for older documents; missing gate/admission fields are treated as open/empty.

## Verification

- backend/tests/inventoryLedgerRepository.test.js: 32/32 passed, including a real MongoMemoryServer case that pauses a staff read, verifies membership revocation is rejected while admitted work is active, then revokes after release and confirms staff access is denied.
- Node --check passed for the service, model, route, and repository test; git diff --check passed.
- Official MongoDB documentation confirms single-document writes are atomic; this fence deliberately places the admission count and membership status on the same document: https://www.mongodb.com/docs/manual/core/write-operations-atomicity/

## Limits and hold

A process crash can still leave a durable inventory admission lease, including on the Membership document. This phase does not expire or auto-clear it; membership changes and inventory access remain fail-closed until a separately reviewed recovery procedure confirms no prior writer can resume. Grant changes still retain their existing drain/audit behavior. Reservation-source verification, process recovery, runtime mounting/API exposure, frontend work, and production activation remain outside scope and blocked.
