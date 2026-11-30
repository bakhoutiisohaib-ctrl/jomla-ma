# E1A — native host monitoring and timer acceptance — 2026-11-30

Status: **PASS within synthetic Sample C service/timer scope. E1 overall OPEN.**
Source: `177b3ea31fb88cd6b60bbd8b824f7a7c6fdf1a57`. Existing iximiuz disposable Ubuntu 24.04 VM, kernel 6.12.119, systemd 255.4-1ubuntu8.18; reused pinned Node v24.22.1 from D2. No application code, frontend, production host, DNS or original database change.

## Execution, failure and correction

Preflight found worker/monitor unit names unloaded and inactive, no existing jomla-monitor user/group, sufficient disk. Copied the reviewed Sample C module and rendered its existing service/timer examples in a fresh root-owned temporary directory; synthetic public X.509 certificate (90 days) and explicitly synthetic matching backup metadata (no actual backup claimed). Timer test substituted OnActiveSec=1s, OnUnitInactiveSec=2s, AccuracySec=100ms to observe repeated activations without enabling any service at boot.

Initial syntax verification passed, but the harness's temporary DynamicUser=yes adaptation failed the expected absent-worker classification: WORKER_SAMPLE_FAILED (unknown), with CPU/certificate/backup ok. Overall critical fail-closed; assertion exit 1; all three units not-found/inactive, temp root removed. Direct systemctl as laborant returned LoadState=not-found, ActiveState=inactive, SubState=dead, MainPID=0, exit 0. Controlled systemd-run comparisons retained PrivateNetwork=yes, AF_UNIX-only, NoNewPrivileges=yes and empty capability set: static nobody/nogroup returned those same properties, exit 0; dynamic jomla-monitor returned "Transport endpoint is not connected", exit 1. The underlying D-Bus mechanism was not isolated further. DynamicUser was a test adaptation, not a setting in the existing reviewed template.

Corrected the harness to provision a temporary dedicated static jomla-monitor user/group, with no home or login shell, matching the original template. Reused exact source and fixtures. No protective setting was removed from the template. systemd-analyze verify passed again. Started only a synthetic bounded sleep worker using nobody/nogroup; real timer ran three times. Stopped timer, service and worker, sampled again.

## Observed final samples (UTC)

| checkedAt | overall | worker code | CPU busy % | cert days | backup age h |
|---|---|---|---:|---:|---:|
| 2026-11-30T15:43:42.020Z | critical | WORKER_NOT_LOADED | 0.2 | 89 | 0 |
| 2026-11-30T15:43:44.177Z | ok | WORKER_SERVICE_RUNNING | 1.0 | 89 | 0 |
| 2026-11-30T15:43:47.260Z | ok | WORKER_SERVICE_RUNNING | 0.3 | 89 | 0 |
| 2026-11-30T15:43:50.435Z | ok | WORKER_SERVICE_RUNNING | 1.0 | 89 | 0 |
| 2026-11-30T15:43:52.409Z | critical | WORKER_NOT_LOADED | 0.5 | 89 | 0 |

All five CPU/certificate/backup states ok. deliveryConfigured=false for every sample. Three distinct timer samples verified, with critical before/after. Actual unit properties:

```
Result=success
CapabilityBoundingSet=
User=jomla-monitor
Group=jomla-monitor
DynamicUser=no
PrivateNetwork=yes
ProtectHome=yes
ProtectSystem=strict
NoNewPrivileges=yes
RestrictAddressFamilies=AF_UNIX
```

Observed timer monotonic settings: OnUnitInactiveUSec=2s, OnActiveUSec=1s, AccuracyUSec=100ms. Final cleanup readback for all three units LoadState=not-found, ActiveState=inactive, FragmentPath empty. Dedicated temporary user/group and temporary root absent; E1_CLEANUP=1, E1_EXIT=0, remote process exit 0. A redundant cleanup stop of the already collected worker reported unit not loaded; final readback confirmed absence.

Raw evidence.json and samples.jsonl retained in the isolated lab workspace; table and unit properties transcribed from actual remote result. This is not actual production worker progress, real certificate/backup qualification, five-minute production cadence, integrated A/B/D scheduling, durable Linux outbox testing or off-host notification delivery. Those remain OPEN. No release/deployment authorized by this result.
