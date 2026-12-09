# I1C.2G existing-lab preflight — BLOCKED

Date: 2026-12-09
Baseline: `feat/v49-ui-integration` at `637683085d140fb3308841b29cced90f744dee0d`.

V4.9 entry check: the original attached archive was reopened directly. Archive SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9`; direct ZIP entry `index.html` SHA-256 `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. This is an operations-only preflight; no UI screen or frontend file is affected, so there is no visual comparison baseline for this checkpoint.

## Existing lab inspection

Reused the saved Ubuntu playground. It is a general Ubuntu 24.04.5 environment, not the prepared Jomla pilot host. Read-only checks found:

- No `/srv/jomla-pilot`, `/etc/jomla-pilot`, `/var/lib/jomla-pilot`, or `/var/lib/mongodb`.
- `systemd` is running, and `flock` plus `systemd-analyze` are available.
- No Jomla, MongoDB, or Caddy service-unit files were installed. `mongod`, `mongosh`, `caddy`, and `npm` are absent.

The required reviewed release, installed unit pins, MongoDB instance, and target writer set therefore cannot be verified on this host. A native stale-admission crash/restart rehearsal cannot be performed or claimed here.

## Safety disposition

No repository release was transferred into the lab. No software was installed, no service or security setting was changed, no port was exposed, and no database or admission record was read or modified. The existing saved session was restarted; no new lab was created.

Keep the inventory repository unmounted and preserve all unresolved and legacy untagged admissions. Resume the native rehearsal only on the prepared isolated pilot host after confirming its reviewed release and unit hashes, database topology, and complete writer inventory.

Private terminal observations, including the exact playground identifier, are retained locally at `.local/evidence/inventory-i1c2g-preflight-20261209.md` and are excluded from Git.
