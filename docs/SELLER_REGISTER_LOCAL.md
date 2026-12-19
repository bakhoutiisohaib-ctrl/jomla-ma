# Local seller register and recovery checks

19 December 2026. This is the storage checkpoint for the opt-in seller office. All work used synthetic accounts and temporary profiles on the development machine. The application still mounts the register only in test mode with the office switch enabled. A supplier must own the account. Staff, buyers and guests cannot read or post to the register.

## How to repeat the rehearsal

Build the seller preview as described for port 5058 in [the workstation guide](NEW_MACHINE.md). Use the same frontend files. From the backend directory, run the following with the existing project dependencies and a compatible local MongoDB test binary.

```powershell
node scripts/preview-isolated.js --office sales
```

Open [the local supplier page](http://127.0.0.1:5059/supplier) with the synthetic owner in the preview script. Use invented data only. Stop the process with Ctrl+C and wait for exit. Open the same profile to continue. Each start uses a new session secret, so sign in again. The existing 5055–5058 modes remain disposable.

The profile, logs, media and sibling archives live under `.jomla-synthetic-office` in the current user's home, outside Git. Names start with a lowercase English letter, contain only lowercase letters, digits and hyphens, and have at most 56 characters. A profile with missing metadata or an invalid seed identity stops for inspection. It cannot silently receive a fresh set of demonstration data.

An orderly shutdown waits for HTTP requests and the worker. A change in the register entry count triggers a complete local backup, including media. A media-only change needs a manual backup. After an unclean stop, the next startup checks the existing book and copies a nonempty book before it opens the HTTP listener. Check the backup result in the console. If a copy fails, preserve the profile and examine the error before retrying. A failed or incomplete destination is never reused.

With the preview stopped, use new names for the archive and recovery target. The CLI uses a dedicated loopback database with its own generated name. It accepts no application database URI or arbitrary filesystem destination.

```powershell
node scripts/office-local.js backup sales manual
node scripts/office-local.js restore manual restored
node scripts/preview-isolated.js --office restored
```

For a shutdown copy, substitute the printed `auto-...` archive name for `manual` in the restore command. Validate the seller, media, stock, credit, profit and last operation in the new profile. Keep the source untouched. A restore verifies the archive before creating a destination, restores data, indexes and media, and checks the seller identity and journals before writing the readiness marker. No automatic cutover occurs.

## Storage contract

- The key is the authenticated owner and organization. An operation uses its original request key and revision. Repeating the same payload returns the existing receipt. A different payload with that key, or a stale competing command, returns a conflict.
- The current rows live in `merchant_registers`. At 256 rows or 1 MiB of committed rows, the next write stages those rows in `merchant_register_pages` and conditionally replaces the head. A legacy register can produce a larger first page. Its first successful write upgrades it. A read leaves the legacy record unchanged.
- Only the pages referenced by the committed head contribute to balances. Interrupted staging can be retried. Sequence, identity, page links and BSON checksums are checked on read. A separate first-entry receipt in `merchant_register_origins` detects loss of an acknowledged head even when there are no sealed pages. The receipt is written after publication and before acknowledgement. An identical retry can finish an interrupted receipt.
- A detected integrity fault stops reads and writes for the affected register with a private HTTP 503. Offline checks also reject orphaned pages and receipts. Preserve the source and recover a verified archive to a new profile.

## Verification on Windows

Started from `bddd6fa`. Reopened the pinned V4.9 ZIP and its HTML entry and checked both hashes against [the visual lock](V49_UI_LOCK.md). Reviewed the seller markup and styles. This change has no frontend source or layout edits. The 5058 and 5059 servers returned byte-identical copies of eight paths including seller, login, HTML, CSS and JavaScript from the existing optimized seller build. Anonymous register reads returned 401 on both and 404 in the default 5055 mode. This is file and access verification. Full visual acceptance with equivalent data and a new physical phone check remain open.

- 282 backend checks passed in 14 suites, including 21 register checks. Scope covered journal, office, durability, backup, inventory quantities and repositories, products, creation retries, update reliability, media privacy, quote requests, sourcing and offer submission.
- 200 seller frontend checks passed in 12 suites. Existing React test warnings about asynchronous state updates and a repeated image fixture key remain. This was a targeted run with the existing build.
- Reproduced a missing small head returning an empty response before the fix. The regression now verifies HTTP 503 for reads and writes, isolation from a second owner, and correct recovery when the head is present.
- A legacy book crossed the old 10 MiB cap. Another book passed 513 operations, two sealed pages, a disk restart, media restore, first-operation replay and an independent 514th write. Corrupt archive bytes were rejected before a destination was created.
- A separate HTTP rehearsal recorded 18 units, sold six at 25 MAD each with 50 MAD collected, returned one to stock, collected 15 MAD more and recorded a 5 MAD expense. Unit cost was 15 MAD. Stock of 13, credit of 60 MAD and profit of 45 MAD were identical after restart and restoration. A pre-restart session was denied.
- Ran both backup modes and recovered an automatic copy. A further 2.50 MAD expense on the copy survived abrupt termination of the isolated application process. The next start took a verified archive at six entries and a repeated request left profit at 42.50 MAD. The source retained its five entries and 45 MAD profit. Also repeated the HTTP rehearsal with the manual archive and a new destination.

## Remaining boundaries

All copies are local and unencrypted. A second profile on one disk cannot protect against losing that disk. Checksums detect accidental changes and do not authenticate data against an administrator who can rewrite every copy. The history is still read in full when rebuilding a book. The tests do not establish production throughput, replication, power-loss behavior of a physical disk or recovery from total device loss. Separate work is needed for off-device encrypted backups, retention, monitoring, load testing and production access review. The live inventory writer, production database, publishing, DNS and paid media generation remain untouched.
