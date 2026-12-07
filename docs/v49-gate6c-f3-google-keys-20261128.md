# Gate 6C F3.2B.2 - trusted Google JWKS resolver (scoped PASS)

Baseline 44adacf. Internal public-key resolver compatible with createGoogleVerifier. No public authentication route, credentials, account issuance or provider activation.

## Contract
- Fixed HTTPS JWKS URL https://www.googleapis.com/oauth2/v3/certs confirmed against Google's discovery document; no token-supplied URL, redirects, credentials or user data. URL change requires a reviewed update.
- GET, five-second abort deadline, 64 KiB declared/streamed size limit, JSON content type and maximum 32 keys. Reject duplicate/invalid key identifiers, wrong algorithm/use, private material and RSA keys smaller than 2048 bits.
- Validate and replace the entire key set, use Cache-Control max-age minus Age with a one-hour local ceiling; no reuse of expired/non-cacheable responses. Concurrent refresh joins one in-flight request; globally bounded refresh attempts (30-second cooldown per resolver instance). Unknown kid cannot cause unlimited per-instance requests. Known still-fresh keys remain usable during an unsuccessful refresh; expired keys are never reused. These availability/security limits are local engineering choices, not Google guarantees.
- No cross-process rate-limiting or production lifecycle integration yet. Short/no-cache responses may cause temporary 503 during cooldown, by design. Resolver must be shared per process, not constructed per request. HTTP/session/CSRF/rate limits, migrations, account policy and live Google sign-in remain OPEN.

## Verification
- First Jest run stalled because array-valued parameterized fixtures were interpreted as argument rows. Stopped only the identified test process, corrected fixture table and added timeout/final-URL checks.
- Final 88/88 across four targeted suites: googleKeyResolver 24, googleIdentityVerifier 24, googleChallenges 16, externalIdentity 24. Exit 0, Jest 11.712s. Synthetic transport and RSA signatures; concurrent rotation, cache expiry, invalid keys, redirect/URL, body size, timeout and provider outage tested. Existing identity/challenge suites use isolated MongoMemoryServer.
- Actual public HTTPS smoke test from local Windows: Google discovery issuer and jwks_uri matched the configured endpoint; actual resolver retrieved and validated a matching RSA key from a two-key Google response. Algorithm RS256. Observed Cache-Control public, max-age=20670, must-revalidate, no-transform. No ID token, account or credential sent. This is not live sign-in acceptance.
- No dependencies, original database, UI, VPS, DNS or deployment changes.

Official references: https://accounts.google.com/.well-known/openid-configuration ; https://developers.google.com/identity/openid-connect/openid-connect ; https://developers.google.com/identity/gsi/web/guides/verify-google-id-token .

Next F3.2C: design and implement disabled-by-default account/session integration, with explicit linking, server-controlled browser binding and safe behavior for unlinked identities. F3 overall remains OPEN.
