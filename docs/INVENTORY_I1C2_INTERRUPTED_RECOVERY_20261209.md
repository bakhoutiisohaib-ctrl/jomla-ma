# Inventory recovery interrupted between durable writes

Date 2026-12-09. The branch started at `5cc4790d542cf09b3e3c33ddd9171adfb2d2b094`. The lab reused the application checkout at `399752be0d2c82a0f93c6fd90b8b4d0592616f35`. Git confirmed the intervening commit changed documentation only. The original V4.9 ZIP and direct `index.html` entry matched SHA-256 `5125a431b05c4e975e221991cb1cda69682b22c713f85a18b78c126e1a4db7b9` and `927901518b55674939608ca9b08802eff0a1f169da3012ba716d1c33f21cf903`. No screen was in scope.

## Evidence from the existing lab

The [previous Linux drill](INVENTORY_I1C2_NATIVE_REHEARSAL_20261209.md) was extended in a fresh private directory with a dedicated loopback MongoDB 8.0.38 database and the same Node 24.22.1 and systemd 255 runtime. The inventory repository wrote both tagged admissions. A test hook paused the staff operation just before its conditional stock update. The supervisor was killed, a replacement process loaded the same durable state, and both managed test roles drained and stopped before recovery.

- The first recovery subprocess acquired the exclusive generation lock and journaled removal of the exact membership admission. It was killed with SIGKILL before changing the grant. The membership was clear, the grant still had its original admission and remained in the closing state, and the stock head matched the original read.
- A second subprocess acquired the same lock after the first had exited. It recognized the membership admission as absent and removed only the matching grant admission. The harness killed it after the grant write was acknowledged and before it returned success.
- The third call reacquired the lock and reported both admissions already absent. The same two untagged admissions on other synthetic records remained unchanged. Retrying the owner's revocation succeeded and a staff write was refused. The stock head matched the pre-crash values and the ledger contained only the opening event.

The private harness checked the synthetic database marker, membership version, pending grant revision, exact admission IDs, actor, right and runtime UUID. A competing exclusive lock returned the expected conflict while each interrupted recovery process was alive and could be taken after it exited. Both managed test roles remained stopped across the two interruptions.

## Result and remaining gate

All 10 grouped assertions passed in a single run with exit 0. Syntax and SHA-256 matched the retained executed harness, `de3b38fdd247898cfa6b927e4edf92a7e94141607efd9dd9bcc5c427d2dd6feb`. Independent readback found no running drill service or mongod. This is new evidence for the interrupted synthetic procedure. The preceding Jest results remain evidence from their own runs.

The exclusive flock ends with its process. The exercise therefore relies on keeping all writers stopped while the recovery process is down, including across interruptions. Target acceptance still requires pin verification on the actual isolated operating environment, a complete inventory of writers, and an operational procedure that enforces that hold across interruption. The current lab still has no installed pilot paths or service units. Inventory remains unmounted, and existing application admissions were outside the test.

MongoDB documents independent atomicity for single-document writes. [MongoDB write atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/).
