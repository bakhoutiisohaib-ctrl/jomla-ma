# OIDC release decision and verified external prerequisites

2026-12-03; baseline dcea0a5 on feat/v49-ui-integration. Reopened original V4.9 ZIP and directly hashed its HTML: archive 5125A431B05C4E975E221991CB1CDA69682B22C713F85A18B78C126E1A4DB7B9, HTML 927901518B55674939608CA9B08802EFF0A1F169DA3012BA716D1C33F21CF903. Inspected renderSsoBlock38. No frontend or runtime edits.

Read-only tracked-source audit confirmed ReferenceSignInMethods.jsx explicitly disables Apple and Microsoft buttons and explains their unavailable status. The internal OIDC account, authorization, IPC and pilot components remain unmounted; tracked references to createOidcAccountFlow and the pilot guard are implementation/tests, not a live integration. No tracked native Apple app project was found by iOS/Xcode project path scan in this repository; this does not prove that the owner has no separately registered app. No external account or credential inspection was performed.

Apple's current official Configuring your environment for Sign in with Apple documentation explicitly requires an existing App Store app using Sign in with Apple for web-service authentication; its web configuration guide requires a related primary Apple-platform App ID, Services ID, registered domain/return URL and associated private key. A suitable existing app and authorized Apple Developer account have not been verified for Jomla. An acceptable JWKS request quota remains unverified; the six-attempt/minute pilot remains disabled. Do not spend on an Apple membership, register an unrelated app, invent credentials, open ports or change DNS as part of this audit.

Microsoft's official app registration documentation distinguishes organizational single-tenant, multitenant and personal-account support. Current internal pilot is explicitly single-tenant, existing-account-only, with no automatic account creation. This is not a public marketplace signup mechanism for arbitrary Microsoft accounts. Public account-type/tenant policy must be decided and implemented separately before live acceptance.

Current gate remains BLOCKED/OPEN, not PASS: actual unplanned systemd recovery is blocked by the previous execution restriction, which was neither retried nor bypassed; live app registration and token/callback acceptance, OIDC audit reconciliation and readiness, and real provider-compatible admission remain outstanding. Prior service replacement and synthetic capacity results retain their original scope. No new tests are claimed in this documentation-only audit.

Owner decision needed if the launch scope is to change: retain Apple/Microsoft as mandatory live launch features and satisfy their prerequisites, or explicitly defer unavailable providers to a later release while preserving the approved V4.9 layout and truthful disabled states. Deferral would change the release acceptance scope, not convert the blocked security/provider tests to PASS. No such change has been authorized here. Continue existing project only within authorized gates; do not enable any external login in production or change VPS/DNS, original databases, dependency versions or UI.

Official references:
- https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple
- https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web
- https://developer.apple.com/help/account/capabilities/create-a-sign-in-with-apple-private-key/
- https://learn.microsoft.com/en-us/graph/auth-register-app-v2
- https://learn.microsoft.com/en-us/security/zero-trust/develop/identity-supported-account-types
