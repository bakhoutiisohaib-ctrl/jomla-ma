# E4B.1 — isolated Google key IPC prototype — 2026-12-01

Status: **PASS scoped local Unix-socket protocol tests; E4B live Google acceptance OPEN.** Source a443a32d394a65d0e34001f12ceca2dc9843b211. New unwired modules only; neither Google nor phone routes enabled. No production, domain, DNS, database, service unit, dependency, credential or UI changes.

## Design decision

To preserve the pilot API's localhost-only outbound policy, prototype a narrow Unix-domain socket key lookup interface. The broker receives a key identifier, fresh random nonce and HMAC-SHA256, never an ID token, account identity, caller URL or the shared key. Both success response and request are authenticated with distinct domain labels, response binds the original nonce and kid. Unknown keys resolve to authenticated null; invalid inputs and errors fail closed. Limits: 512-byte request, 2048-byte response, seven-second absolute socket deadlines, at most 16 simultaneously admitted sockets (configured, not saturation-tested). The broker's resolver dependency is injected, intended to be the existing fixed Google JWKS resolver. That resolver already validates public RSA keys and controls cache/refresh/HTTPS; the existing verifier must remain responsible for cryptographic token checks. No generic forward proxy or TCP listener exposed.

Socket path constrained to Linux absolute normalized paths; server checks its immediate parent directory owner, absence of symlink traversal in resolved parent, no world access/group write, and applies mode 0660 to socket. Production requires a trusted operator-provisioned ancestor hierarchy, separate broker identity/group membership, protected 32-byte IPC key provisioning and rotation, explicit bounded outbound TLS policy, service supervision and privilege-separated enforcement tests. This is not a complete production permission design. Request replay is not a mutating operation and is not prevented by a persistent nonce store; the existing resolver's refresh bounds must be retained. No availability claim under authenticated flooding or compromised broker/key. Broker is not trusted merely because a socket exists: authenticated response is required.

## Local execution

Separate Linux tool environment, kernel 6.18.57, Node 22.16.0; actual Unix sockets, injected synthetic resolver, no internet calls in these tests. Initial 9/9 before mutual HMAC revision; first revised test run failed due to a stale client variable name and was interrupted. Corrected variable, full rerun 11/11, exit 0, duration 7.113 s. Syntax checks PASS. Verified no remaining test socket directories after removing one empty directory from interrupted run. All tested blobs matched the committed contents. No test secrets persisted.

Run on Linux: node --test backend/tests/googleKeyIpc.native.cjs

- Roundtrip, unknown key, malformed kid, socket mode.
- Wrong/missing authentication and arbitrary destination refused without resolver invocation.
- Invalid JSON and oversized request refused.
- Error sanitization, private/mismatched key rejection.
- Closed broker fails closed; socket removed.
- Unsafe directory and pre-existing marker preserved.
- Invalid configuration refused.
- Oversized response rejected.
- Twelve concurrent requests retain identity.
- Forged and replayed response refused.
- Unresponsive peer rejected at bounded deadline.

The test RSA-shaped fixture is synthetic, not a real cryptographic proof; same-process broker/client test, not distinct Linux service users or actual egress. The public Google key probe from E4A is separate and not repeated here. No actual Google login or provider connection claimed. iximiuz authentication had failed in E4A; no new lab created. Next: native service-separated test on current pinned Node, connect actual existing fixed Google resolver via broker, verify real JWKS, exact sandbox/egress behavior and failure modes. Then approved OAuth client/origin and consenting real browser test. Keep both external auth methods disabled.

Reference: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token and Node Unix-socket support https://nodejs.org/api/net.html.
