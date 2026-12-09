# I1C.2F synthetic pilot-lock contract check

Date: 2026-12-09
Baseline: `feat/v49-ui-integration` at `ab778911e07e8ae4a483a874118fcfa7d918e93a`.

V4.9 entry check before this subphase: archive SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9`; direct ZIP `index.html` SHA-256 `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. No visual screen or frontend code is affected.

## Purpose and scope

Added `ops/pilot/check-lock-contract.sh` to exercise the nested shared-generation and exclusive-role `flock` pattern used in the reviewed API/worker unit templates. It creates private temporary lock files, starts only its own short-lived `sleep` holders, and removes only its own temporary directory on exit.

The check covers seven assertions:

1. API can acquire a shared generation lock and its exclusive role lock.
2. A second API cannot acquire the same exclusive role lock.
3. Worker can coexist with API under the shared generation lock while holding its own exclusive role lock.
4. An exclusive generation switch is refused while either role holds the shared lock.
5. The API role lock is released after its holder exits.
6. The worker continues to block a generation switch after API exits.
7. The exclusive generation lock is available after both test holders exit.

Run it on Linux with:

```sh
bash ops/pilot/check-lock-contract.sh
```

The `flock` behavior is documented by util-linux; systemd's `KillMode=control-group` behavior is documented separately. Those references describe the component contracts, not this target host: https://man7.org/linux/man-pages/man1/flock.1.html and https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html

## Verification and limits

The exact committed candidate passed `bash -n` and all seven assertions in the available isolated Debian GNU/Linux 13 (trixie) environment, kernel 6.18.64, util-linux `flock` 2.41.5. It was not run on the pilot host.

The exact API and worker unit templates also passed `systemd-analyze --root=<temporary-root> --recursive-errors=yes verify` using systemd 257.13 in that environment. The alternate root supplied synthetic target units, a stub `mongod.service`, and placeholder executable paths, so this is a unit parser/directive check only. It does not verify target binaries, installed unit copies, runtime startup, cgroup behavior, or the target systemd version. The `--root` and `verify` behavior follows the systemd-analyze manual: https://www.freedesktop.org/software/systemd/man/latest/systemd-analyze.html

This is a synthetic lock-mechanics and unit-parser check only. It does not read or touch the installed `/run/jomla-pilot` locks, verify installed target unit copies, prove `KillMode` on the target, inventory all writers, connect to MongoDB, simulate an application crash, classify pre-tag admissions, or clear any admission. A passing result cannot establish that unmanaged or privileged writers are stopped or fenced.

The connected Desktop Commander device is Windows; no prepared Linux pilot host is online. Inventory remains unmounted. Do not use this check as authorization to change generations or recover records. The native gate remains blocked until the actual isolated pilot host, installed unit pins, complete writer inventory, and crash/restart stale-admission rehearsal are verified. Existing untagged admissions remain preserved and unclassified.

No application route, database, production configuration, UI, or deployment was changed.
