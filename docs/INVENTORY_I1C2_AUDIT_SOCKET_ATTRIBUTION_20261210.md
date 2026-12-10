# MongoDB audit socket attribution in the existing lab

The last sample in [the integrated writer check](INVENTORY_I1C2_INTEGRATED_WRITER_CHECK_20261210.md) had an unattributed row after the two Jomla services and extra fixture client stopped. A fresh loopback-only MongoDB 8.0.38 fixture on the same Ubuntu playground reproduced the row. The V4.9 archive and HTML entry hashes were rechecked. The reproduction used Node.js v24.22.1 and the original audit module and locked driver from the previous reviewed lab candidate.

For the fixture, the same query and released classification logic ran with an expanded projection containing the client's local endpoint and application name. Linux `ss` matched each endpoint to a process immediately before and after the query, with an identical owner map on both sides. Names, endpoints, process identifiers and generated credentials stayed out of the report.

| Sample | Unattributed sockets owned by the audit process | Unattributed sockets owned by the extra process | Observed write-capable accounts | Result |
| --- | ---: | ---: | ---: | --- |
| Audit process only | 1 | 0 | 0 | `INCOMPLETE` |
| Extra client with the same application name and without authentication | 1 | 2 | 0 | `INCOMPLETE` |
| Authenticated writer with the same application name | 1 | 1 | 1 | `BLOCKED` |
| After the extra client exited | 1 | 0 | 0 | `INCOMPLETE` |

The single quiet-sample row in this reproduction belonged to the audit process. The identical application name on a separate process still produced additional unattributed rows. Ownership was confirmed through a socket and process match in the lab. The released audit keeps the same classifications and `recoveryAuthorized: false`. Qualification on the eventual deployment host is still open before supplier inventory is mounted.

Five checks passed. All fixture sockets closed and an independent check found no remaining MongoDB process. The first pass reached the baseline sample, then the fixture client's IPC channel exited before readiness. The passing pass kept that channel referenced until cleanup. The private executed fixture is archived under `.local/evidence/jomla-audit-socket-attribution.cjs`, SHA-256 `db71969858d97b85ce1b7a072fbcd2b97eaa496d859076310998ca83cb3080a9`.
