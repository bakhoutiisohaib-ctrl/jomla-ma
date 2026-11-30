# E4A — external authentication provider preflight — 2026-12-01

Status: **scoped source review and live public Google JWKS probe PASS; actual provider acceptance BLOCKED/OPEN.** Source a516983f2f520a4626ac381e3d04c69b72f0bbf6. No live authentication, SMS delivery, production activation, migration, credential collection or paid provider subscription authorized.

## Exact-source findings

- backend/server.js: Google and phone routers mounted with no enable options; methods endpoint hard-coded google:false, phone:false. No environment-only activation. Existing email login remains available.
- Google route and UI: HTTPS same-origin callback with signed __Host- cookie, intent header, nonce, JWT verification, existing-account linking requiring authenticated session and current password; no auto-link by email and no external-only registration. The frontend already uses GIS script, popup and server-issued nonce. Actual Google client ID, branding, authorized HTTPS test origin and browser account consent have not been provided or verified.
- googleIdentityVerifier uses existing jsonwebtoken library with RS256, fixed issuer, audience, nonce, stable subject and freshness checks; Google JWKS retrieval is fixed to https://www.googleapis.com/oauth2/v3/certs with limits. Current verifier rules must be checked with a real ID token, not weakened to pass synthetic fixtures.
- phoneChallenges generates the six-digit OTP locally; deliver({phone,code,signal}) must return accepted:true within five seconds. Per-number issuance cooldown 15 minutes, validity five minutes, at most five guesses per challenge, HMAC storage and required TTL on retentionUntil. No default delivery implementation. A messaging transport is compatible with this contract; a managed OTP/Verify service is NOT a drop-in transport and would require separate architecture review to avoid two OTP authorities. No automatic retries after ambiguous send.
- Both adapters use per-process 30/15 minute IP limits. Need distributed budget/long-term account attempt policy and shared global spend reservation for SMS before live enablement, including unknown delivery outcomes. SMS/PSTN is restricted in NIST SP 800-63B-4; consider number reassignment/SIM swap/porting, preserve alternate email authentication.
- Existing Google read-only readiness checks Google audit provenance and index setup but does not establish phone receipt provenance or phone challenge TTL readiness. Separate phone readiness and migration review needed; no original DB touched.
- Native API service template IPAddressDeny=any, IPAddressAllow=localhost; runtime env no external-auth configuration. Direct Google JWKS or SMS HTTPS from that service conflicts with present isolation. Do not remove protection. Design/test a narrow authenticated local egress component or reviewed destination-restricted transport; verify DNS/TLS, credentials, quotas, redirects, failure/timeout and no token/OTP logging. No egress changes made. Caddy template reserved hostname, private listener and reviewed certificate; not deployed. Check actual frontend CSP, COOP/FedCM and exact origin in isolated browser before activation.

## Fresh actual public-key probe

Existing Windows development computer, Node v25.9.0. Local googleKeyResolver.js Git blob verified against exact remote baseline: a7381b71301c3feb914a24d98128dc18948481fa. Used actual resolver, instrumented fetch delegated to real HTTPS; asserted fixed URL, credentials omit and redirects rejected. Malformed kid returned null without network request; valid unknown kid initiated fetch; two actual returned public keys resolved as RSA/RS256 from cache, one total HTTPS request. Exit 0, result PASS_PUBLIC_GOOGLE_JWKS. No user credentials, ID token or account data used. This is public key availability only, not actual Google login and not service-egress acceptance. Linux lab SSH attempt failed authentication required (exit 1); existing lab not replaced, no attempt to bypass authentication. No current proof of lab expiry/status beyond authentication failure.

## Provider market check (2026-12-01)

Google official setup/verification/FedCM guidance:
- https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid
- https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
- https://developers.google.com/identity/sign-in/web/gsi-with-fedcm

Moroccan SMS candidates only, not selected or contracted:
- AdaSMS publishes 0.49 MAD excluding VAT per SMS at Starter under 10,000/month and claims local three-operator routing; API docs describe transactional SMS. https://adasms.ma/faq.html and https://adasms.ma/docs/
- TEXTO advertises OTP/2FA REST API and IAM/Orange/inwi coverage; obtain a written quote and sender approval requirements. https://texto.ma/services/
- Twilio Morocco Programmable SMS list price 0.2244 USD per outbound segment, additional fees possible, preregistered sender recommended; guideline lists approximately three weeks provisioning and numeric sender issues on certain networks. https://www.twilio.com/en-us/sms/pricing/ma and https://www.twilio.com/en-us/guidelines/ma/sms
Prices and coverage are provider-published, not a verified purchase, actual delivery or all-in quote. Evaluate local candidates first for Morocco-focused pilot, subject to written pricing, minimum purchase, taxes, sender/brand registration, SLA/delivery reports, privacy/data handling and abort/ambiguity semantics. Do not equate accepted by vendor with delivered to handset. NIST reference https://pages.nist.gov/800-63-4/sp800-63b.html.

## Proposed next gates (not acceptance claims)

E4A source and public endpoint preflight (this report). E4B isolated real Google linking/login, no production route enablement: approved test client ID and origin, restricted egress, synthetic existing buyer/supplier, valid token/nonce/subject, wrong audience/replay/conflict/logout/account isolation and real Chrome GIS callback. E4C phone transport, readiness, distributed spend/abuse budgets and test-only approved vendor connection: credentials in protected local secret storage, explicit small authorized spend and consenting test numbers on Moroccan carriers; actual handset receipt, invalid/expired/replay/ambiguous delivery, no raw code logs. E4D integrated provider/browser/security regression, owner approval before any production enablement. Maintain V4.9 and no DNS/VPS changes. Neither real provider gate is closed. New external-only registration, change/unlink/recovery policy and production migration remain separate decisions.
