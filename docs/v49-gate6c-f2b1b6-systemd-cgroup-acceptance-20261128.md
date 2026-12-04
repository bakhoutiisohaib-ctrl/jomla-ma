# Gate 6C.3B.1B.6 — actual systemd/cgroup-v2 acceptance

**BLOCKED_ENVIRONMENT — GitHub-hosted job not started; Linux runtime acceptance remains unexecuted.** Baseline a7a6f7690def297446ab62ffe9b2d09d1b254ced. This gate is deliberately not marked PASS based on Windows-only checks.

## Candidate limits and lifecycle

The uninstalled lab unit now specifies MemoryHigh=768M as the pressure/throttling boundary, MemoryMax=1G as the hard memory ceiling, MemorySwapMax=0, CPUQuota=100% (one CPU), and TasksMax=24. OOMPolicy=kill must expose memory.oom.group=1; KillMode=control-group, TimeoutStopSec=3s, SendSIGKILL=yes, RuntimeMaxSec=55s, and Restart=no define termination and restart behavior. These settings are a test candidate, not an approved production sizing decision.

The fail-closed preflight now checks the actual unit cgroup path, current process membership, controller availability and all six cgroup values. Policy fixture tests reject missing, unlimited, malformed or over-budget values.

## Remote acceptance harness

Added a temporary, root-only harness for a GitHub-hosted Ubuntu 24.04 VM. It installs the candidate unit only in /run/systemd/system, stages binaries/scripts under /opt/jomla-video-lab, generates synthetic MP4/WebM fixtures, runs the existing Node worker as UID 61002 and FFmpeg under UID 61001, then removes all lab paths. It refuses pre-existing paths and dedicated test UIDs. It does not modify the app, VPS, DNS, public ports, or database.

Planned assertions:
1. Actual systemd service and cgroup values while the worker is active.
2. Successful MP4 and WebM normalization; malformed and over-duration input rejected.
3. pids.max refusal at 24 tasks.
4. Four parallel CPU burners throttled by CPUQuota=100%.
5. A bounded 1.25 GiB synthetic allocation triggers the 1 GiB cgroup OOM policy and kills its child too.
6. Main-process crash with a SIGTERM-ignoring child; KillMode=control-group must reap the child.

The workflow has read-only repository permission, no secrets, persist-credentials=false, pinned official actions, a 20-minute job timeout and a seven-day sanitized evidence artifact. GitHub documents standard public-repository ubuntu-24.04 runners as fresh VMs with 4 CPUs and 16 GB RAM: https://docs.github.com/en/actions/reference/runners/github-hosted-runners.

## Verified locally on Windows

- video-cgroup-preflight.py --self-test: 23/23 policy fixtures.
- Python compilation: all three new/updated probe scripts passed.
- Static contract checks: PASS.
- git diff --check: PASS.
- Actual systemd/cgroup runtime, systemd unit verification, CPU throttling, pids enforcement, OOM group kill and service crash cleanup: **not run locally** because the connected Windows machine has no WSL or Docker. The GitHub-hosted run is required before acceptance.

Official semantics: MemoryHigh/MemoryMax, CPUQuota and TasksMax are mapped by systemd to cgroup controllers; OOMPolicy=kill sets memory.oom.group=1 so the kernel treats the service as one workload. References: https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html and https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html.

## Gate boundary

No worker service is installed or enabled on the user's machine or VPS. No application route or upload capability is connected. No customer data is processed. Even a successful hosted-VM test is a scoped candidate acceptance only; a separately approved production-host compatibility/security review, durable admission control, storage ownership, and full product acceptance remain open.

## Pre-CI review corrections

Integrated the previously required runtime manifest and staged its module; fixed missing unit arguments in systemctl queries; scoped journal evidence to the actual invocation; moved synthetic fixtures into the owned lab root; checked socket readiness and synchronized the SIGTERM-ignoring child before the parent crash. Policy self-test and Python compilation repeated successfully. This is a test candidate, not Linux acceptance.

## Hosted-runner blocker (2026-11-28)

Candidate commit fa24206869fc52cceb7524d7a5e013b29168e642, run 46151241509, job 140998132528: GitHub returned completed/failure with runner_id=0, no runner name, and zero steps. Public job annotation: The job was not started because your account is locked due to a billing issue. No job logs were available. This is an infrastructure blocker, not a measured code failure or acceptance. The local Windows machine has no active hypervisor or usable WSL distribution reported. No local Linux installation or VPS change was attempted. Existing uncommitted harness edits are preserved. Resume on a dedicated disposable Ubuntu/systemd cgroup-v2 VM or rerun the reviewed candidate after GitHub account recovery; capture actual results before closure.

Evidence: https://github.com/bakhoutiisohaib-ctrl/jomla-ma/actions/runs/46151241509/job/140998132528

## Harness hardening while runtime remains blocked

Preserved and reviewed the existing local start_real simplification. Added a host writable-cgroup check, refusal of preassigned lab UID/GID, exact probe service membership, invocation-specific acknowledgment handshake (prevents fast probes from racing evidence capture), and cleanup-before-PASS enforcement. Stop failure, populated cgroup, or native survivor prevents removal of lab paths and successful evidence. Seven portable mocked control-flow regression tests passed; these are not live systemd tests. Added their execution to the candidate workflow. Python syntax 4/4 and policy fixtures 23/23 passed. Independent Linux container: PID1 supervisord, cgroup2 read-only; exact Git blob c54f4148fe56a1fb56a7131c53a6c76bab67d118 reproduced 23/23 fixture PASS and live refusal exit 125. Real systemd resource enforcement remains unexecuted. No service, VPS or customer upload activated. Reference: https://www.freedesktop.org/software/systemd/man/255/systemd.exec.html (INVOCATION_ID).

## Alternative disposable Ubuntu VM and mount check

Reviewed existing local follow-up: statvfs read-only mount flag plus access check; two new mocked tests. Harness 9/9 and policy fixtures 23/23 PASS on Windows. GitHub run 46151653024 also never started due to the billing lock. Alternative candidate: a disposable Ubuntu 24.04 x86-64 VM with root, PID1 systemd, writable cgroup-v2 memory/cpu/pids controllers, adequate memory (4 GiB recommended) and at least two CPUs. iximiuz Labs advertises 2 CPU/4 GB free playgrounds, limited daily runtime and network egress; actual VM eligibility and package access not yet verified. Use only public reviewed source and synthetic fixtures, no customer data, credentials, application deployment or production VPS. Obtain the exact reviewed commit, install prerequisites only on the disposable VM, run both portable test suites, systemd-analyze verify, and the root lab harness. Preserve output, commit SHA and exit status; do not accept if any check fails. Provider: https://labs.iximiuz.com/playgrounds/ubuntu-24-04 and https://labs.iximiuz.com/pricing.

## Independent VM attempt 1 (owner-provided terminal evidence)

iximiuz Ubuntu 24.04 playground: Linux 6.1.193 x86_64, PID1 systemd, root via sudo, writable cgroup2 with cpu/memory/pids, 3.9 GiB RAM and 2 CPUs. Packages installed, commit af15bf4 verified, 9/9 regression and 23/23 fixtures passed; systemd-analyze verify reportedly returned no output. Live harness exited 1: systemctl reset-failed jomla-video-lab.service reported Unit not loaded; no acceptance JSON. This is a runtime harness failure before resource enforcement, not a resource-limit result. Corrected both launch paths to verify LoadState and FragmentPath, reset only failed units, and use synchronous Type=exec startup; added failure status/journal diagnostics before cleanup. Six new mocked regression cases passed (15/15 total); policy 23/23. Real VM rerun pending. Source: https://www.freedesktop.org/software/systemd/man/255/systemd.unit.html (unit garbage collection).

## Follow-up hardening after the independent VM time quota expired

Baseline 3ea4639bf1ea28ae39448c46a504278c0fc5ebfe. Fresh Windows baseline harness 15/15, policy fixtures 23/23. The latest hosted run 46159242769 failed before any job steps; GitHub job 141022622127 has no steps or logs. Earlier runs were blocked by billing. The independent iximiuz Ubuntu playground currently displays 0 minutes remaining and no running/stopped runs. No corrected live rerun evidence exists. Do not start paid resources or use the original VPS as a workaround.

Review found three additional harness risks: shadowing an existing systemd definition outside the lab directory, exposing a partially written child PID marker, and signalling already-reaped CPU-probe children. Added fail-closed existing-unit inspection (including --all because systemctl show suppresses empty properties by default), dangling-path detection, atomic PID marker publication and removal of reaped children from the cleanup list. Added four portable tests. First test run 18/19 with one Windows-only mock error (os.fork absent); corrected the mock, retested, then reviewed and added the --all assertion. Final portable harness 19/19 and policy fixtures 23/23 PASS. Python AST syntax 4/4 PASS before final one-line command correction; final tests import and execute corrected scripts. These are mocked/fixture tests, not resource enforcement. Reference: https://www.freedesktop.org/software/systemd/man/latest/systemctl.html.

Gate remains BLOCKED_ENVIRONMENT. Resume the exact latest reviewed commit on a fresh eligible disposable Ubuntu VM when available. No systemd service installed, no deployment, no customer upload, no original database or approved visual reference changed. Existing code and historical lab evidence remain intact. No further live acceptance can be claimed without an actual runner.


## 2026-11-30 live acceptance follow-up

The corrected candidate passed the scoped native systemd/cgroup acceptance. The OOM stress method was revised to use a stricter 512 MiB probe ceiling because the original 768 MiB high threshold throttles before a 1 GiB crossing within the test duration. Actual video limits remain 768 MiB high / 1 GiB hard. Exact 1 GiB OOM crossing is not claimed. See [CAP.5 report and evidence](v49-cap5-security-acceptance-20261130.md).
