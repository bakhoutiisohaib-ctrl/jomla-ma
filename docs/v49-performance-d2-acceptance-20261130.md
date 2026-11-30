# Performance D2 native lab acceptance ? 2026-11-30

Performance D2 passed twice in the existing iximiuz Ubuntu 24.04 VM after the scoped security acceptance was saved at 77a64987744996c7d792e52a959e23a64da49cd2.

The VM reports 4 CPUs, 10259420 KiB total RAM and kernel 6.12.119. The prepared launcher used Node 24.22.1 and MongoDB 8.0.38. Node archive SHA-256 and the pinned MongoDB signing-key fingerprint/signature checks passed. Source was pinned to the prepared D1 workload commit 568945fe33771317e5c5c50a5cff65fdddd3facf. Git comparison against 77a6498 showed only lab-script changes in backend/frontend, so the application runtime being measured is unchanged.

## Measured results

Each full run used 1000 synthetic products, 40 completed commercial journeys, 80 offers, 40 threads and 200 notifications. Eight trade lanes and four browsing lanes produced 640 expected HTTP results, including 40 required privacy denials. Replay and direct database consistency assertions passed.

| Metric | First run | Final run after cleanup correction |
| --- | ---: | ---: |
| Full workload | PASS, exit 0 | PASS, exit 0 |
| Requests | 640 | 640 |
| Elapsed seconds | 59.009 | 59.011 |
| Peak observed in-flight requests | 12 | 12 |
| Global P95, ms | 83.3 | 89.2 |
| Minimum sampled free RAM, MiB | 8877 | 8826 |
| Peak sampled API RSS, MiB | 283 | 282 |
| Final Mongo resident memory, MiB | 228 | 230 |

Both preliminary smoke runs passed 32 requests and two journeys. Their P95 values were 44.6 and 43.4 ms respectively, with peak in-flight 4.

## Review and cleanup correction

The initial environment lacked xz; xz-utils was installed only in the disposable VM before the launcher proceeded. The first completed workload left its homedir-scoped gpg-agent from public-key signature verification. It was stopped explicitly and a process scan confirmed zero remaining test processes.

The launcher now requires gpgconf and registers an EXIT trap that stops only the gpg-agent associated with its unique temporary gnupg directory. bash -n passed. The final complete smoke/full workload was rerun with this correction. A process scan for both owned D2 workspaces returned no remaining processes, including gpg-agent, API and Mongo. Versioned evidence and disposable tool directories were retained for review.

## Evidence

- [First full result](evidence/v49-performance-d2-20261130/first-lab-result.json)
- [First smoke result](evidence/v49-performance-d2-20261130/first-smoke-result.json)
- [First versions and archive hashes](evidence/v49-performance-d2-20261130/first-versions.txt)
- [Final full result](evidence/v49-performance-d2-20261130/final-lab-result.json)
- [Final smoke result](evidence/v49-performance-d2-20261130/final-smoke-result.json)
- [Final versions and archive hashes](evidence/v49-performance-d2-20261130/final-versions.txt)
- [Final process cleanup](evidence/v49-performance-d2-20261130/final-cleanup.json)

D2 is closed for this short, synthetic, loopback workload in the measured 4-CPU VM. It does not establish internet latency, production sizing, long-duration stability or performance on a smaller VM. The original database and owner preview were not used. V4.9 frontend and production configuration were not changed. The [security report](v49-cap5-security-acceptance-20261130.md) retains the separate 512 MiB OOM-probe qualification and unmeasured exact 1 GiB crossing.
