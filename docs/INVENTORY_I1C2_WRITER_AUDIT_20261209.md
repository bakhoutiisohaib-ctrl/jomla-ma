# Read-only MongoDB writer inventory

Date 2026-12-09. Baseline `df5b733a3d269a341cf5cfb75657b1f5bb13a288`. Reopened the V4.9 ZIP and its direct HTML entry and verified SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. The audit affects no UI screen.

## Operator evidence

Run the tool only through the reviewed release on an approved isolated standalone host. Supply `JOMLA_WRITER_AUDIT_URI` through the protected operator environment and pass the absolute path of an operator-owned private JSON roster. The URI must target the exact roster database on an authenticated IPv4 loopback port. The roster contains the database name and the expected principals with effective writes or broader administrative powers.

```json
{"database":"approved_pilot","expectedWriteCapable":[{"db":"approved_pilot","user":"approved_application"},{"db":"admin","user":"approved_operator"}]}
```

```sh
node ops/pilot/inventory-writer-audit.cjs /approved-private/writer-roster.json
```

The observer uses diagnostic privileges only. In the fixture, `inprog` and `getCmdLineOpts` applied to the cluster, and `viewUser` applied to any resource. An observer identity able to update users, roles or data is refused. Broad visibility of account metadata needs operator approval. The tool does not request credential hashes or custom account data. The observer URI, roster, names, network addresses and operation bodies never appear in its JSON report.

The tool samples global accounts and inherited privileges before and after the operation sample. It returns `BLOCKED` for unexpected or missing expected write-capable accounts, an observed write-capable account or an unrecognized observed account. Unattributed connections or active rows return `INCOMPLETE` when no stronger blocker is present. The fixture normally included an unattributed connection while the observer was connected. It is counted conservatively. Even a `CLEAR_SAMPLE` does not authorize recovery or prove that new connections cannot appear. Continue to inventory OS processes, services, timers, containers and remote paths with access, and verify the held start permit and the fate of operations already accepted by MongoDB.

## Native verification

Reused the existing Ubuntu lab and an isolated authenticated MongoDB 8.0.38 instance on loopback. The final run passed seven grouped checks, exit 0. The probe rejected a remote URI and a duplicate roster, refused a privileged observer, reconciled the two configured offline writers, flagged the known writer's idle authenticated connection, and flagged an unlisted writer with no open connection. Revoking the unlisted role removed that account from the write-capable count. Unattributed connections remained `INCOMPLETE`. An independent process readback found no remaining mongod.

The first observer fixture could not enumerate all authentication databases with the narrower normal-resource privilege. The final fixture added only cross-database `viewUser` visibility and kept the observer read-only. The tool uses per-stage timeouts with the pinned driver and reports the refused query stage if evidence is incomplete. Fixture SHA-256 `6858711d725378249fb59c2f999235ef0d78ca88dab671e91a2753d4ecbae44e`. Tested tool SHA-256 `96611ce727e3fe2b4e20cc41383e9b7c892c1ec3e9c94ce56f6d8b70aa4f3a07`.

Pilot operations and release packaging regression passed 15/15 on Windows. The tracked tool and private fixture matched the Linux fingerprints.

The tool has been validated on synthetic accounts. The actual deployment host and its writer inventory are still unverified. Inventory remains unmounted.

[MongoDB usersInfo](https://www.mongodb.com/docs/manual/reference/command/usersinfo/) and [MongoDB current operations](https://www.mongodb.com/docs/manual/reference/operator/aggregation/currentop/).

## Optional local socket ownership

Append `--local-socket-owners` after the roster path to include `localSocketObservation`. The option uses `/usr/bin/ss` on Linux in the same network namespace as the audited local MongoDB instance. The tool matches client endpoints in the MongoDB sample against both surrounding TCP snapshots. It requires stable socket identity and visible process ownership for a full match. The report contains counts of database-unidentified rows owned by the auditor, owned by another process, or still unattributed. It omits process identifiers, command names, endpoints and credentials.

```sh
node ops/pilot/inventory-writer-audit.cjs /approved-private/writer-roster.json --local-socket-owners
```

`MATCHED` covers the connections in the two stable samples. `PARTIAL` indicates an unmatched row, unavailable owner, ambiguous row, or extra Linux socket. `CHANGED_DURING_SAMPLE` indicates that successive socket identities or owners differed. `UNAVAILABLE` covers unsupported platforms, unavailable tooling and unusable snapshots. The MongoDB audit status and exit code retain their original rules. `recoveryAuthorized` remains `false`. A snapshot covers the observation window. A deployment decision still requires the full host writer inventory and verified service hold.

On 2026-12-10, the exact CLI passed six checks on the existing iximiuz playground against authenticated standalone MongoDB 8.0.38 and Node.js v24.22.1. The quiet sample attributed one row to the observer and kept the audit `INCOMPLETE`. Another unauthenticated process using the observer's application name contributed two separately attributed rows. The same label on an authenticated writer still produced `BLOCKED` and exit code 3. The default CLI retained its earlier report shape. The fixture closed all sockets and an independent check found no running MongoDB process. Six Linux Jest checks passed, including hidden owners, socket replacement on the same endpoint and failed or malformed probe output. Windows passed 16 checks across the operations and audit suites, with five Linux-only cases skipped. V4.9 archive and its original HTML entry hashes matched. Private fixture `.local/evidence/jomla-audit-socket-cli-lab.cjs` SHA-256 `8cce6a89eb5d9befe658e53a38b40a67fb5a43a1863a00d7ef33117db37610c3`.
