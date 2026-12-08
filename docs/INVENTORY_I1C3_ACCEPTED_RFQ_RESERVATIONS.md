# I1C.3 accepted RFQ reservations

Date: 2026-12-08
Baseline: `feat/v49-ui-integration` at `064e74a1f91831d1abebefdb2187480c029ea966`.
V4.9 entry check: archive SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9`; direct ZIP entry `index.html` SHA-256 `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. Reopened the archive and verified the supplier mode selector. This backend-only step changed no screen or frontend file.

## Implemented in the isolated repository

- Added immutable links scoped by inventory owner, organization, and item code. A link is accepted only when the item is registered, the product belongs to that supplier, and product and inventory units match exactly. A second product cannot replace the link.
- Added `authorizeAcceptedRFQ`. It resolves the supplier-side accepted RFQ through the existing trade verifier, which checks the completed buyer decision, current accepted offer and decision ID, closed thread, agreement hash, and active participants.
- The reservation amount comes from the hashed agreement and must match the RFQ quantity and linked product unit. Callers cannot submit a replacement quantity. The RFQ ID determines the reservation ID, so replay returns the same authorization and a second warehouse/position conflicts.
- Stored this as authorization version 2 with the RFQ, offer, decision, product, and agreement-hash references. Existing owner-manual version 1 authorization remains an internal repository path; neither method is mounted on an API route.

## Boundaries and remaining blocker

This remains an isolated, internal inventory repository. No API route, startup wiring, migration, production database write, UI change, or deployment was made. The stock-head CAS and admission/membership writes remain separate documents, and the deployment's replica-set or single-writer guarantees are still unknown. Therefore this change does not resolve crash recovery or make inventory ready for public activation. Preserve unresolved admissions and keep the repository unmounted until I1C.2D recovery prerequisites are proven.

## Verification

- `node --check` passed for the repository and its test file; `git diff --check` passed.
- Targeted command: `npm test -- --runTestsByPath tests/inventoryLedgerRepository.test.js`
- Result: 35/35 tests passed, including accepted RFQ source validation, exact quantity, replay, product/unit ownership, one-position scope, and a full reservation audit.
- MongoMemoryServer was disposable test infrastructure only. No production database was inspected or changed.
