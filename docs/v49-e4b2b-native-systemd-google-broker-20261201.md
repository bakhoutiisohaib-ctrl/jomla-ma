# E4B.2B — native systemd Google key broker acceptance — 2026-12-01

Status: **PASS within the disposable native service / public-key scope. E4B actual Google account login remains OPEN.** Baseline 5c57454cf9899034731461d687376d4352fb1198. No application, UI, production, VPS, DNS, dependency or permanent service configuration changes.

## Environment and provenance

Renewed labctl authorization in the existing signed-in browser for one hour. Existing playground 6b0cb2013312a88440d98bd4 was STOPPED; `labctl playground restart` resumed that same ID, then SSH succeeded. No new playground. Existing files and original checkout preserved; its working tree remained clean. Ubuntu 24.04, kernel 6.12.119, systemd 255.4-1ubuntu8.18, pinned Node v24.22.1. Exported exact baseline backend/ and ops/pilot/ into a new private lab workspace; package-lock compared identical before reusing installed dependencies.

Executed harness [verify-systemd.cjs](evidence/v49-e4b2b-20261201/verify-systemd.cjs), SHA256 e8e42dceb3cfb236c38b048d19376109cee420c6a67ecdd2b74f1e82bea285b5. Native [summary.json](evidence/v49-e4b2b-20261201/summary.json) contains process status, unit properties, public-key digests and cleanup assertions. IPC SHA256 82f19c7b0628f8c02ef2307dc34438ed61744a08b9843bdb4f1e3bf8b66eafed; resolver SHA256 1a86459677e13963f23f795b90de11624ce6aeae079645f7c313198cdd5709c0. Local Git blobs independently matched these executed sources.

## Service, identity and isolation acceptance

Twelve grouped checks passed with exit 0 in the final run. Temporary nologin users UID 61161 broker, UID 61162 client and UID 61164 outsider; shared group 61163. IDs/names were checked absent before creation. No permanent accounts retained. Root-owned, read-only source and protected random 32-byte HMAC credential, read-only to the shared group. No secret value printed or committed.

Transient systemd broker: private owned RuntimeDirectory 0750, socket 0660, RuntimeDirectoryPreserve=no, Restart=on-failure, three-second restart delay and bounded start attempts. Separate API-equivalent client units retained IPAddressDeny=any / IPAddressAllow=localhost. Broker allowed only one resolved Google IPv4 address, with private read-only /etc/hosts snapshot; no unrestricted DNS egress. Both identities had ProtectSystem=strict, ProtectHome=yes, PrivateTmp=yes, NoNewPrivileges=yes, empty capability bounding set, RestrictSUIDSGID=yes and SystemCallFilter=@system-service. /proc readback showed zero effective/bounding capabilities, NoNewPrivs=1 and Seccomp=2 for both.

- Actual broker HTTPS requests reached the fixed Google JWKS URL, using normal TLS verification, no redirects or credential forwarding. Two RSA public keys matched an independent host fetch, including exact key material and minimum 2048-bit RSA validation.
- Authenticated IPC resolved both known keys, authenticated unknown-key null and local invalid-kid refusal. Only kid, nonce and message authentication data cross the socket.
- Host TCP positive controls succeeded for the same Google IP:443 and unrelated 1.1.1.1:443. Client localhost TCP succeeded; client connections to both external addresses failed. Broker unrelated-address egress failed in each lifetime.
- Client could not read a broker-only file, overwrite the credential, unlink the socket or modify source. Unrelated UID could neither read the credential nor connect. Wrong HMAC failed closed even with filesystem group access.
- Actual systemctl SIGKILL of the broker caused sanitized unavailable/503 lookup failure during the restart delay. Automatic systemd restart changed PID, recovered lookup and restored correct socket ownership/mode while API egress stayed restricted. A second controlled service restart also recovered.
- Three service lifetimes each made exactly one real fixed-URL HTTPS fetch, HTTP 200, no redirect; known and unknown lookups used the existing bounded cache. No unconditional unlink was added to the IPC module.
- Graceful stop removed the entire owned runtime directory. Final independent SSH readback found no test units, /run test directories, test UIDs/groups/processes or mongod process. Test code copies and shared credential removed; no original evidence/data deleted.

## Corrections and fresh regressions

Initial systemd start failed 217/USER: unlike the earlier setpriv rehearsal, this host required resolvable system users for these credentials. Corrected only disposable test provisioning with temporary nologin accounts. An initial functional pass then hit cleanup: userdel had already removed its same-name primary group. Removed the precisely identified remaining test group and directory after ownership/path checks, changed cleanup to accept an already absent group, and reran all twelve checks successfully. A final reviewed rerun added independent host positive controls and again passed all twelve with complete cleanup. Failed attempts were not treated as acceptance.

Native IPC protocol suite: **11/11**, exit 0, 7.108 s. First Google regression attempt used an incompatible auto-selected Mongo binary (libcrypto.so.1.1 missing): 48 passed / 20 setup failures. Reran using installed Ubuntu 24.04 MongoDB 8.0.38 via MONGOMS_SYSTEM_BINARY and MONGOMS_VERSION=8.0.38: **68/68**, three suites, 6.747 s. Then executed all six Google Jest suites: **131/131**, exit 0, 9.803 s. These include actual application router refusal GOOGLE_AUTH_DISABLED / 404 without provider or database operation, plus synthetic HTTP linking/login, challenge, account, identity verifier, key resolver and readiness regressions. Existing recovery tests outside these six suites were not rerun in this phase.

Reproduce only in a disposable Linux systemd lab with unused test identities, root, groupadd/useradd tools, network access and Node v24.22.1. Place harness beside an exact backend/ export, run it with the pinned Node as root. It creates transient units and test accounts and removes them. Never run this harness on production or an original development host. Run protocol tests with `node --test backend/tests/googleKeyIpc.native.cjs`; run the six Google Jest files with the installed Mongo system binary as above. No package upgrade required.

## Boundaries and next work

This accepts the **unwired key broker prototype and native service lifecycle**, using an API-equivalent sandbox client. It does not install or wire the broker into a running Express API service. Google key retrieval is not a Google login: no real ID token, account consent, client-ID/origin readiness, browser callback, signing-key rotation event or user-account acceptance performed.

The private hosts snapshot and fixed IP allowlist are a controlled test policy, not production rotation automation. OS policy restricts IP addresses, not HTTP hostname/path or port; the unchanged narrow resolver enforces the fixed HTTPS URL. Google shared-IP semantics, safe address refresh, service packaging, credential rotation, availability under hostile saturation and integrated API wiring remain separate review work. No public TCP broker listener. Existing Google and phone application mounts remain disabled; no production activation.

References consulted: [Google verification / public key guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), [systemd 255 execution / RuntimeDirectory](https://www.freedesktop.org/software/systemd/man/255/systemd.exec.html), [iximiuz persistent playground lifecycle](https://labs.iximiuz.com/docs/playgrounds/persistent-playgrounds). Evidence of acceptance is the executed tests above, not documentation alone.
