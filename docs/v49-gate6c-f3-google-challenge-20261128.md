# Gate 6C F3.2B.1 - persistent single-use Google challenge (scoped PASS)

Baseline 9e5b45c. Internal challenge service only. No HTTP endpoint, provider configuration, production migration, account issuance or live Google request.

- Generate independent 256-bit random challenge ID and nonce; persist SHA-256 hash of ID and of trusted browser binding secret. Persist nonce, intent, issuance/expiration timestamps; link intent additionally binds authenticated account ID and token version. No ID tokens or passwords stored.
- Five-minute challenge lifetime (local policy). Require exact zero-second TTL index on expiresAt; do not automatically create indexes or collections. Check expiration explicitly before and after cryptographic verification; TTL cleanup is asynchronous.
- Actual RS256 verifier uses stored nonce, not a request-supplied expected value. Release subject proof only after acknowledged atomic deletion of exact scoped record. Request majority+journal write concern. Concurrent requests or ambiguous acknowledgment cannot release a second proof; require a new challenge after ambiguous outcome.
- Trusted browser secret and account/session context must be supplied by future server-controlled cookie/session integration, not arbitrary client claims. Rate limits, CSRF, session revocation recheck, browser binding delivery, operational migration, trusted Google JWKS transport/cache/rotation, audit and live login remain OPEN.
- Expiry checks use application clock; synchronized clocks and deployment-topology behavior need operational acceptance. Standalone disposable MongoDB does not prove replica-set failover durability or production TTL timing.

## Verification
Initial 61/61 pass, 13 new challenge cases. Review hardened exact context keys, persisted dates and TTL definition; added malformed stored array, incorrect TTL and inherited-field cases. Final 64/64 across 3 targeted suites: googleChallenges 16, googleIdentityVerifier 24, externalIdentity 24. Exit 0, Jest 5.801s. Real synthetic RSA signatures and isolated MongoMemoryServer WiredTiger. Twelve concurrent consumers across service instances release exactly one proof; replay via a newly constructed service, wrong browser/intent/account/version, expiration during verification and lost delete acknowledgement rejected. No real microphone, Google account or production DB involved. No dependencies or UI/VPS/DNS changes.

References: https://developers.google.com/identity/openid-connect/openid-connect ; https://www.mongodb.com/docs/manual/tutorial/delete-documents/ ; https://www.mongodb.com/docs/manual/core/index-ttl/ ; https://www.rfc-editor.org/rfc/rfc9700.html .

Next F3.2B.2 trusted Google JWKS retrieval, bounded cache and key rotation. F3.2B overall remains OPEN.
