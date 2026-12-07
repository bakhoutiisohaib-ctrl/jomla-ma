# E4C.3C.1 — provider sandbox adapter preflight — 2026-12-01

**PASS scoped offline contract and real isolated TLS preflight. E4C.3C actual authenticated sandbox API integration remains OPEN.** Baseline a9367e91a4943c348cdae299a7eb37cea53fcbfe.

## Provider decision
EnvoiSMS.ma is the test candidate, not an approved paid provider. Official documentation describes non-billing sandbox keys distinct from live keys, published Moroccan test numbers, a single-message endpoint, scoped keys and daily/monthly account quotas. AdaSMS and Texto remain alternatives. EnvoiSMS docs also describe an OTP-purpose-specific automatic alternate route resend; this candidate does not set that metadata. Obtain written confirmation of retry/segment/billing/privacy conditions before live use; do not assume omission guarantees no provider retries.

## Implemented
Unwired sandbox-only adapter accepts only env_test_ credentials and the five documented synthetic destinations. Keeps existing internal OTP architecture. Fixed ASCII single-segment template, fixed HTTPS host/path/port, pinned operator-supplied IPv4 with TLS hostname verification, minimum TLS 1.2, one request with unique idempotency key, no redirect or retry, 2.5s absolute deadline, 8 KiB response bound. Accepts only HTTP 202 with matching destination, SMS, queued, single segment, no cascade, explicit sandbox flag, zero cost and no warnings. Sanitized result/error; no credential or response logging. Native https.request is default, with injected request implementation only as a test seam. No live credential support or application route activation. This adapter alone is not an installed broker or spend guarantee.

## Evidence
Contract suite 31/31 on Windows and 31/31 in Linux, repeated after moving into final repository layout. Mocked HTTP only. Separate systemd TLS probe used a resolved provider IPv4 and verified actual hostname-valid TLS handshake, wrong hostname rejection, unrelated address denial (with positive host TCP controls), distinct dynamic UID, zero capabilities, Seccomp=2, NoNewPrivs=1. Seven checks passed twice; no HTTP request, key, number or OTP sent during TLS probe. Temporary units stopped and directories removed; no node/mongod process in independent readback. Existing lab only. Exact source blobs in summary. No provider DNS lease rotation or complete broker/adapter process acceptance in this scope.

## Next action
Obtain owner's approval of candidate, create a free sandbox key limited to send permission, provision it privately in the authorized lab (never in Git or chat), test actual sandbox API with documented synthetic destinations, then integrate it with the already-tested broker spending fence under reviewed native isolation. Before live delivery require written provider conditions, provider-side cap, reviewed live adapter, approved budget and authorized destination. No account created or money spent. No production, VPS, DNS or UI change.

References: https://envoisms.ma/en/docs/ (sandbox, messages and quotas, updated October 22, 2026); https://envoisms.ma/fr/aide/demarrage/tarifs-et-remises/ ; https://adasms.ma/docs/ ; https://texto.ma/en/ .
