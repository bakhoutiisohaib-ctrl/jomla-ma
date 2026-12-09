# Pilot-OPS1 — reviewed preparation, not activation

These templates target a fresh, operator-reviewed Linux host and database. They contain public placeholders only. They do not install services, create users/indexes, change firewall rules, issue certificates, connect to the original database or activate a pilot. No real credentials belong in this directory.

## Release and process boundaries

Use one immutable, root-owned release at `/srv/jomla-pilot/releases/<reviewed-id>`. Caddy's static document root must equal that release's `frontend/build`; API and worker read the same absolute releasePath and manifest hash from `/etc/jomla-pilot/release.json` (root:jomla-pilot 0640, containing directory root:jomla-pilot 0750). The service user must be able to read, but never replace, the pin. Do not use a mutable `current` link. Both processes verify every listed source/build hash, reject extra source or environment files, and refuse a different Node version. Dependencies are installed separately from the reviewed lockfile and are not attested by the source manifest.

`prepare-release.cjs` makes a NEW offline candidate outside the source tree, with its compiled frontend and SHA-256 manifest. It excludes original environment files, media, database data, tests, old backups and node_modules. It never overwrites an output directory or switches an active pin. Example preparation only:

```sh
node ops/pilot/prepare-release.cjs /reviewed/source /reviewed/build /independent/new-candidate reviewed-id v24.22.1
```

Review the candidate contents and manifest before transferring anything. The compiled build must come from that same reviewed source with public API URL `/api`, no embedded credentials. Keep the exact frontend source/lockfile/build evidence separately. An approved Linux staging run must install locked dependencies (`npm ci --omit=dev` in backend) and verify native Sharp/libvips on that host; this is not performed by the packager.

Install reviewed copies of launch.cjs at `/srv/jomla-pilot/launcher/launch.cjs` and its unchanged sibling helpers as needed; only root may replace them. API and worker units invoke that launcher under shared generation.lock plus separate exclusive api.lock / worker.lock. tmpfiles creates the lock files without replacing their inodes, in a root-owned directory the service account cannot unlink. Parent launchers retain locks while children drain; KillMode=control-group prevents orphan children. Both roles use JOB_WORKER_MODE=external; API recovery loops and worker recovery loops may coexist as designed by the existing durable protocols.

Before any future generation switch, stop and inventory ALL writers (old units, CLI, cron, containers and manually started Node), verify their termination, acquire generation.lock exclusively, update the pinned launcher/spec and matching Caddy root, validate, then release the lock and start only the reviewed units. A second managed role fails its nonblocking lock. These locks do not fence an unmanaged or privileged old process. A fresh database identity unknown to old processes, revoked old access, non-login service user and process inventory are mandatory gates. Do not claim an old writer is excluded merely because the template has flock.

The two managed role units also assert that `/etc/jomla-pilot/writers-enabled` exists. The unit files and containing directory must be root-owned and writable only by the operator. Treat the permit as a root-owned regular file with no secrets. Its absence must survive reboots and configuration reconciliation. Automated provisioning and service startup must never recreate it. Leave it absent on a fresh install until the operator has verified the release, database identity, writer inventory and start prerequisites.

For recovery, the operator first atomically renames the permit to a unique held filename in the same persistent directory and synchronizes that filesystem. The operator then stops both managed units and all other approved writers, verifies the stop and excludes unmanaged processes and old database credentials. Only after those checks can the operator take `generation.lock` exclusively and perform the approved, retryable recovery. A recovery process exit releases the lock but must leave the permit held. On re-entry, reconfirm the writer hold and reacquire the exclusive lock before touching records. Keep the permit held until the outcome is verified. Release the maintenance lock, restore the same permit atomically, verify its persistence, and start only the reviewed roles. Creating an empty permit to bypass unresolved recovery is not permitted. Removing it alone does not stop processes that are already running.

Changing a MongoDB password does not by itself prove that an already authenticated writer lost access. For the prepared host, the operator must verify that the previous identity has no remaining write privileges and that requests are denied through both a retained connection and a new connection. Stop and drain already accepted work before using that result to proceed. The [lab reboot and credential rehearsal](../../docs/INVENTORY_I1C2_REBOOT_AND_DB_ROLE_20261209.md) records the scope of the standalone MongoDB observation.

The [read-only MongoDB writer inventory](../../docs/INVENTORY_I1C2_WRITER_AUDIT_20261209.md) compares an approved writer roster with effective privileges and looks for active and idle authenticated connections on the standalone host. A clear sample does not replace host process reconciliation or authorize recovery.

Each supervised child receives a fresh PILOT_RUNTIME_GENERATION UUID from launch.cjs; a supplied inherited value is overwritten, and preload.cjs refuses a missing or malformed value. Inventory access admissions record this UUID in both the Membership and staff-grant documents. Earlier admission records have no UUID and remain unclassified. The identifier is provenance for identifying which process admitted work, not a lock, proof that an older writer is stopped, or permission to clear an admission. Recovery still requires the complete writer-stop and lock procedure above.

`bash ops/pilot/check-lock-contract.sh` runs a synthetic Linux check using private temporary lock files only. It is useful for checking the shared-generation/exclusive-role flock pattern, but does not inspect installed units, inventory other writers, connect to MongoDB, or clear admissions. A pass is not target-host qualification; see `docs/INVENTORY_I1C2F_FLOCK_CONTRACT.md`.

## Files and permissions to approve on the target

| Template / path | Proposed destination / boundary |
| --- | --- |
| runtime.env.example | /etc/jomla-pilot/runtime.env, root:root 0600, fresh credentials only |
| release.json.example | /etc/jomla-pilot/release.json, root-owned pin, no credentials |
| *.service.example | /etc/systemd/system/, root-owned, API/worker separate role locks |
| jomla-pilot.tmpfiles.example | /etc/tmpfiles.d/jomla-pilot.conf; /run/jomla-pilot root-owned 0755 |
| Caddyfile.example | /etc/caddy/Caddyfile; static root only frontend/build |
| caddy-pilot.override.conf.example | /etc/systemd/system/caddy.service.d/pilot.conf |
| mongod.conf.example | new host MongoDB configuration, loopback + authorization |
| mongo-roles.json.example | review-only role specifications, not automatic user creation |
| /var/lib/jomla-pilot/uploads | application-owned 0700, persistent outside release; worker read-only; never served as a directory |
| /var/log/jomla-pilot/runtime | application-owned 0700, outside release, retention reviewed separately |
| /var/lib/mongodb | private MongoDB-owned persistent volume, outside application release |
| /etc/jomla-pilot-tls | root:caddy 0750, key 0640, trusted certificate via separately approved DNS-01 |
| wg0.conf.example / wireguard-client.conf.example | root-only protected configs; unique key per invited device |
| nftables.example.nft | proposed rules for review, never blindly replace a live firewall |

Symlink storage and storage inside a release are refused by the launcher. Never store sensitive supplier verification documents in the ordinary image folder. Backup database, images, role definitions, protected configuration and release pin together under an approved consistent procedure.

## Proxy, media and private data

Caddy binds only WireGuard 10.77.0.1:443, accepts the configured invited peer /32s by actual remote IP, and uses a trusted certificate prepared outside the application. Manual TLS disables automatic certificate requests. DNS, certificate renewal and real device trust still need operational tests. No HTTP Basic layer consumes the JWT Authorization header.

`handle @api` preserves the complete `/api` prefix, including `/api/media`, and the Bearer header. Express retains A/C1 ownership/public-eligibility checks and H5 independent image/business/authentication budgets. Caddy overwrites X-Forwarded-For/Host/Proto from the direct connection and removes Forwarded/X-Real-IP. TRUST_PROXY=1 is permitted ONLY with this single loopback proxy and denial of every direct API connection. Do not put another unreviewed proxy in front or trust arbitrary forwarded headers.

All API responses receive deferred `Cache-Control: private, no-store`, Pragma and Expires, including private media, failures and pending 202 responses. There is no image cache or filesystem alias. `/uploads`, AI enhancement, API docs, audit paths and `/api/suppliers/me/verify` remain blocked, including case variants. Verification intake stays unavailable until private document storage is separately approved; optional commercial verification is not a prerequisite for stores/products. Static .env/.git/backend/ops/node_modules/manifest paths are denied. Only frontend/build is the document root, with SPA fallback for direct product/store URLs.

The pinned pilot launcher sets PILOT_PROCESS_ROLE=api, and the API explicitly binds 127.0.0.1 even if systemd IP filtering is unavailable. Non-pilot direct startup retains its previous bind behavior; unmanaged processes are not qualified by this rule. The units' IPAddressDeny/Allow settings still require functioning systemd/cgroup/BPF support. Host and cloud firewall denial of API5000, Mongo27017 and Caddy admin2019, including IPv6, is mandatory; localhost upstream configuration alone does not isolate them. Outside-VPN denial must work even while Caddy is stopped. API/Mongo must never be publicly reachable.

Caddy's 12MiB whole-body limit complements the application's image limit; it is not a concurrency quota. AI credentials and GOOGLE_APPLICATION_CREDENTIALS remain empty, external discovery/terms flags false, Redis disabled and service egress localhost-only. The launcher refuses provider credentials or unapproved proxy/process settings. The existing AI button may remain visible but cannot call a real provider under this policy; no business UI change is included here.

## MongoDB privilege and index gates

Bootstrap fresh host admin credentials through a separately approved operator procedure. Never copy original credentials. Convert each mongo-roles entry to a Mongo custom role with resource `{db: APPROVED_DATABASE, collection: ''}`, inherited roles `[]`, and only its listed actions; use distinct accounts, passwords supplied outside source/logs. API/worker get app only, backup is read-only, index operator is separate, restore privileges are restricted to a NEW isolated restore target. No role grants cluster/admin access. Native Mongo access-control tests and host secret handling remain approval gates.

The operational preload sets Mongoose autoIndex=false and autoCreate=false BEFORE model imports. Runtime app accounts intentionally lack createIndex/createCollection privileges. Prepare required collections/indexes using the separate operator identity only after approved inspection. S1's exact partial unique index sourcing_creation_buyer_key must pass the existing read-only check; protected creation fails closed if missing/mismatched. No provisioning, backfill or original database access is performed here. Never grant the app a broad database-owner role to work around startup failure.

## Qualification and safe shutdown

Pin Node v24.22.1 LTS for the current candidate. Windows portable Node/Caddy checks are recorded externally under Pilot-OPS1; they do not qualify Linux systemd, flock, native modules, nftables, WireGuard or physical phones. A future security patch means a new tested pin, not silent replacement. 512MiB V8 old-space per Node process is not a total RSS/native memory cap. The 8GiB host / 1GiB WiredTiger cache are proposals requiring measured capacity, disk headroom and image growth estimates.

Read-only validation commands for an APPROVED prepared staging host, not activation:

```sh
systemd-analyze verify /etc/systemd/system/jomla-pilot-api.service /etc/systemd/system/jomla-pilot-worker.service
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
nft --check --file /reviewed/pilot-rules.nft
node scripts/check-pilot-blueprint.js
```

The last command checks text only and explicitly says deploymentReady=false. Preserve old evidence; save new results under a new external date directory. Native Caddy validate provisions modules/certificates without starting a listener; placeholders must first be replaced in an isolated copy. Test TLS, JWT forwarding, private/public media, H5 budgets, revoked publication, direct-port denial, role locks, shutdown/restart and device removal before any activation approval.

Pending durable operations are never erased by timeout. Stop new writes and allow existing supported workers to drain before maintenance. Do not restore old code that ignores receipts/intents/agreements. Keep the same supported generation for recovery; quarantine and escalate identity/price/version conflicts without forcing completion. A rollback needs compatible code and the preserved persistent database/media, never deletion of operational fields.

## Backup and remaining approval gates

Adopt and test the ACTUAL operational backup tool, encryption, independent destination, ownership, schedule, disk capacity and restore timing. Existing temporary BSON drills are not acceptance of a production backup mechanism. Quiesce all writers for the existing logical backup, or independently approve a consistent snapshot. Restore into a different empty database/new image directory, verify source hashes, media, indexes, receipts, pending intent and agreement, then resume using compatible code. Mongo users/configuration and secrets require separate protected backup; application backup alone is insufficient. See docs/BACKUPS.md as historical guidance, not automatic approval of destructive restore commands.

Uncompleted gates: Linux/native dependency and service qualification; firewall/VPN/IPv6 and process-exclusion tests; real DNS/TLS issuance and renewal; private secret management; approved consistent backup/restore; fresh database collections/index review and separate approval; storage/memory capacity; physical participant devices and operator monitoring/escalation ownership. No original index, service, DNS, firewall or deployment is changed by this package. The next step is isolated Linux operational qualification and backup drill under separate approval, before provisioning any original environment.

OPS4-A certificate-path correction: keep the certificate directory directly below /etc so Caddy can traverse its parents without access to the private application configuration directory. Directory root:caddy 0750; private key root:caddy 0640. API and worker explicitly deny this directory. Verify actual service identities on Linux before participant admission.

## Local operator monitor (inactive)

The independent, one-shot Node tool uses only built-in modules. It does not read dotenv, Mongo credentials, customer records or application logs. Run it as an operator on the approved host, using the approved loopback API port and an existing local filesystem path on the volume being monitored:

~~~sh
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor.cjs 5000 /var/lib/jomla-pilot 3000
~~~

Use only local disk paths, not network mounts. The monitor checks both health contracts, without following redirects, with a whole-HTTP-probe deadline (default 3000 ms) and a 1 KiB response limit. It reports structured JSON and exit 0 (healthy), 1 (warning) or 2 (critical/unknown). Missing or malformed samples fail visibly; no raw response, path, error, or secret is printed. Disk unavailable-to-unprivileged-users fraction: warning at 70%, critical at 85%. Host non-free memory fraction: warning at 80% in a single sample; cache and platform semantics mean this is not a sustained pressure or application RSS measurement. The volume and host must be reviewed separately from service cgroup limits. A real low-space alert is not permission to delete files.

This is a local signal generator, not an installed scheduler or notification service. Do not interpret a healthy readiness response as worker health. Queue lag, worker supervision, CPU/cgroup pressure, TLS expiry, backup freshness, external availability, persistent alert deduplication, escalation and independently tested delivery remain open. No automated remediation, cleanup, external connection or service configuration is activated. The service/host operator must approve monitoring cadence, retention and recipient before deployment.

## Queue and alert continuity monitor (inactive, phase B)

Use a separately provisioned read-only MongoDB identity for the approved pilot database, with find on backgroundjobs, quoterequests, messagethreads, sourcingrequests and suppliers and listCollections on that database. Do not use the API, backup, restore or index operator credentials. The operator supplies MONITOR_MONGODB_URI through a private environment; the tool never loads dotenv. It accepts only an authenticated explicit IPv4 loopback URI with matching database/authSource and no other options. URI syntax cannot prove the account's privileges; qualify the restricted account separately.

~~~sh
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-queue.cjs 5000 /var/lib/jomla-pilot APPROVED_DB /var/lib/jomla-monitor/alerts.json
~~~

Use a fresh dedicated state path in a private operator-owned, non-symlink directory outside the release, application storage and served files. The command combines phase A health/resource checks with ten queue/recovery checks. Each sub-count is capped at 100 (100 means at least 100) and queries use a server-side deadline, with bounded client pool/timeouts. This is not a transactional snapshot. Failed jobs and expired/malformed running leases are critical; pending/retry jobs overdue by 60 seconds and recovery journals overdue by five minutes are warnings; missing/malformed active deadlines are also flagged. Explicit dead/paused or exhausted creation, message, sourcing and verification operations are critical. Message counts refer to affected thread documents, not individual messages. Future retries and completed operations are excluded. Missing collections or query failure produce unknown (overall critical), never a healthy sample. A healthy empty queue does not demonstrate worker liveness.

One state file belongs to one scope (API port, disk path, database and Mongo port). An exclusive lock rejects concurrent state updates; a new temporary file is synced and renamed. Invalid or cross-scope state is refused rather than overwritten. A stale lock after process interruption requires operator inspection and explicit recovery. Events are opened, changed and recovered; unchanged state/code emits no repeat event. Unknown is an observability failure, not proof of recovery. The last sample's events are persisted in state and printed, not an append-only delivery queue; a crash between persistence and stdout or a subsequent sample can lose an undelivered event. Do not treat this as guaranteed notification delivery. No scheduling, external recipient, worker heartbeat, CPU/cgroup sampling, backup/TLS monitoring, acknowledgement or delivery retries are configured. Keep all native qualification and operational approval gates open.

## Host monitoring sample C (inactive)

This separate one-shot command uses built-in Node modules, a fixed read-only systemctl show query, local host CPU counters, a public certificate file and metadata from an explicitly selected completed backup archive. It does not read the TLS private key, use the API environment, connect to MongoDB or contact any external service.

~~~sh
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-host.cjs /etc/jomla-pilot-tls/fullchain.pem /var/backups/jomla-pilot/exports/REVIEWED_ARCHIVE APPROVED_DB
~~~

Worker: loaded/active/running service with positive MainPID is a supervisor-level signal only; it does not prove the worker is making progress. Non-Linux, unavailable systemd or malformed response is unknown (critical overall). CPU: one-second aggregate host sample, warning at 80%; not sustained or cgroup utilization. Certificate: public leaf date window only, warning at 21 days remaining, critical outside validity; no hostname, chain, trust, renewal or served-certificate verification. Backup: outcome and manifest consistency, source DB, media-included marker, manifest hash and completion age; warning at 24h, critical at 26h. This is not full archive verification, restore proof, or off-host copy freshness. Select the latest successfully verified archive explicitly; no automatic discovery or destructive action.

Inactive systemd service/timer examples use a separate unprivileged operator identity, a pinned reviewed release, fixed public certificate and backup archive paths, no network, no capabilities and read-only filesystem. Five minutes after completion, with a first boot-relative delay, is proposed cadence for C only. Exit 1/2 are diagnostic classifications logged to journal; execution failure is distinct. Do not install/enable until native review; provision only narrowly scoped read access to public certificate and backup metadata, not private keys, application credentials or full backup contents. No permission change is performed here. Keep A/B independently qualified; this template does not schedule A/B. Worker heartbeat, integrated durable alert delivery, CPU/cgroup pressure, external endpoint/TLS, actual native timers and off-host backup remain open.

## Integrated local alert outbox D (inactive)

Use a new private operator-owned ledger file outside the application, release, served files and backup archive. Do not reuse a phase B state file. With the same approved read-only MONITOR_MONGODB_URI environment as B:

~~~sh
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-outbox.cjs init PORT ABS_DISK APPROVED_DB ABS_PUBLIC_CERT ABS_BACKUP_ARCHIVE ABS_LEDGER
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-outbox.cjs sample PORT ABS_DISK APPROVED_DB ABS_PUBLIC_CERT ABS_BACKUP_ARCHIVE ABS_LEDGER
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-outbox.cjs list PORT ABS_DISK APPROVED_DB ABS_PUBLIC_CERT ABS_BACKUP_ARCHIVE ABS_LEDGER
node /srv/jomla-pilot/releases/REVIEWED_ID/ops/pilot/monitor-outbox.cjs ack PORT ABS_DISK APPROVED_DB ABS_PUBLIC_CERT ABS_BACKUP_ARCHIVE ABS_LEDGER OLDEST_EVENT_ID
~~~

These are operator command shapes with placeholders, not installed services. Explicit init is required once and refuses an existing ledger. Sampling combines the 18 A/B/C indicators. State and pending transitions are committed together to one bounded file with an exclusive lock, synced temporary file, atomic rename and parent-directory sync on Linux. Older or equal sample timestamps are rejected, including out-of-order overlapping samples. Store only fixed signal names, codes, states, event IDs and timestamps; no business data, credentials or metrics in the ledger. Archive path can rotate without changing the monitoring scope. Scope changes require separate reviewed ledger handling, not silent replacement.

Pending events remain ordered and stable across invocations and are not discarded on recovery. Confirm only the oldest event after actual operator receipt. Repeating the last confirmed event is harmless; older or out-of-order confirmations refuse. Acknowledged events are removed from the pending queue, not retained as an audit archive. Maximum 512 pending events and 256 KiB; full storage refuses new transitions without discarding pending events or advancing the observation. Exit 3 signals configuration, storage, capacity or acknowledgement error; sample exits 0/1/2 retain the health severity contract. Inspect stale locks and corrupt or missing ledgers explicitly; never delete or reinitialize automatically. A hard interruption during a commit can require inspection; Linux directory-sync and power-loss semantics are unqualified. A local sample can miss an outage between observations, and a full queue or disk can prevent recording new incidents.

No transport, external recipient, continuous scheduler, durable delivery retry, worker heartbeat or operator acknowledgement channel is installed. This local outbox implements persistent pending transitions and manual confirmation only; future delivery must use stable IDs and tolerate repeated transmission. The C-only timer is not an integrated D scheduler. Do not activate any timer or alter permissions until native qualification and owner review.
