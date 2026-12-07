# Local operational resilience rehearsal — API crashes and MongoDB outage (2026-11-29)

Status: **scoped local PASS; production resilience remains OPEN**.
Baseline 25442713dae59f8f42998d1265b9826e3a55b1a8. No application runtime, frontend, dependency, original database, VPS, firewall, DNS, or provider change. Existing owner preview remained independent.

## Real process interruption

Independent disposable MongoMemoryServer with WiredTiger and 0.25 GiB cache, synthetic users/product/image, private uploads/logs, dotenv disabled, provider discovery disabled. Actual backend/start.js in four separate child processes, loopback only, synthetic pilot role, external worker mode. Test-only wrapper intercepted the relevant Mongo write, waited for successful real acknowledgement, wrote a private cut marker, and issued SIGKILL to its own child process. No production fault hook or mocked persistence. Parent verified interruption and non-successful process exit, durable partial state, then launched an unmodified application instance through the wrapper without fault mode. Mongo remained running.

1. RFQ creation cut after real conversation upsert but before final RFQ readiness/notification: creating/pending journal, one conversation, zero creation notifications.
2. Fresh process recovered automatically before client retry: same RFQ, one initial message and one notification.
3. Four concurrent identical replays preserved one RFQ/conversation/notification.
4. Decision cut after actual offer acceptance projection, before thread closure/final decision: deciding/pending journal, accepted offer, open conversation, no decision notification.
5. Fresh process recovered automatically: same decision ID and agreement hash, 20 units at 95 MAD = 1900 MAD, one decision message/notification, one offer and closed conversation.
6. Decision replay preserved agreement and no duplicate effects; other buyer denied HTTP 403.
7. Normal shutdown after recovery.
Seven grouped checks passed, parent exit 0. Two hard child terminations, four starts. This is a local process-failure rehearsal, not a host/power failure test.

## Fresh targeted regression

123/123 tests in five suites: rfq_consistency, rfq_message_delivery, rfq_supplier_rejection, supplierVerificationRecovery, jobs. Exit 0, machine-readable Jest evidence retained outside Git. No historical evidence file intentionally overwritten.

## Actual database outage

Separate disposable Mongo instance and new synthetic fixture. Actual start.js API remained running throughout Mongo stop and restart. The test preserved Mongo's temporary data directory, restarted the instance on the same port, and verified the same API PID. Six grouped checks passed, exit 0:
- Initial real RFQ HTTP write completed.
- Mongo stopped: /health/live HTTP 200, /health/ready HTTP 503 with unavailable status.
- Mongo restarted: readiness 200 and automatic reconnection without API restart.
- Previous RFQ raw model snapshot unchanged; same idempotency key replay preserved one RFQ, conversation and creation notification.
- Second buyer created a distinct new request and could not access first buyer's RFQ (403).
- Clean shutdown.
This was a controlled database process stop/restart, not abrupt database process/power loss. No write was deliberately issued during the database outage. No production latency, network partition, replication or crash-recovery durability guarantee.

## Remaining gates

Local resilience scope accepted without runtime changes. Raw test logs, synthetic data and private harnesses retained outside Git. Native Linux service supervision, external worker process failure, host loss, fault/load under sustained concurrency, production Mongo topology/durability, monitoring/alert delivery and operational recovery objectives remain open. No paid resources or production activation. Next independent step: monitoring and operational alerts preparation and verification, then measured capacity tests.
