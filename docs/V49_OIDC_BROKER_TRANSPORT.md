# OIDC broker transport candidate checkpoint

2026-12-03; baseline a649fb8 on feat/v49-ui-integration. Reopened the original V4.9 archive twice, verified SHA-256 5125A431B05C4E975E221991CB1CDA69682B22C713F85A18B78C126E1A4DB7B9 and direct index.html SHA-256 927901518B55674939608CA9B08802EFF0A1F169DA3012BA716D1C33F21CF903; inspected renderSsoBlock38 (Google, Apple, Microsoft). No frontend change or new visual acceptance claim.

Added an explicitly injected, unmounted broker-side transport candidate for Apple and tenant-specific Microsoft. Fixed HTTPS token/JWKS URLs, exact form fields and configured client/redirect binding, no redirects or automatic retry in adapter, omitted cookies, 5s AbortSignal deadline with compliant fetch, 64 KiB streamed response cap, sanitized errors, only ID token returned. RSA signing key validation, Microsoft issuer constraint, bounded cache with monotonic clock and coalesced refresh, no expired fallback after failed refresh. No default fetch or runtime mount.

Final targeted Jest run: 191/191 in seven suites, including 27 new transport checks; exit 0. Mocked Fetch responses with synthetic data; real disposable Mongo account regression included. No real provider request, no real TLS or timeout-duration acceptance, no IPC/systemd/network namespace or egress enforcement, no production activation. The injected fetch must be a trusted abort-compliant implementation in the dedicated broker. Native isolated broker + authenticated IPC, egress/DNS/TLS and crash acceptance remain OPEN; Apple form_post callback, OIDC receipt reconciliation/readiness, official app registration and live acceptance remain OPEN. Microsoft remains single tenant and existing-account-only. No UI, original DB, VPS, DNS, dependency or production changes. Development checkpoint only; no gate advancement.

Official contracts reviewed:
- https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens
- https://developer.apple.com/documentation/signinwithapplerestapi/fetch-apple%27s-public-key-for-verifying-token-signature
- https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc
- https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens
