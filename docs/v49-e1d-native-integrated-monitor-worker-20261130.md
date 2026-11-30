# E1D — native scheduled monitoring and real worker — 2026-11-30

Status: **PASS scoped disposable Linux operational monitoring acceptance; E1A–D lab scope CLOSED.** Broader production qualification and alert transport remain OPEN.
Parent: 3e598d8ec6d1922b7f61d2137791dbf37e5679cc. Application source: 177b3ea31fb88cd6b60bbd8b824f7a7c6fdf1a57, clean checkout. Node 24.22.1, MongoDB 8.0.38, backend lockfile matched D2 dependencies. Existing iximiuz Ubuntu 24.04, kernel 6.12.119, systemd 255.4. No production changes.

## Failure and correction
First integrated attempt: authenticated Mongo reader denied write (13); worker progress timed out. Journal identified EACCES reading dotenv/package.json from the root-owned disposable copy of D2 node_modules. Cleanup completed, exit 1. Corrected only staged code/dependency read and directory traversal permissions, preserving root ownership and removing group/other write permission. Verified both temporary service identities could read required package files and monitor could not write them. No source or security-policy changes. Fresh workspace and same test logic rerun.

## Final acceptance
Real application worker entry backend/workers/worker.js executed as a dedicated temporary unprivileged identity in a transient systemd unit. Separate dedicated monitor identity, authenticated loopback-only fresh Mongo instance with reader and writer roles, protected temporary environment files, read-only staged source, isolated writable paths. Monitor used the unchanged monitor-outbox.cjs with transient timer OnActiveSec=1s, OnUnitInactiveSec=2s, AccuracySec=100ms. IP deny-any/allow-loopback configured and read back; not an independent network enforcement test. Unlike Sample C alone, integrated monitoring requires loopback HTTP/Mongo and therefore uses AF_UNIX/AF_INET/AF_INET6 rather than PrivateNetwork=yes. The reviewed production launcher/flock/release pin and production unit were not executed.

Seven grouped checks passed:
1. Actual Mongo read-only account denied insert, code 13.
2. Real worker processed visual_index_product job for synthetic owner and absent product; succeeded, attempts=1, reason=product_removed; lease token removed. No provider call or real product mutation.
3. Timer sample: 18 distinct healthy checks, zero events.
4. Synthetic HTTP readiness set to 503 and real worker stopped; two incident events, subsequent sample retained the identical pending sequence.
5. Restarted real worker; second independent job succeeded, attempts=1, reason=product_removed; lease token removed.
6. HTTP readiness restored; scheduled sample returned healthy with four pending events (two original openings and two recoveries). Read back persisted ledger matched.
7. Timer and worker stopped; independent journal confirmed two worker_started and two worker_stopped records with drained=true. Mongo child exited.

| UTC sample | state | checks | pending | worker | readiness |
|---|---|---:|---:|---|---|
| 15:54:46.690 | ok | 18 | 0 | WORKER_SERVICE_RUNNING | HEALTH_OK |
| 15:54:49.946 | critical | 18 | 2 | WORKER_NOT_LOADED | HTTP_NOT_READY |
| 15:54:53.184 | critical | 18 | 2 | WORKER_NOT_LOADED | HTTP_NOT_READY |
| 15:54:56.429 | ok | 18 | 4 | WORKER_SERVICE_RUNNING | HEALTH_OK |

Actual monitor properties: User=jomla-monitor, NoNewPrivileges=yes, ProtectSystem=strict, ProtectHome=yes, empty CapabilityBoundingSet, RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX, IPAddressAllow=127.0.0.0/8 ::1/128, IPAddressDeny=::/0 0.0.0.0/0. Final result PASS_NATIVE_INTEGRATED_TIMER_WORKER, exit 0. Final readback: all three unit names not-found/inactive/empty FragmentPath, temporary root and users removed, no matching owned Mongo process, two drained=true shutdown logs. Raw evidence and test harness retained in isolated lab; this report records the observed summary.

## Boundaries and handoff
E1A (87054db), E1B (fdcbff4), E1C (3e598d8), E1D are accepted within their stated lab scopes. Job progress was checked directly in Mongo, not a new continuous heartbeat metric. The two worker jobs exercise the local missing-product branch, not image embedding or AI providers. HTTP health, certificate and backup metadata synthetic. No sustained run, real TLS/backup qualification, exact production launcher installation, off-host notification delivery, or host power-loss acceptance. The temporary service/timer wiring is test-only, not an installed production configuration. E2 native backup/restore is next; no deployment authorized.
