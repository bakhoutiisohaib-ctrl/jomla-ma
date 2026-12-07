# E4C.2A — distributed phone abuse guard — 2026-12-01

**PASS for scoped application/MongoDB and synthetic HTTP acceptance. E4C.2B readiness remains OPEN.** Baseline c4232ede4757faa681b2c867e0a17e57c630697c.

## Design and review
Added persistent HMAC-keyed counters with separate 32-byte secret, atomic acknowledged majority+journal reservations, bounded fixed UTC windows, TTL cleanup (not the reset mechanism), no refunds, and global first reservation to bound subsequent counter creation. Separate counters cover challenge and completion requests; IPv4-mapped IPv6 canonicalization and IPv6 /64 grouping. The actual enabled HTTP router requires an explicit guard; the isolated pilot factory requires a distinct abuse key and shared collection. Default server remains disabled. Existing per-number challenge cooldown, per-challenge attempts and E4C.1 total pilot send budget remain intact. Valid requests denied by the guard cannot reach challenge creation or SMS reservation. All completion requests, including successes, count conservatively; account dimension applies only to authenticated linking, not unauthenticated login. No raw phone, IP, account ID or browser secret in the counter collection.

| Dimension | Window | Challenge | Complete |
| --- | --- | ---: | ---: |
| Global | 15 min | 60 | 120 |
| Network | 15 min | 8 | 20 |
| Browser | UTC day | 6 | 20 |
| Phone | UTC day | 4 | 10 |
| Authenticated link account | UTC day | 4 | 10 |

These are conservative pilot defaults, not approved production quotas. Fixed windows permit boundary bursts and reset daily; do not claim a permanent consecutive-failure lockout or NIST compliance. Reservations can be partially consumed when later dimensions deny, fail or time out; intentional fail-closed behavior, no cross-document transaction or refund. Trustworthy req.ip depends on a reviewed proxy topology and header replacement, not raw caller-provided values. Shared stable HMAC key, synchronized trusted clocks, correct TTL/index definitions, least privilege, backup rollback and rotation fencing are required. Global exhaustion can deny legitimate traffic; evaluate operational recovery before production. No provider transport or live SMS.

## Evidence
First Windows candidate 74/74, then review made guard mandatory at enabled HTTP router and added real cross-instance quota and missing-TTL HTTP tests. Final Windows 78/78, 4 suites, exit 0 (20 abuse, 28 budget, 21 challenge, 9 phone HTTP). Existing isolated Linux lab, Node 24.22.1/MongoDB 8.0.38, 8 suites 169/169, exit 0 including Google and external identity regressions. Independent JSON readback matched. Tested exact six source blobs (summary.json); lockfile matched pinned Linux dependencies. Windows original mongod preserved, no owned Node processes; Linux no node/mongod processes, two previously existing Mongo temp directories preserved. No project .env, original DB, frontend, dependencies, VPS, DNS or production changes.

References: https://pages.nist.gov/800-63-4/sp800-63b.html ; https://www.mongodb.com/docs/manual/core/write-operations-atomicity/ ; https://www.mongodb.com/docs/manual/core/index-ttl/ ; https://expressjs.com/en/guide/behind-proxies.html .

Next E4C.2B: read-only phone database readiness, audit provenance, exact challenge/abuse TTL and budget record, then isolated additive migration rehearsal. E4C.3 isolated provider transport, real delivery acceptance, and owner integrated flow remain open.
