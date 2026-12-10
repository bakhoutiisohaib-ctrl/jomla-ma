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
