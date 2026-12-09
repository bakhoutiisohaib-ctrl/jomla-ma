# Inventory writer hold after reboot and MongoDB role revocation

Date 2026-12-09. Branch baseline `5e9b3a071dea8267d3e239fc6f86e42867324dba`. The original V4.9 ZIP and direct HTML entry matched SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. The existing Ubuntu lab was reused.

## Boot-time check

Reused the exact two path-adjusted unit files and Mongo readiness anchor archived by the [previous native service hold rehearsal](INVENTORY_I1C2_SERVICE_HOLD_20261209.md). The two Jomla unit copies were temporarily enabled under their fixture names. The root-owned permit remained held. A real guest reboot changed the kernel boot ID. The new boot journal recorded both automatic starts failing the permit assertion, and both main PIDs were zero. The unit files still matched the archived copies byte for byte. Disabled the two test boot entries, stopped the readiness anchor and archived all three fixture unit files. The independent readback found no remaining installed fixture units.

The boot proof uses the new boot journal and process state. The initial post-boot script stopped on a transient assertion property read. It was followed by direct journal evidence for both roles before cleanup. No second reboot was needed.

## Existing MongoDB connection

A separate authenticated loopback MongoDB 8.0.38 fixture used the prior checked-out application role specification and Node 24.22.1. The client connected directly, outside the Jomla service units. Six grouped checks passed and the harness exited 0.

1. The original client inserted a synthetic document through the restricted application role.
2. Changing the fixture password blocked a fresh login with the original password.
3. The already authenticated client still inserted a document after the password change. Driver monitoring confirmed the same connection was used.
4. Revoking the old user's application role denied writes on the same connection and on a freshly authenticated connection using the rotated password.
5. The replacement identity wrote successfully. Readback found exactly the three confirmed documents and neither denied insert.
6. The clients and MongoDB stopped. A separate process check found no remaining mongod.

Private harness SHA-256 `3e13aff95990a604e0f5d24cea8e009dc97e00acb36f705777c89f9533ab1347`.

## Remaining target acceptance

Password rotation alone did not fence a connection that had already authenticated. Verify that old identities lose authorization, that fresh and already authenticated clients are denied writes, and that previously admitted operations have drained before recovering records. The role revocation exercise checked new requests on an open connection. It did not test cancellation of a write already accepted by the server, replica or router authorization caching, or the actual deployment's credentials and writer inventory. Inventory remains unmounted.

[MongoDB user updates](https://www.mongodb.com/docs/manual/reference/method/db.updateuser/) and [role revocation](https://www.mongodb.com/docs/manual/reference/command/revokerolesfromuser/).
