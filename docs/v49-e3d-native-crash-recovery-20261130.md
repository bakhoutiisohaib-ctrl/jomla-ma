# E3D — integrated native process-crash recovery — 2026-11-30

Status: **PASS scoped native lab resilience; E3A–D lab scope CLOSED.** Long-duration and production qualification remain OPEN.

Source e2b28d85fbda299e6d20667a4038803df44bc0cb, exact backend archive exported into a new isolated workspace on existing iximiuz Ubuntu 24.04, kernel 6.12.119. Pinned Node 24.22.1 and MongoDB 8.0.38 from D2. Backend lockfile matched, backend .env absent. Actual backend/start.js and workers/worker.js; fresh loopback WiredTiger database and synthetic trade fixture. Runtime env cleared by env -i, provider credentials empty and discovery disabled. No original DB or owner preview.

## Native abrupt database failure and commercial recovery

Actual mongod spawned by the harness (not a stop simulation), dedicated dbpath, loopback only, 0.25 GiB WiredTiger cache. Actual API created a synthetic RFQ; snapshot and completed journal recorded. Sent SIGKILL only to owned Mongo child and awaited signal exit. API remained same PID; live HTTP 200 and readiness HTTP 503. A second buyer's actual RFQ POST during the outage returned HTTP 500, not successful (recorded explicitly; generic error UX, not a 503 response for that business route). Restarted Mongo with same port and dbpath. Journal confirmed "Detected unclean shutdown - Lock file is not empty". API readiness automatically returned 200 without API restart. Original RFQ deep-equal, replay kept same identity and single creation notice/conversation. Retried outage request with same key, got 201 and a distinct new RFQ; repeat returned same ID. Exactly two RFQs, one thread/notice for each checked request, cross-buyer denial 403.

## Native active worker failure and lease recovery

Two actual background jobs created using server-only enqueueJob, duplicate enqueue returned same job identity. Actual worker entry and actual visual_index_product handler, synthetic missing-product branch only; test wrapper paused after handler returned product_removed, before queue completion. Parent verified running state, attempts=1, lease token and no finishedAt, then killed only the owned worker child via SIGKILL. Confirmed durable running row and unchanged lease. Started unmodified worker entry, real elapsed lease expiry (5000 ms lease setting), no clock mock or forced expiry:
- maxAttempts=2: recovered and completed on attempt 2, product_removed result.
- maxAttempts=1: terminal failed with WORKER_LEASE_EXPIRED, attempts=1.
Both cleared lease token/worker ID/expiry; completeJob with the original stale token returned false and left final record deep-equal. Exactly two jobs. Both replacement workers stopped normally; independent journal/stdout readback confirmed drained=true.

## Verification and preservation

Nine grouped assertions PASS, process exit 0, all seven owned process starts exited (two Mongo, one API, four workers). Independent evidence readback and process scan confirmed no remaining mongod or owned API/worker processes. Smoke regression on exact source: 32/32 expected HTTP outcomes, two commercial journeys, P95 44.3 ms, exit 0. Final post-smoke scan confirmed absence of owned processes. E3C targeted regression 123/123 at this exact source's application/test baseline is recorded separately; not rerun here. No runtime, UI, dependency or production changes.

Exact executed harness preserved as [verify.cjs](evidence/v49-e3d-20261130/verify.cjs), Git blob 8989c60a2627dc42100414c5bb332666ff2e3c71. To reproduce in a disposable Linux environment only, export source e2b28d85fbda299e6d20667a4038803df44bc0cb backend into a fresh private workspace, install matching locked dependencies, copy this harness to a fresh sibling drill/verify.cjs (beside backend/), verify no backend/.env, and run with pinned Node and an absolute pinned mongod binary under env -i PATH=<pinned-node-dir>:/usr/bin:/bin HOME=<lab-home> TMPDIR=/tmp. Harness creates its own dedicated dbpath and directories, starts and kills only its children. Do not execute inside original runtime/data directories. Machine-readable measured summary adjacent. No keys, tokens, real user data or raw private database committed.

## E3 lab closure and remaining obligations

E3A 179-second workload 1200/1200; E3B 238-second workload 960/960, bounded resource trends; E3C API crash 7/7, controlled DB outage 6/6, regression 123/123; E3D abrupt DB/worker recovery 9/9 and smoke 32/32. These are separate scoped native laboratory observations, not a prolonged concurrent fault soak. E3D manually restarted owned child processes, so native service supervisor automatic restart not established by this test. Actual worker branch has no external provider/side-effect; no guarantee of exactly-once external effects. HTTP 500 on outage business route remains an operational UX refinement candidate, not a success response or demonstrated data loss. No physical host loss/power failure, partition, replica-set failover, production load sizing, hours/days resource-leak proof, RTO/RPO, live provider or production release claim. E4 actual Google/SMS integration verification next, with owner/provider prerequisites. V4.9 remains unchanged.
