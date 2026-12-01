# E4B.4B.2A — native isolated application-path preflight — 2026-12-01

Status: **PASS scoped native isolated API, Mongo and real Google key broker preflight. Real account link/login E4B.4B.2 remains OPEN.** Source 51dde34a5f7c46bb7e3f4c9a700181923d3c4f31. Reauthorized existing iximiuz lab, same playground; fresh private source export, exact package-lock match with existing pinned dependencies, no backend .env, pinned Node 24.22.1 and MongoDB 8.0.38, Linux 6.12.119 and systemd 255.4. No new playground, no dependency upgrades.

## Execution and correction

First native run failed before broker execution (203/EXEC): code had been staged in /var/tmp, which is hidden from the service by PrivateTmp. Cleanup reported successful. Corrected only the temporary code directory to /run (the established native broker pattern), preserving PrivateTmp and all sandbox settings. Final exit 0, 11 successful checks in 9.69 seconds from remote invocation. Exact executed harness blob ea8fbd68fcd44c68aa580fcab463ca2d21ecafc3, existing Google pilot factory blob cd8d8be67539272cdda8bc194d3619c0c1532313; independent readback matched. The harness is an isolated disposable test, not an application entrypoint or deployable service.

Separate temporary API UID 61162 and broker UID 61161, IPC group 61163; distinct random IPC HMAC, browser-cookie and JWT keys, random fixture password and pilot-access guard. API systemd IPAddressDeny=any, IPAddressAllow=localhost; broker only fresh resolved Google IPv4 with private hosts file. Host Google and unrelated Internet TCP positive controls; API both direct connections denied, broker unrelated denied. Both services use NoNewPrivileges, PrivateTmp, ProtectSystem=strict, ProtectHome, empty capability bounding set, RestrictSUIDSGID, restricted address families, system-call filtering, bounded runtime. API verified zero effective/bounding capabilities, NNP1, seccomp2; fetch spy rejects direct network. Actual HTTPS listener on 127.0.0.1:5138, exact Host localhost:5138, ephemeral certificate trusted by the test client only, random access header on every exposed route. No production server mount.

Authenticated disposable MongoDB via MongoMemoryServer and WiredTiger, random root bootstrap credentials and readWrite application user scoped to isolated DB; unauthenticated read rejected (code 13). Mongo child runs within API service identity and sandbox, NOT a separately hardened Mongo production service. No existing database connected. Existing identity indexes, challenge TTL, one synthetic buyer. Public keys obtained through the real narrow IPC resolver; independent host public JWKS fetch supplies the initial public kid. Real broker journal confirms one exact fixed Google HTTPS URL request, status 200, no redirect. Google token was not obtained: a deliberately malformed token was rejected with 401 without binding, completed link audit or challenge consumption.

## Final checks (11/11)
- native broker starts with separate restricted identity
- native API starts with authenticated isolated Mongo and real key via IPC
- random pilot access guard refuses unapproved local request
- actual API is isolated, no direct fetch, one synthetic buyer
- test-only method discovery, phone remains unavailable
- actual email login uses synthetic account
- actual link challenge via real TLS with secure cookie
- invalid provider proof refused
- failed proof preserves challenge and creates no binding/audit
- actual logout revokes existing session
- broker made exactly one fixed HTTPS request to Google

Independent cleanup checked no /run test runtime or /var/tmp test code directory, no temporary users/groups, no TCP port 5138 listener, exact test hash, no backend .env. The disposable authenticated DB and service processes stopped, code directory including credentials removed. Only sanitized results and source harness committed. No user Google account, subject or token read, logged or persisted; no public tunnel started.

## Remaining boundary

This preflight uses real application Google router factory and existing supplier login/profile/logout routes under a narrow test allowlist, not the full production Express server or frontend. Native broker egress uses a fresh IP snapshot, not general rotation support. TLS verified by a programmatic client, not an interactive user browser; real Google popup/FedCM, account consent, valid real ID-token link, matching Google login, valid-token replay checks, audit invariant and complete browser acceptance remain open. The next interactive harness must enforce an expiring access gate, safe loopback transport, explicit owner consent, test-only data, and cleanup. No general TLS bypass, no UI change, no production activation. Do not mark E4B.4B.2 closed from this evidence.
