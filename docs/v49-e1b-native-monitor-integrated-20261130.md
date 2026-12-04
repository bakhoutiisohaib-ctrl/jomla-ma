# E1B — integrated native monitoring — 2026-11-30

Status: **PASS scoped Linux integrated sampling; E1 overall remains OPEN.**
Parent documentation: 87054db582d95fdb201305addcb0f5ff1ba65e94. Runtime source: 177b3ea31fb88cd6b60bbd8b824f7a7c6fdf1a57 (E1A parent added only documentation). Verified clean checkout and identical backend package-lock SHA-256 to the earlier D2 dependencies. Reused Node 24.22.1, MongoDB 8.0.38 and dependency tree from D2. Executed on existing disposable iximiuz Linux VM over SSH.

## Independent native run

Fresh workspace and authenticated Mongo instance with a new dbpath and loopback port. Bootstrap user administers users, writer limited to isolated synthetic database, monitoring reader has read role only. Actual reader insert denied with Mongo error 13. Real Mongo collections for all ten queue signals, synthetic HTTP endpoints and transient nonprivileged bounded sleep worker; reused synthetic public certificate and backup metadata from E1A. No original DB, production configuration, source UI or app runtime changes.

Executed monitor-outbox.cjs as separate Node processes: init, four samples, list. All 18 indicators checked for uniqueness and health in baseline/recovery. Injected synthetic documents to exercise all ten queue checks and toggled readiness to HTTP 503. Six queue indicators reported QUEUE_BLOCKED with blocked=1 (job_failed, job_lease, rfq_creation, rfq_message, sourcing, verification); four QUEUE_LATE with late=1 (job_late, rfq_offer, rfq_decision, rfq_rejection). Readiness returned HTTP_NOT_READY. Eleven opening events, identical pending event sequence on unchanged fault, eleven recovery events when synthetic faults cleared. Original opening events retained until acknowledged, and independent list matched final pending sequence.

| UTC sample | status | indicators | pending events |
|---|---|---:|---:|
| 2026-11-30T15:47:13.983Z | ok | 18 | 0 |
| 2026-11-30T15:47:15.125Z | critical | 18 | 11 |
| 2026-11-30T15:47:16.249Z | critical | 18 | 11 |
| 2026-11-30T15:47:17.392Z | ok | 18 | 22 |

Five grouped assertions PASS, process exit 0, evidence status PASS_NATIVE_18_SIGNAL. Final independent readback confirmed evidence, worker not-found/inactive/empty FragmentPath, no matching owned mongod processes, ledger mode 0600 and lock absent. CleanupVerified=true; workspace/evidence retained for subsequent E1C testing. Raw evidence was inspected via SSH; summary transcribed here without credentials or business identifiers.

## Boundaries

This is actual Linux sampling, authenticated Mongo read-only enforcement and synthetic fault/recovery, not real worker progress, actual API deployment, genuine TLS/backup qualification, sustained monitoring, E1C ack/crash/lock recovery or external delivery. Only Sample C timer accepted in E1A; integrated scheduling still open. No production activation. Next: native outbox durability/ack/refusal and recovery (E1C), then integrated acceptance (E1D).
