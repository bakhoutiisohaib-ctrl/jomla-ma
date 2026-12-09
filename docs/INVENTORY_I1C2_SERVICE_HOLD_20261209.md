# Linux service hold during inventory recovery

Date 2026-12-09. Baseline `4090cd63ed94a12af59439ca1f1249e5073a9420` on `feat/v49-ui-integration`. Reopened the original V4.9 archive and its direct HTML entry. Their SHA-256 values match `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. No screen is in scope.

The previous [interruption drill](INVENTORY_I1C2_INTERRUPTED_RECOVERY_20261209.md) showed that the exclusive generation lock is released when the recovery process dies. The two reviewed systemd templates now require an operator-owned persistent start permit. The offline blueprint checker also requires the assertion in both units. The permit is absent by default.

## Six checks on the existing Linux lab

Built the actual frontend from the pinned checkout and used the normal release packager. The candidate contained 226 hashed files. The frontend build entry SHA-256 was `893be3b290eebd25c11b0ebb0ada3ac0d545a1fea142f644504ba8a4552a61da`. The release manifest SHA-256 was `f75fb73c541d76baa4d2aea1ec33229b14c3cece2c074846c07a0a1813a5ac11`. Locked backend runtime packages installed, and Sharp loaded libvips 8.18.7.

1. Loaded hash-checked, uniquely named runtime copies of the two reviewed service templates. They invoked the pinned launcher and preload, and systemd 255 verified the copies.
2. Both roles refused to start when the permit was absent.
3. With the permit present, the actual API passed its loopback readiness endpoint and the actual worker reported that it started. The supervisor and child for each role ran under the selected nonlogin identity and held the generation lock.
4. The operator moved the permit to a separate file on the same filesystem, synchronized the directory, and stopped both roles. The rehearsal killed the process holding the exclusive recovery lock. After lock release and `systemctl daemon-reload`, start requests for both roles still failed the permit assertion and neither had a main process.
5. After restoring the permit, both roles started again and received fresh runtime UUIDs.
6. The harness stopped MongoDB and unloaded the test units. An independent check found no process or unit still running from this fixture.

The application used a fresh authenticated MongoDB 8.0.38 instance and the repository's restricted application role. The lab copies mapped only the service paths, Node binary, account and Mongo readiness dependency to fixture equivalents. MongoDB was managed by the harness and used a readiness anchor for the Jomla unit dependency. No proxy or public listener was in the scope.

The first run reached actual application startup, but the test treated a stopped unit with cached failed state as active. A separate retry using an unmapped numeric user correctly failed before starting the executable. The final run used an existing unused nonlogin lab identity and verified assertions and process absence, with 6/6 and exit 0. Exact private harness SHA-256 `6365caa334a4a32b96f83e61c6d8f054167c954d93a60b841195b3a4f141a379`.

The pilot operations regression passed 15/15 on Windows. Both checked-in unit templates match the normalized Linux templates used to create the fixture unit copies. The recorded manifest belongs to the executed candidate, before this documentation and offline checker update.

## Remaining target acceptance

The lab verified explicitly attempted service starts and a systemd reload after interruption. Host reboot, actual deployment identities and paths, and exclusion of external or unmanaged writers still require verification on the prepared host. Absence of the permit prevents starts through the reviewed units. It does not stop a process already running or fence a writer using another entry point. Keep inventory unmounted pending complete writer inventory and target verification.
