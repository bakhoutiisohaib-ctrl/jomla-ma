# E4B.3 — isolated Google authentication assembly through IPC — 2026-12-01

Status: **PASS within isolated application integration scope; real Google account and production acceptance OPEN.** Source 3fd7f181f0eaa512cac6dd0dc434309746babf8e. Existing iximiuz playground 6b0cb2013312a88440d98bd4, Ubuntu 24.04 kernel 6.12.119, pinned Node 24.22.1 and MongoDB 8.0.38. Exact backend export into a fresh private workspace, lockfile identical to pinned installed dependencies, no backend .env. Remote command was initially blocked before execution by the device safety review. The owner approved the unchanged command through the review panel; actual execution then succeeded.

## Design and checks

Added an explicitly called, isolated Google pilot router factory; no import or mounting by server.js. It composes the existing authenticated IPC resolver, existing Google account flow and existing HTTPS-guarded router. Separate 32-byte IPC and browser-cookie keys are mandatory; equal keys rejected. No injected arbitrary key resolver or direct-network fallback in this factory. Existing production Google and phone mounts and method discovery unchanged.

Actual Express/Supertest HTTP, actual Unix socket broker, disposable MongoDB WiredTiger and genuine synthetic RSA2048 signatures. Broker uses injected synthetic public keys, not live Google keys for these tests. Test spy installed before flow import rejects direct fetch, and every test asserts zero fetch calls. This is an application-path assertion, not fresh OS egress enforcement. Trusted loopback forwarded HTTPS metadata is simulated, not actual TLS/browser.

Nine new tests passed on first authorized execution (exit 0, 2.875 s):
- Invalid configuration and equal secrets refused.
- Existing buyer and supplier link, then login, protected profile and logout/revocation; one canonical account and completed link audit per test; exact broker lookup counts.
- Forged signature, expired token, wrong audience, wrong nonce and unknown key rejected with 401; valid challenge retained until successful single consumption; replay denied.
- Broker graceful shutdown gives sanitized 503 without consuming challenge; restarted broker allows valid retry.
- Wrong IPC HMAC gives 503 without lookup or consumption.
- Synthetic key set replacement refuses old key, accepts new key without API restart.
- Concurrent duplicate completion yields exactly one 200 and one 401.
- Actual default app keeps both routes 404 and methods false, no challenge creation or broker lookup.

## Fresh regression and synchronization

All seven Google Jest suites (including the nine new tests) passed **140/140**, exit 0, 10.215 s. Native IPC suite **11/11**, exit 0, 7.073 s. Independent JSON readback verified success, counts and suite counts; process scan found no mongod or owned Node process, no test auth socket directory, and no backend .env. Exact tested Git blobs: factory cd8d8be67539272cdda8bc194d3619c0c1532313; test 7375af33948bebaacdab6646edefd0bcc3c47f09. No raw credentials, token or logs committed. No application mount, frontend, dependency, production, original DB, DNS or VPS change.

## Remaining scope

E4B.2B separately established actual Google public-key transport under native systemd with an API-equivalent sandbox. E4B.3 composes actual application authentication with IPC in a synthetic-key same-process integration suite; does not reestablish native service-separated application wiring, real OAuth account consent or GIS/browser callback. Synthetic key replacement is not actual upstream rotation automation. The factory is intentionally unwired; it does not supply a deployable pilot entrypoint or expose method discovery for Google. Next E4B.4 requires a reviewed isolated pilot entrypoint and origin, approved OAuth web client and consenting test account, real browser/TLS and actual Google ID token through the broker. No production activation or weakening of egress. E4B.5 final security integration remains open.
