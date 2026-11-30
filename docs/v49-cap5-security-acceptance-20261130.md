# CAP.5 and native security acceptance ? 2026-11-30

Reference source: f38810135df803595447b91eedec8ceec85c370c, feat/v49-ui-integration.

CAP.5 identified and corrected the supervisor capability loss on Ubuntu 24.04, systemd 255.4-1ubuntu8.18, kernel 6.12.119. The disposable worker acceptance completed all nine recorded cases on the corrected source. Gate 6C.3B.1B.6 is closed within the explicit live lab scope recorded here. The OOM validation uses a stricter synthetic ceiling; the exact 1 GiB crossing is not claimed.

## Root cause and controlled comparisons

CAP.4R retained effective/permitted 0x400e1 through fork/exec and chroot, changed UID/GID to 61001 successfully, then had zero effective/permitted capabilities.

CAP.5 measured 0x40061 at Broker entry, before Popen, at actual child entry, after parent-death setup, before/after libseccomp initialization, before chroot, and after setgroups/setgid. The missing bit is CAP_SETUID. Popen and libseccomp did not cause the already-observed loss.

Controlled systemd comparisons reproduced the loss by adding User=root with the seccomp-producing protections. User=root with ProtectSystem, ProtectHome, ProtectControlGroups or PrivateNetwork individually retained 0x400e1. User=root with ProtectKernelTunables, ProtectKernelModules, RestrictAddressFamilies or RestrictSUIDSGID individually yielded 0x40061. Standard Broker imports individually retained the original mask in the control. A direct setresuid(0,0,0) control retained it.

systemd v255 exec-invoke.c, around lines 4859?4926, sets keep_seccomp_privileges when applying a configured user with seccomp and drops CAP_SETUID unless it is requested in the ambient set. The live comparisons match that execution path. Source: https://github.com/systemd/systemd/blob/v255/src/core/exec-invoke.c

The lab unit now uses the system manager's default root identity. Broker still requires effective UID 0. The harness verifies all four UID values are zero, effective/permitted/bounding masks are exactly 0x400e1, NoNewPrivs=1 and Seccomp=2 before native jobs. No ambient capability was added.

## Other compatibility corrections

- libgcrypt emitted ?Warning: using insecure memory!? under the original syscall allow list. Permitting mlock/munlock with a hard RLIMIT_MEMLOCK of 65536 removed that failure. Native tests require successful 4 KiB lock/unlock and denied 128 KiB lock. Network, write, fork, UID elevation, inherited-descriptor and limit-raising refusals still pass. Final Broker rejects native stderr as before.
- FFmpeg 6.1.1 reports 1958333 microseconds for the last timestamp of 48 frames at 24 fps. The Broker accepts only the final frame timestamp or frame-end time within 2 microseconds, and publishes canonical frame-count duration of 2000000. Frame, time, input and output bounds remain enforced.
- Cleanup clears the owned service's failed state before removing its definition. This prevents the following run from refusing the stale failed/not-found state while retaining the refusal of unrelated or unconfirmed definitions.

## Executed validation

| Validation | Actual result |
| --- | --- |
| Portable harness regression | 21/21 PASS, including missing-capability/protection and failed-state cleanup regressions |
| Cgroup policy fixtures | 23/23 PASS |
| Backend video container/worker tests | 57/57 PASS in two suites |
| Native isolation | PASS; UID 61001, denied network/read/write/proc/fork/elevation, 15 admitted threads, hard CPU kill, parent/unsafe-jail refusals, MP4/WebM decode |
| Native systemd acceptance on final source | PASS, nine result records |
| Source provenance | Five native-tested source files match local SHA-256 values |
| Cleanup | Owned /opt and /run lab paths absent; unit not-found/inactive |

The nine systemd records cover effective candidate limits, valid MP4/WebM conversion, invalid and overlong rejection, pids.max=24 refusal, CPUQuota throttling, whole-group OOM at a stricter 512 MiB synthetic probe ceiling, and orphan kill after supervisor crash. The actual video unit remains MemoryHigh=768 MiB, MemoryMax=1 GiB, swap=0, TasksMax=24, CPUQuota=100%, RuntimeMaxSec=55s.

The OOM-only probe uses MemoryHigh=MemoryMax=512 MiB, with the installed values checked. This is a stricter synthetic test profile. Initial allocations at the original 768 MiB high / 1 GiB hard profile were throttled and timed out before reaching the hard boundary; those attempts are not OOM passes. The stronger 512 MiB result does not claim a measured 1 GiB crossing.

## Evidence and remaining boundary

- [Final-source systemd results](evidence/v49-cap5-20261130/security-final-source.json)
- [Isolation results](evidence/v49-cap5-20261130/isolation-final2.json)
- [Source SHA-256 manifest](evidence/v49-cap5-20261130/source-hashes.json)

The isolation result precedes an explanatory comment added to the launcher; executable logic is identical. The final-source systemd result and hash manifest cover the final launcher including that comment.

An extended exact-threshold experiment was stopped after sustained MemoryHigh throttling. Its 1 GiB crossing was not measured. The reviewed acceptance uses the tighter 512 MiB OOM test plus actual candidate-limit readback and observed high-limit throttling. This changes the original stress-test method, not the video worker resource policy. Performance D2 may proceed after GitHub synchronization of this scoped acceptance. Production-host qualification, customer upload enablement, providers, physical-device and broader release acceptance remain separate. This phase changes lab tooling only; the V4.9 frontend and production environment are untouched.
