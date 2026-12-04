# Local operator monitoring — phase A (2026-11-29)

Status: **PASS within local, one-shot monitoring scope; continuous monitoring and delivery OPEN**.
Baseline 1fdf921f343ccf41a51fda2007dfb5787648efce. Added standalone ops/pilot/monitor.cjs with explicit numeric port and absolute local disk path, no application imports, environment secret loading, Mongo access or external provider. Built-in HTTP client connects to IPv4 loopback only; independent liveness/readiness requests require expected status, content type and one-field JSON contract. Refuses redirects, invalid/oversized payloads and hangs. Read-only statfs available blocks and OS memory samples; warning/critical thresholds as documented. Output contains only fixed labels/codes and numeric measurements; no paths, raw response or exception text. Unknown resource samples cause critical overall status. Exit codes 0/1/2. No scheduler, file deletion, auto-restart, notification recipient or live alert delivery configured.

## Verification

- 54/54 tests, 3/3 suites: pilotMonitor, pilotOperations, preflight. Exit 0. Includes actual loopback HTTP fixtures, contract validation, timeout, closed listener, thresholds, unavailable samples and CLI redaction. No claim of full-suite retest.
- Actual independent disposable Mongo/Node lifecycle exercise: four monitoring observations, all expected health classifications: healthy (ok/ok), Mongo stopped (ok/critical), Mongo restarted with same API PID (ok/ok), API stopped (critical/critical). Underlying six grouped transaction and outage checks passed; process exit 0. Private evidence retained. Host disk alert remains independent of API status.
- Read-only owner preview sample: both endpoints 200; disk unavailable fraction 92.6% (critical); non-free host memory 78.3% (below warning). Independent Windows disk query reported 18,770,280,448 free bytes. No cleanup or alteration. Single-sample measurements are not production capacity evidence.
- Native Linux and pinned Node runtime, real service identities, external reachability, scheduled execution, CPU/cgroup metrics, queue/worker monitoring, backup freshness, TLS, deduplication and actual delivery remain open. No cost or production activation.

Next: phase B operational worker/queue and alert continuity, then measured capacity. Do not start large load tests on the owner's constrained disk without separate review. No UI changes or original database access.
