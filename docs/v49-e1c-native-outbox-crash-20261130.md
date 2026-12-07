# E1C — native alert outbox crash/recovery — 2026-11-30

Status: **PASS scoped native filesystem/process-crash acceptance; E1 overall OPEN.**
Parent documentation: fdcbff4556fb0b4a4def9bc5db53975c80e6812f. Runtime source: 177b3ea31fb88cd6b60bbd8b824f7a7c6fdf1a57. Existing iximiuz disposable Ubuntu 24.04, kernel 6.12.119, Node 24.22.1 from D2. All four monitoring modules byte-compared against the pinned source. E1B's original ledger with 22 pending events and 18 indicator states was copied to a unique lab workspace, mode 0600. Original SHA-256 checked unchanged after the run. No app/runtime, UI, production or database changes.

## Execution and observed results

Actual native outbox init/list/append/ack methods used on separate copies. Actual child processes executed append, with instrumentation of fs.rename solely in the test child to pause at controlled boundaries. Parent received IPC boundary marker, sent SIGKILL to that owned child, awaited its exit and inspected ledger, lock and temporary file. After-commit boundary occurs after the real append returns (including Linux parent-directory sync and lock removal). No source changes.

| Group | Result | Observed |
|---|---|---|
| Ordered acknowledgement | PASS | Reject out-of-order without mutation; repeated last acknowledgement idempotent; all 22 acknowledged |
| SIGKILL before rename | PASS | 22 original events; lock and one temp retained; automatic access refused; controlled manual cleanup after confirmed child exit, replay produces 23 |
| SIGKILL after rename | PASS | 23 events including new readiness incident; original 22 unchanged; stale lock refused; no temp; controlled manual cleanup after confirmed exit, reopen preserves 23 |
| SIGKILL after completed commit | PASS | 23 events preserved, no lock/temp, reopen without manual cleanup |
| Corruption and wrong scope | PASS | Invalid state refused, bytes unmodified |
| Saturation | PASS | 512 events; 513th transition refused OUTBOX_FULL; bytes and all 512 pending events unchanged |
| Cleanup and original preservation | PASS | No lock/temp residue in test copies; original E1B SHA-256 verified |

Stale-sample replay refused at all three crash boundaries after recovery. Ledger mode 0600 verified. Process exit 0; raw evidence status PASS_NATIVE_OUTBOX_CRASH, 7/7 grouped assertions. The raw evidence and harness are retained in the isolated lab; results transcribed here from actual remote output.

## Boundaries and next step

This is a process-crash experiment, not hard power loss, storage failure or off-host transport acceptance. Rename-after-crash readback was observed on the running OS before directory fsync, not claimed durable through power loss. Stale locks require confirmed operator recovery; no automatic lock removal was added. Manual removal was performed only on dedicated test copies after the owned child was confirmed dead. Full ledger rejects further recording until acknowledgements free space; no silent drop. Exactly-once external notification delivery is not claimed. E1D must address integrated scheduling, worker progress and operational acceptance separately; no production activation or release authorized.
