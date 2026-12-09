# I1C.2D recovery boundary and activation hold

Date: 2026-12-08
Baseline: branch feat/v49-ui-integration at 471b72f253915bac9fe6f518e125d33652e27d4b.
V4.9 entry check: archive SHA-256 5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9; direct ZIP entry index.html SHA-256 927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903. Reopened the archive and inspected the supplier-office mode selector markup. This is a backend operations review; no visual screen or frontend file changed.

## Repository findings

- Inventory staff admissions are durable records in both Membership.inventoryAdmissions and inventory_staff_grants_i1c.activeAdmissions. Each record currently carries an admission UUID, actor ID, permission, and timestamp, but no process/runtime generation.
- Inventory movement commits its stock head with a compare-and-set on a separate inventory_heads_i1b document. The admission document and stock head are not written in one MongoDB transaction.
- backend/start.js accepts MONGODB_URI (or defaults to a local standalone MongoDB URI) and does not verify replica-set/sharded transaction support or enforce a singleton writer.
- backend/.env.example uses mongodb://127.0.0.1:27017/jomla-ma. The inventory repository is not constructed or mounted by backend/start.js/server.js; its current use is limited to internal tests and modules.
- Current SIGINT/SIGTERM shutdown closes the API server before disconnecting MongoDB. A hard process stop can still leave an admission record behind.

## Safety decision

Do not expire leases by age, clear all admissions at startup, or offer a public/manual endpoint that trusts a caller-supplied “old writer stopped” boolean. A paused or partitioned process could resume after that cleanup and reach the independent stock-head CAS. MongoDB documents atomicity per document; atomicity across membership/grant and stock-head documents requires a transaction. Mongoose requires transaction sessions to be propagated to the participating operations. Official references: https://www.mongodb.com/docs/manual/core/transactions/ and https://mongoosejs.com/docs/transactions.html

The inventory path remains unmounted. No recovery write or production database inspection was performed.

## Recovery prerequisites

Before connecting inventory operations to the API or clearing a stranded admission, establish the actual deployment topology and writer count without exposing credentials. Then select and validate one supported model:

1. Transaction model: require a replica set/sharded deployment, move authorization/generation verification and the protected head/event write into a transaction, and prove an interrupted/stale writer cannot commit after a competing revocation/recovery. Exercise the behavior on a disposable replica set, including failover and unknown commit outcomes.
2. Single-writer model: enforce one API writer per inventory database at startup and have the service manager conclusively stop the previous process on every recovery path. Bind admissions to an unrepeatable runtime generation and prove an old generation cannot reach any future writer. Deny multi-instance configurations.

Until those prerequisites and tests pass, preserve unresolved admission records and keep inventory unmounted. A stale admission may block membership changes; this is safer than allowing a possibly resumed operation to mutate stock.

## Static deployment recheck (2026-12-09)

- The repository's `backend/.env` is absent on the connected Windows workstation; no secret configuration was read or displayed. The tracked example URI is a standalone loopback MongoDB URI. `backend/start.js` also accepts an arbitrary `MONGODB_URI` and falls back to that standalone URI; startup does not require replica-set/sharded topology or enforce one API writer.
- The tracked closed-pilot API example uses shared `generation.lock` plus exclusive `api.lock`; the worker has its own exclusive lock. `ops/pilot/README.md` says a generation change must first stop and inventory every writer, and explicitly says these locks do not fence unmanaged or privileged writers. These are reviewed templates, not evidence that the target host has installed or runs them.
- `backend/server.js` still does not construct or mount the inventory repository. No database connection, production configuration, live Linux service state, or remote deployment was inspected.
- MongoDB's current official documentation says standalone deployments do not support transactions; multi-document transactions require a replica set or sharded cluster: https://www.mongodb.com/docs/manual/core/transactions-production-consideration/

For a fresh closed-pilot candidate, the source-level choice is the existing single-writer template: its MongoDB example is standalone, which cannot support multi-document transactions. The connected target still does not prove that this template is installed or that it covers every writer. Runtime-generation tags are provenance only; they neither fence a stale process nor authorize clearing its admission. Existing admission records predate the tag and cannot be classified by generation. Keep inventory unmounted. Activation requires target-host proof of the reviewed locks and complete writer inventory, followed by a native crash/restart and stale-admission recovery rehearsal.

## Verification

Read-only source inspection only. The prior I1C.2C disposable Mongo suite remains 32/32; this phase adds no executable change and no new test claim. MongoDB official documentation states single-document writes are atomic and multi-document atomicity uses transactions: https://www.mongodb.com/docs/manual/core/transactions/
