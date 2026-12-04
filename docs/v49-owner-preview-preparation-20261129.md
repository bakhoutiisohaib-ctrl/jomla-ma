# Owner preview preparation — 2026-11-29

Status: **local preview prepared and smoke-tested; owner acceptance OPEN**.
The checked-out source was 9b33bccf785f9cd096a7a2f9eb8a6a0fe2a0009d; production-build JS main.7043c9d5.js was reused from the prior accepted runtime. No application source, UI, dependencies, original database, VPS, DNS or release settings were changed.

## Preview scope

- A separate private launcher outside the repository serves the actual React production build and Express app on 127.0.0.1:5055 only.
- Dedicated disposable MongoMemoryServer database, isolated uploads/logs/private recovery mailbox, fresh session secret, project dotenv suppressed, external discovery disabled.
- Twelve synthetic public products across three stores and three published synthetic wholesale offers; generated illustrations explicitly marked DEMO, not real merchandise or supplier evidence. One demo buyer and three suppliers; no fabricated verified-review or verified-supplier claims.
- Visual indexing was invoked for all seeded products; isolated job worker started for subsequent owner testing. No live provider or video activation. Google and phone method discovery returned false for both.
- Preview lifecycle is temporary; test data are not production records. A private stop-request file is supported by the launcher. Raw private logs, screenshots and runtime data remain outside Git.

## Actual verification

- 13/13 HTTP probes: readiness, root/login/buyer/supplier/detail document routes, catalog/detail/media/opportunities APIs, and three missing API/upload/static paths correctly returning 404.
- Catalog API returned exactly 12 seeded products; database held three stores and three offers.
- Actual isolated Chrome smoke 4/4: market (12 cards, at least one decoded product image), detail, offers page and login form. Desktop viewport: 1265px content and scroll widths on each; zero captured runtime exceptions. Four screenshots captured, not visually reviewed. This is not a fresh commercial workflow or full regression acceptance.
- Listener independently confirmed loopback-only and health ready. Owner still needs to inspect visual fidelity, usability, account workflows and physical device behavior. Node emitted a nonfatal localstorage-file warning.

## Linux video remains blocked

Owner-provided iximiuz Ubuntu 24.04 / kernel 6.1.193 terminal results: preliminary harness 19/19, policy fixtures 23/23, live cgroup preflight passed. Actual broker rejected at native credential drop (setuid EPERM). Standalone and 11 separate systemd probes succeeded; NoNewPrivileges plus limited capabilities passed, but addition of any of four tested seccomp-related restrictions reproduced failure: CapEff/CapPrm 0x400e1 -> 0x40061 (CAP_SETUID removed). These are reported terminal observations, not independent agent-run Linux verification. No runtime security rule changed. Prior stale failed unit was explicitly reset only after absence of definition was checked. Root cause of capability loss in that environment not yet proven; no PASS for real systemd acceptance. Free quota exhausted; next planned independent probe on kernel 6.12 after reset, before downloading project. No paid resource or VPS use.

Remaining: owner/physical review, live Linux/video, real external providers and production operations/backup/restore/security/load/monitoring/pilot. Gate 6 and release remain OPEN.