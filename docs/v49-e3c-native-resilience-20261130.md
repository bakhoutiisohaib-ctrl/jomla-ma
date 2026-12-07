# E3C — native Linux API crash and MongoDB outage recovery — 2026-11-30

Status: **PASS scoped native process-failure and controlled database-outage acceptance; E3 overall OPEN.**
Source 8a57d59386ca37c07fa5d9eba8d491eea44b4917. Fresh isolated workspace exported on existing iximiuz Ubuntu 24.04 VM, kernel 6.12.119, Node 24.22.1 and MongoDB 8.0.38 pinned from D2. Backend lockfile matched; no backend .env. Reused reviewed November 29 Windows fault harnesses, replacing only their source-root paths with the isolated Linux workspace. Runtime environment sanitized, providers disabled; independent synthetic Mongo instances, loopback API, private media/log directories. Original database and owner preview not used.

## Native API failure — 7/7 grouped checks PASS

Actual backend/start.js child processes, actual Mongo writes. Test-only wrapper intercepts successful Mongo acknowledgements and kills only its own API process with SIGKILL at two controlled boundaries. Creation cut after real conversation upsert before readiness/notification; durable creating/pending journal, one conversation, zero creation notifications. Fresh API process automatically completed original request before retry. Four simultaneous identical client replays retained one RFQ/thread/notice. Decision cut after real offer acceptance projection before thread closure and final decision; deciding/pending journal, accepted offer, open conversation, zero decision notifications. Fresh API process automatically recovered the same decision ID and agreement hash, 20 units at 95 MAD = 1900 MAD, one decision message and notice. Replay unchanged; cross-buyer HTTP 403. Normal shutdown. Two hard kills, four API starts; exit 0.

## Native controlled MongoDB outage — 6/6 grouped checks PASS

Separate isolated instance and synthetic fixture. Real API created RFQ before the outage. Mongo stopped with data directory retained; API stayed alive, liveness 200 and readiness 503. Mongo restarted on same port, readiness recovered to 200 with same API PID. Original RFQ deep-equal, replay preserved one RFQ/conversation/creation notice. New buyer created distinct RFQ, cross-buyer access 403. Clean shutdown, exit 0.

## Regression failure and correction

Initial Jest invocation omitted the project's existing --experimental-vm-modules option and produced Mongo client metadata rejection. jobs.test.js also used the mongodb-memory-server 8.x default ephemeralForTest storage engine, unavailable in MongoDB 8.0.38. Initial run reported 123 failed tests across five suites (setup failures, not evidence of 123 separate product defects). Re-ran with the existing package.json test-command option and changed only jobs.test.js fixture initialization to explicit WiredTiger, consistent with the other four suites. No dependency or runtime change.

Corrected native regression: 123/123 PASS, five suites (rfq_consistency, rfq_message_delivery, rfq_supplier_rejection, supplierVerificationRecovery, jobs), zero failures, exit 0, Jest time 17.312 s. Tested jobs.test.js blob 38c881f2a67e3d63056da1ec6017cfdff386bcd8. Independent evidence readback confirmed both drill results, regression counts, absence of mongod and owned Node processes in lab, and no backend .env. Raw reports and logs retained in isolated lab, machine-readable summary committed without credentials.

## Limits

API process crashes occurred during acknowledged partial commercial writes; database stop was controlled after a completed write, not abrupt Mongo SIGKILL, a write during outage, host/power loss or network partition. No native service supervisor automatic restart assertion in this drill: parent starts a fresh API and application journal recovery is automatic. No external worker crash during active job, production topology, long-duration concurrent fault load, production RTO/RPO or actual delivery guarantee. These obligations remain open; E3D must account for them. V4.9 and production unchanged. No release/deployment authorized.
