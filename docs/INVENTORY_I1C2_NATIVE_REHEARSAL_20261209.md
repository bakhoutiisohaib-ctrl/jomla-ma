# Inventory crash and recovery rehearsal on the existing Linux lab

Date 2026-12-09. Source `399752be0d2c82a0f93c6fd90b8b4d0592616f35` on `feat/v49-ui-integration`. The original V4.9 archive and its direct `index.html` entry matched SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. This operations exercise affects no screen.

The [host preflight](INVENTORY_I1C2G_EXISTING_LAB_PREFLIGHT_20261209.md) correctly found that the pilot release and services were absent. The restored lab drive also contained the runtimes used in the previous native trials. Reused Node 24.22.1 and MongoDB 8.0.38 with a clean checkout, `npm ci --ignore-scripts` from the existing lockfile, and a dedicated synthetic WiredTiger database bound to loopback. The lab reported Ubuntu 24.04.5, kernel 6.12.119, systemd 255 and util-linux flock 2.39.3.

## Final native result

Seven grouped assertions passed in one run with exit 0.

1. Two transient units ran as the lab user in separate cgroups. Both shared the generation lock and each held its own exclusive role lock.
2. The real inventory repository recorded the same runtime UUID in both admission documents. A test hook paused the actual staff movement before its stock head write.
3. systemd sent SIGKILL to the API supervisor alone. Its child disappeared and its cgroup contained no surviving process. The API role lock became available and the worker continued to block exclusive generation access.
4. A replacement acquired the API lock and used a different runtime UUID. Both admission arrays and the stock head matched the values recorded before the crash. The membership change returned busy and the grant revocation remained pending.
5. After the replacement and worker disconnected normally and stopped, the harness took the generation lock exclusively. It removed only the two identified admissions from the database it created. Two separately seeded untagged admission records remained unchanged.
6. Retrying the pending revocation completed it, a staff stock write was refused, and the stock head and ledger still showed only the opening event.
7. No rehearsal unit remained running, and an independent process check found no mongod after exit.

The transient supervisors used the repository's child environment generator and equivalent lock ordering. The stock operation and admissions were exercised through the repository and actual MongoDB. The test paused the operation at a controlled point and started the replacement explicitly. It did not use the full pinned launcher or installed deployment units. The fixture cleanup is scoped to the harness database and is not an operator tool.

## Other checks and limits

- The tracked Linux flock check passed all 7 assertions. The inventory repository suite passed 35/35 on the lab with `--experimental-vm-modules` and the pinned MongoDB binary. The initial plain Jest run encountered the driver metadata error described in [MongoDB NODE-7832](https://jira.mongodb.org/browse/NODE-7832). No runtime or test source was changed to rerun the suite.
- The pilot operations suite passed 15/15 on Windows using its existing local blueprint input. The Linux checkout lacked that input. The first rehearsal attempt also exposed a test unit working directory issue. A subsequent run verified the crash and revocation behavior, then reported an error when it tried to stop units that systemd had already removed after graceful shutdown. The final run used an explicit working directory and stopped only units still loaded.
- The matching executed harness is retained privately. SHA-256 `af23f724d31b7d78a337d0a2fb5437c937115e4fa18a1a8919ac5365b4df33cf`. Test databases remained isolated and stopped after the rehearsal.
- Live activation still requires installed release and unit verification, complete target writer inventory and an approved recovery procedure that covers interrupted cleanup across both admission documents. Inventory remains unmounted. Existing application admissions were outside this rehearsal.
