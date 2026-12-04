# Gate 6C F3.2C.1 - internal Google account/session integration (scoped PASS)

Baseline 367df29. Compose the existing Google verifier, trusted key resolver, one-time challenge, external identity binding and canonical application JWT. Internal service only, not a mounted HTTP route.

- Existing active buyer/supplier account only; never create an account or match by email. Return minimal account identity and ordinary application JWT after consuming a challenge, checking unresolved audit state and re-reading account role, binding and token version. The existing authenticated profile and logout routes accept/revoke that JWT.
- Link requires trusted current account/session scope and current password. No admin/staff, cross-account/browser/intent linking, or replacement of existing binding. Existing identity uniqueness indexes and challenge TTL index must already exist. No automatic migration.
- Durable audit intent before binding mutation, completed record before returning success. Audit details omit provider subject, token, password and browser secret. Pending or ambiguous failed audit blocks external login and new link; normal known rejections do not. Ambiguous write outcomes require reconciliation; no automatic reconciliation or public recovery route in this slice.
- Future HTTP adapter must derive browser secret and session from server-controlled mechanisms, never from untrusted body claims. Disabled-by-default routing, CSRF, rate limits, safe error mapping, session/browser acceptance, operational audit reconciliation and migrations, new-account registration policy and real provider login remain OPEN. No Google login is exposed yet.

## Evidence
Initial 104/104 across five suites; review hardened malformed/missing input and added audit creation failure / final audit-save failure tests. Final 134/134 across eight suites (19 new account-flow cases, plus Google key resolver, verifier, challenges, external identity, security, account recovery, buyer onboarding), exit 0, Jest 37.354s. Real synthetic RSA tokens and isolated MongoMemoryServer. Explicit link/login for buyer and supplier, actual protected profile HTTP 200, logout 200 and revoked profile 401. Twelve concurrent completions yield one session response. Wrong password, wrong browser/account/intent, privileged/disabled account, revoked session, unlinked email match, duplicate subject, audit ambiguity and missing index tested. No real Google login, original database, VPS, DNS, UI or dependency changes.

References: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token ; https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html .

Next F3.2C.2 server-controlled browser binding and disabled-by-default HTTP adapter, with CSRF/rate limiting and safe errors. F3 remains OPEN.
