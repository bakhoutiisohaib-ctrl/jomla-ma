# Gate 6C F3.1B - external identity foundation (scoped PASS)

Baseline 3c576ca. Reviewed existing local uncommitted draft, preserved its design, hardened lookup against malformed stored arrays and token versions, added tests. No public authentication endpoint or provider enabled.

## Contract

- One existing Supplier account remains canonical. Private optional Google subject and verified Morocco mobile E.164 fields are distinct from contact email/phone; no automatic linking by contact data.
- Two partial unique indexes, exact binary collation. Service refuses operation unless both intended index definitions exist. No automatic schema index creation or production migration. Isolated test indexes only.
- Existing-account link requires password reauthentication, active buyer/supplier role, matching account token version and compare-and-set against password hash and current binding. Concurrent global identity collisions are rejected; existing binding cannot be replaced. No admin/staff link.
- Internal service accepts only provider/subject proof shape. This is NOT cryptographic verification: future callers must verify/consume provider proof and authenticate the existing session before invocation; never expose this service directly as HTTP.
- Current HTTP registration ignores forged auth fields and profile edits reject them; default projections omit private identity fields.
- Morocco mobile only is a scoped initial decision, not full international number normalization. Phone-only registration, duplicate prevention across unlinked identities, account creation with mandatory email/password, role/onboarding, recovery/unlink, auditing, migration and live providers remain open.

## Evidence

Initial isolated MongoDB suite 21/21, exit 0. After review, added three service tests (malformed persisted identity/version, cross-role phone uniqueness race, wrong index collation/filter) and one HTTP registration/profile injection test. Final 51/51 across four suites: externalIdentity (24), buyerOnboarding, security, accountRecovery. Exit 0, 29.617s Jest time. MongoMemoryServer WiredTiger isolated test DB for identity tests; original URI disabled and runtime download disabled. Existing warning/fault-injection logs are not failed assertions. No dependency, UI, VPS, DNS or original database changes.

References: Google ID token verification https://developers.google.com/identity/gsi/web/guides/verify-google-id-token ; MongoDB partial indexes https://www.mongodb.com/docs/manual/core/index-partial/ ; NIST SP 800-63B-4 https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ (SMS/PSTN restricted, consider number reassignment/SIM risks).

Next F3.2 Google proof verification and replay/nonce contract; no account issuance until integration requirements are met. F3 overall remains OPEN, as do video and physical speech.
