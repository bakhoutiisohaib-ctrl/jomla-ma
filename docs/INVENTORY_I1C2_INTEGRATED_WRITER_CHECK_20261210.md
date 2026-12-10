# Integrated inventory writer check

The existing Ubuntu 24.04 playground ran the pinned Jomla API and worker against a new, authenticated standalone MongoDB 8.0.38 database with Node.js v24.22.1. The release and both systemd templates came from `a0c1fb70a4f089f001c8ce39757f621e05193465`. Checks used the actual API readiness endpoint, the worker startup event and the verified systemd control groups. The original V4.9 archive and its index were reopened and hash-verified. The cached frontend build was hash-verified and came from the same frontend Git tree.

## Results

| Sample | Linux processes with established MongoDB sockets | Observed write-capable accounts | Unattributed connection rows | Unattributed active rows | Audit |
| --- | ---: | ---: | ---: | ---: | --- |
| API and worker running | 2 | 1 | 3 | 1 | `BLOCKED` |
| Additional fixture process connected with the same account | 3 | 1 | 4 | 1 | `BLOCKED` |
| Startup permit withheld and API and worker stopped | 1 | 1 | 2 | 0 | `BLOCKED` |
| Additional client closed | 0 | 0 | 1 | 0 | `INCOMPLETE` |

Linux measured socket owners before each database sample and again after the observer exited. The owner sets matched across both measurements. MongoDB counted accounts with effective write privileges. One account covered the two managed processes and the extra fixture process. The final unassigned row was present during the audit and had no confirmed owner. Every audit returned `recoveryAuthorized: false`.

All eight checks passed. Both service start attempts were denied after the hold, the fixture units were unloaded and a separate process check confirmed there was no remaining MongoDB process. Stock, real admissions, and production credentials were outside the experiment. The process and privilege inventory on the intended deployment host is still required before mounting the supplier inventory routes.

The executed private harness is archived in the Windows checkout as `.local/evidence/jomla-integrated-writer-rehearsal.cjs`. SHA-256 `8b170396f7903042c6cdc794f5022c018470013fa52048b52617ddb65c8d5415`.

## Cross-user ownership check with the released CLI

On 2026-12-10, release `2b3e92bd23b0a29ef6257db419c97b2578eea75e` was staged anew in the same Ubuntu playground. The original V4.9 ZIP and HTML entry hashes were rechecked. The frontend Git tree and cached build matched the previous rehearsal. The backend manifest and lockfile matched the earlier native candidate, so the lab reused its installed dependencies. The pinned release launched the actual API and worker under their reviewed systemd templates against a new authenticated MongoDB 8.0.38 fixture. Both CLI runs used the same read-only MongoDB observer account.

| Condition | Application processes holding database sockets | MongoDB audit | Socket ownership | Rows with no visible owner |
| --- | ---: | --- | --- | ---: |
| Both services running, ordinary Linux observer | 2 | `BLOCKED` | `PARTIAL` | 2 |
| Both services running, existing lab operator access | 2 | `BLOCKED` | `MATCHED` | 0 |
| Extra client connected with the same write-capable database account | 3 | `BLOCKED` | `MATCHED` | 0 |
| Startup permit withheld and both services stopped | 1 | `BLOCKED` | `MATCHED` | 0 |
| Extra client closed | 0 | `INCOMPLETE` | `MATCHED` | 0 |

The Linux permission difference affected socket ownership visibility. MongoDB still detected the same authenticated writer with either observer run. The startup hold denied both services on restart, and the extra client continued to block recovery. After the extra client closed, the audit still returned `INCOMPLETE` for its own one unattributed database row, even though Linux matched that row to the auditor. Every result returned `recoveryAuthorized: false`. Keep the database observer read-only. A partial socket match on the deployment host calls for independent process verification by the approved operator under that host's existing access controls.

All nine checks passed, the temporary units were unloaded, and an independent process check confirmed MongoDB stopped. The new evidence qualifies this lab only. The deployment host inventory and supplier activation remain pending. Private fixture `.local/evidence/jomla-cross-user-audit-rehearsal.cjs`, SHA-256 `0a35a1ba8fd5724d751e2657bd31f4401c52f25631ca3405d7561e614af46a88`.
