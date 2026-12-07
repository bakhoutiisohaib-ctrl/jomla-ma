# Gate 6C F3.2A - Google ID token cryptographic verifier (scoped PASS)

Baseline a3b2b77. Internal verifier only, not an HTTP endpoint or a working Google login. Uses existing jsonwebtoken and Node crypto without package changes.

## Contract
- Server-configured single Google web client ID and trusted injected public-key resolver; no caller-selected issuer, algorithm, URL, key or audience.
- Bounded compact token and header; RS256 only, RSA public key >=2048 bits, matching kid and signing metadata. Verify signature, Google issuer, exact audience, optional authorized party, numeric expiry/issue time, fresh token and matching expected nonce using constant-time equality.
- Local policy: issue time no older than 300 seconds, at most 30 seconds future, lifetime at most 7200 seconds; this is an engineering security choice, not a Google protocol guarantee.
- Only immutable provider/subject returned. No email-based identity mapping, role assignment, account creation, JWT issuance or provider network request.
- Invalid proof returns 401, missing configuration or key source failure returns 503. A trusted resolver is a mandatory future integration, not implemented here. Matching a nonce is NOT single-use consumption: same valid token and nonce can still pass this verifier repeatedly. Persistent atomic challenge consumption, browser/session binding, replay/rate/CSRF protections, provider key rotation/transport and live acceptance are separate open work.

## Verification
Initial 44/46 pass: two malformed-claim fixtures were rejected by jsonwebtoken.sign before reaching verifier. Corrected fixtures to sign raw JSON with real RSA SHA-256 (no production code change); added numeric-string cases. Final 48/48 across two suites, 24 Google verifier tests and 24 external identity tests, exit 0 (3.953s Jest). Synthetic RSA keys only; no Google account, credentials or service request. Existing identity tests use isolated MongoMemoryServer. No dependency, schema, original database, UI, VPS or DNS changes.

Official references: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token ; https://developers.google.com/identity/openid-connect/openid-connect . Next F3.2B: persistent one-time challenge and trusted public-key retrieval; keep provider login disabled until complete. F3 overall remains OPEN.
