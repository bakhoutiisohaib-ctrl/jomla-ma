# I1C.2E runtime-generation provenance

Date: 2026-12-09
Baseline: `feat/v49-ui-integration` at `3b891204cbbd1504e2215d0858e54738961823ec`.
V4.9 entry check: archive SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9`; direct ZIP entry `index.html` SHA-256 `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. Supplier mode selector was present in the inspected HTML. Backend/operations only; no UI screen changed.

## Change

- The reviewed pilot launcher creates a fresh UUID for each child process, overrides any inherited value, and the pinned preload rejects a missing or malformed generation.
- Staff operation admissions persist that UUID in both the Membership inventory-admission record and the inventory staff-grant record.
- The internal inventory repository refuses production construction without a valid generation UUID. No route or startup construction was added.

The UUID identifies the process that admitted work. It is not a lock or a stale-writer fence, and no record is expired or cleared based on generation alone. Records created before this change have no UUID and must remain unclassified until the same controlled recovery proves all writers stopped. Recovery still depends on the reviewed single-writer lock, stopping and inventorying every writer, and native crash/restart proof on the prepared pilot host. Inventory remains unmounted.

## Verification

- `node --check` passed for the touched JavaScript files; `git diff --check` passed.
- Targeted suites `inventoryLedgerRepository.test.js` and `pilotOperations.test.js`: 50/50 passed on disposable Mongo and synthetic release fixtures.
- No production database, Linux service, or deployment was connected or changed.
