# Performance D2 — native lab launcher preparation (2026-11-29)

Status: **launcher syntax and refusal guards PASS; D2 native workload OPEN**. Source workload pinned to 568945fe33771317e5c5c50a5cff65fdddd3facf. Existing owner preview remained ready; only test tooling and documentation changed. No paid allocation, original database access, VPS, DNS, UI, service installation or activation.

## Access limitation

Only the owner's Windows Desktop Commander device is online. Browser tab access failed because originating browser context was unavailable. WSL command returned installation/usage rather than a running distribution; Docker CLI and labctl were not found. The separate assistant-side Linux container is Debian 13, Node 22.16.0, no mongod, and GitHub DNS resolution failed. It is not the intended Ubuntu VM. No current iximiuz account quota or running session could be verified. Existing reminder for free allocation remains unchanged. D2 cannot be marked passed.

## New reviewed launcher

backend/scripts/run-performance-d2-lab.sh requires explicit --disposable-lab and refuses non-Linux/x86_64, root, non-Ubuntu-24.04, insufficient host resources, missing tools and AVX. Run only on disposable isolated VM, never the project's VPS. Private fresh workspace; no sudo or system install. Fetch exact D1 Git commit; Node v24.22.1 tar.xz pinned to SHA-256 6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6 from official release page. MongoDB 8.0.38 Ubuntu 24.04 x64 archive selected from official community archive listing for this lab only; detached signature required and isolated GPG keyring with pinned MongoDB 8.0 primary fingerprint 4B0752C1BCA238C0B4EE14DC41DE058A4E7DCA05. No dependency upgrades; npm ci --include=dev, automatic Mongo download disabled. Explicit verified mongod and matching version; dependency errors stop. Then run smoke, validate JSON and exit status, only then lab and validate counts, resources and isolation flags. Retain private logs and sanitized summaries in the printed workspace. No external port, real transactions or production credentials. Runtime compatibility, artifact downloads, signature verification execution, dependency install and entire Ubuntu workflow remain untested. The wrapper is not a production provisioning tool. Do not weaken guards to make it run. Network/egress quota and version availability may block the run.

Verified locally: Git Bash syntax check exit 0; invalid argument refusal exit 2; explicitly requested lab on Windows refusal exit 2. No download took place during these tests. This is not end-to-end bootstrap or native acceptance. No changes to workload code after D1's Windows smoke.

## Next operator action

Open a free isolated Ubuntu 24.04 x64 iximiuz playground (2 vCPU / 4 GiB) when available. Keep the existing separate video CAP probe first if sharing the allocation. Fetch this reviewed launcher from GitHub and inspect before executing, as an unprivileged user. Run bash run-performance-d2-lab.sh --disposable-lab. Stop at the first failure; retain workspace and relevant sanitized output before session expiry. Need real 640/640 expected HTTP results, 40 accepted agreements, 80 offers, 40 threads and 200 notifications and resource evidence for scoped D2 workload acceptance. No paid service authorized.

Sources: https://nodejs.org/en/blog/release/v24.22.1/ ; https://www.mongodb.com/try/download/community-edition/releases ; https://www.mongodb.com/docs/v8.0/tutorial/verify-mongodb-packages/ ; https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-ubuntu-tarball/ .


## 2026-11-30 execution follow-up

Native smoke and full workloads now passed twice. The homedir-scoped gpg-agent is stopped by an EXIT trap, verified by the second complete run and process scan. See [D2 acceptance report](v49-performance-d2-acceptance-20261130.md).
