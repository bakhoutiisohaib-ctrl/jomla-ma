# Pilot operational security review — 2026-11-29

Status: **scoped local PASS; native host and release acceptance OPEN**.
Baseline 18f3b33d4083b11fc4336209cea02938553b9d04. The existing owner preview remains running and was independently checked ready. All security tests and startup smoke used disposable state; no original database, private environment, VPS, DNS, firewall, public port, paid provider or UI change.

## Fresh regression evidence

- 74/74: security, admin, pilot_security, requestParserSecurity (4 suites).
- 83/83: mediaPrivacy, mediaRateLimits, reportPrivacy (3 suites).
- 36/36: accountRecovery, googleAuthHttp, phoneAuthHttp (3 suites). External-auth adapters exercised with synthetic proofs/providers; actual Google and phone routes remain disabled. Recovery mail is test-only.
- 19/19: apiListener and pilotOperations (2 suites), after correction; 5 new listener tests plus one additional helper-tamper case in the existing release guard.
- Total 212/212 across 12 suites, all four sequential Jest processes exit 0. Targeted regressions, not a new full suite or penetration test.

## Finding and correction

The existing closed-pilot template depended on systemd IP filtering and external firewall denial while the API could bind a wildcard. This risk was already documented in the pilot README. Add defense in depth without changing the established non-pilot startup contract. The managed launcher already sets PILOT_PROCESS_ROLE=api after pin inspection. start.js now calls listenApi, which binds that role to IPv4 127.0.0.1; inconsistent pilot-role metadata is refused before listen. Ordinary non-pilot startup remains unchanged. The release guard requires the new utility in its hash-verified source manifest. No firewall rules or security permissions are relaxed.

Actual Express listener test verified loopback address/family and health HTTP 200. Independent disposable Mongo + actual backend/start.js child smoke used synthetic pilot role metadata (not the production launcher/preload), verified the Windows TCP listener for the child PID at 127.0.0.1, readiness 200 and graceful child exit 0. Parent exited 0. No wildcard probe was started for non-pilot behavior; that compatibility is covered by call-argument testing. Nonfatal Node localstorage-file warning remains. Full systemd/flock/BPF, Caddy/TLS, external port denial, unmanaged writer exclusion, Linux and device qualification remain necessary.

## Offline candidate

New inactive candidate v49-pilot-bind-20261129: 153/153 SHA-256 file matches, manifest SHA-256 7cfc6ca789ef0617e18d35937c242e41c844ec8b995bfe874c9d03246fc7b6f7. Compared with preceding 152-file offline freeze, precisely five new/changed paths (backend/start.js, backend/utils/apiListener.js, ops/pilot/README.md, ops/pilot/jomla-pilot-api.service.example, ops/pilot/launch.cjs), zero removed; compiled frontend unchanged. No dependencies installed or candidate activated. Previous package retained but superseded for future managed-pilot review. Offline blueprint 37/37 structural checks passed, deploymentReady=false.

Remaining gates: live Linux video isolation, native managed pilot security and host/service validation, owner and physical device review, live providers, monitoring/fault and capacity rehearsal, operational encrypted off-host backup and release approval. Raw evidence retained privately outside Git.
