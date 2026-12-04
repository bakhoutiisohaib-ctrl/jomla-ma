# Apple and Microsoft identity verification foundation
2026-12-03. Owner asked for real external authentication while retaining V4.9. Original ZIP and index SHA256 verified against UI lock; renderSsoBlock38 inspected, existing reference provider row unchanged. Baseline 9cc9343.

Added an unwired server-side verification module using existing jsonwebtoken and Node crypto. Both official OpenID metadata documents currently specify RS256 ID-token signatures. Verify signature using a trusted explicitly supplied key resolver, exact configured audience and issuer, required fresh nonce, expiry and issuance time, reject embedded keys and token-controlled key URLs, and emit only provider/issuer/subject. Microsoft v2 requires a nonempty explicit tenant allowlist, exact signed tenant/issuer match, and signing key issuer binding including the documented tenantid template. Microsoft tenant policy is a fail-closed development choice, not final owner-approved account eligibility. Apple client configuration is a web Services ID. The module cannot write accounts, issue sessions, fetch keys, redeem codes or expose a route. The tuple is deliberately incompatible with existing Google/phone identity binding until a dedicated reviewed unique binding and audit flow exists.

New 40 synthetic verifier cases plus existing Google verifier suite: 64/64 in two suites. No real provider token, no network test, no dependency changes, no UI or default-server mount changes. This is a scoped development checkpoint, not live authentication.

Remaining: trusted isolated key transport, authorization code exchange (Microsoft PKCE, Apple server-side signed client secret), persistent one-use state and nonce with browser binding and replay protection, unique identity storage and account linking with current password, reviewed registration/onboarding decision, audited changes and route security, real provider credentials and HTTPS test origin, exact frontend integration and independent live acceptance. Never auto-link by email or accept a requested role as identity proof. Existing Google pilot real-account proof remains bounded to earlier isolated acceptance. Existing HTTP storefront intentionally denies both Google and phone. SMS sandbox provider support confirmation remains outstanding (scoped Gmail search found no support reply). No live credentials, paid SMS, VPS/DNS/production changes, or physical device work.

Official references:
https://appleid.apple.com/.well-known/openid-configuration
https://developer.apple.com/documentation/signinwithapple/verifying-a-user
https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web
https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration
https://learn.microsoft.com/en-us/entra/identity-platform/id-tokens
https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens
https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
