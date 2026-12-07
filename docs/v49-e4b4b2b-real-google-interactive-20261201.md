# E4B.4B.2B — real Google account link and login in closed interactive lab — 2026-12-01

Status: **PASS for the scoped real Google interactive link/login pilot. E4B.5 final security acceptance and full V4.9 browser integration remain OPEN.** Source 5ef640045f0adadb420bbdbc12dc6ea14c07fc69. The owner selected the Google test account and completed both real provider interactions in the official Google UI. No account password requested by the assistant, no Google client secret, no recorded ID token, provider subject or owner email in evidence. Provider subject existed only in the disposable synthetic buyer database and was removed with it. No production authentication activation.

## Environment and corrections

Existing authenticated iximiuz playground, Linux 6.12.119, systemd 255.4, pinned Node 24.22.1 and MongoDB 8.0.38. Fresh source archive and matching package lock, no backend .env. Native service test derives from E4B.4B.2A; same API/IPC factory and real Google key resolver, separate UID 61162 API and 61161 broker, temporary IPC group 61163, exact loopback TLS Host, random access header, ephemeral TLS certificate, JWT/cookie/IPC secrets and synthetic buyer password. API egress localhost-only, broker one freshly resolved Google address and private hosts snapshot. The existing API security controls remained unchanged; no production files changed.

Initial 503 traced to native audit: disposable mongod FTDC thread invoked syscall 27 (mincore) and was killed by seccomp SIGSYS. Earlier short preflight alone did not establish sustained DB readiness. Corrected only the disposable DB launch using diagnosticDataCollectionEnabled=false, not by relaxing syscall restrictions. Rechecked authenticated database continuously for 15 seconds before opening each interactive test. FTDC remains enabled/unchanged in production; a separately hardened production Mongo service and telemetry review remain necessary. Initial Windows controller list assertion corrected to consider both stdout and stderr. First bounded interactive attempt expired without complete owner evidence and was rejected and cleaned; owner requested reopening. New isolated session used exact same corrected harness 90701c679ca3b51b83c61e0c8d845454f6258869, public-client ID supplied at runtime, exact existing GIS loader d7b50d9f762e64ef02b558b24dd31770bf11cf44. Windows controller 4deeb884305ed1d5d80d32bc0c1aee7a21b22668 was retained locally (not committed because it includes private machine/lab-specific locators). Loopback-only labctl port-forward, pinned certificate exception in disposable Chrome profile, no global certificate trust change or TLS validation bypass for other hosts. No CDP or token-body capture during the owner's login.

## Actual acceptance

Native exit 0 (324.98 s), local controller exit 0 (300.09 s). Server polled status and asserted exact ordered 12 requests, not merely the client's success claim; browser asserted same fixture ID, buyer role, profile access, replay denial, both logout revocations and zero CSP violations. Existing Google router required actual cryptographically verified Google proof with challenge nonce through the existing Unix socket broker; no signing key injection or mocked provider. The owner completed a link and subsequent Google sign-in. Actual broker made one fixed Google TLS JWKS request, 200, exact URL, no redirect, and API direct-fetch spy remained unused.

| Actual request | HTTP |
| --- | ---: |
| /api/suppliers/login | 200 |
| /api/auth/google/link/challenge | 200 |
| /api/auth/google/link/complete | 200 |
| /api/auth/google/link/complete | 401 |
| /api/suppliers/logout | 200 |
| /api/suppliers/me/profile | 401 |
| /api/auth/google/login/challenge | 200 |
| /api/auth/google/login/complete | 200 |
| /api/suppliers/me/profile | 200 |
| /api/auth/google/login/complete | 401 |
| /api/suppliers/logout | 200 |
| /api/suppliers/me/profile | 401 |

Final database assertions before cleanup: one account, one bound Google identity, one completed link audit, zero remaining challenges, no direct API fetch. Eight native grouped checks all passed. API process reported zero effective/bounding capabilities, NNP 1, seccomp 2. The pilot access guard denied unapproved local request and unauthenticated DB read was refused. Phone method remains disabled.

## Cleanup and scope

Native harness final cleanup PASS, independently rechecked no launch file, no matching /run test paths, no test UID/group, no port 5138 listener, exact harness source hash. Windows controller reported disposable profile removed, saved forward removed and exit 0; a follow-up Windows readback returned a connector storage error, so independent Windows cleanup is not claimed in addition to the successful controller result. No production data, account, service, V4.9 source or public port changed; no new playground. No private account identifiers or credentials in committed evidence.

The browser used a separate technical pilot page with the actual committed GIS loader and actual backend routes, not the full React ExternalAuthPanel or production storefront. Exact tested CSP style hashes are limited to the observed SDK/locale/dimensions; long-term CSP policy and browser variants must be reviewed. Mongo child remains in API test service rather than separately hardened production DB service. Google IP allowlist rotation, final broader regression, cross-account/browser cancellation and full V4.9 integration must be addressed in E4B.5; live registration, recovery, unlink, SMS and production activation not accepted by this test.
