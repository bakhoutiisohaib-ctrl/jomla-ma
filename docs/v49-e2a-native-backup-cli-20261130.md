# E2A — Native Linux logical backup/restore CLI — 2026-11-30

Status: **PASS scoped native CLI acceptance after correction; E2 overall OPEN.**
Parent c31a9d4d8d92e01c0862a15e33a8ae5ef108f9e7; initial runtime source 177b3ea31fb88cd6b60bbd8b824f7a7c6fdf1a57. Existing disposable iximiuz Ubuntu 24.04, kernel 6.12.119, Node 24.22.1 and MongoDB 8.0.38 reused from D2. Source checkout clean, backend lockfile SHA-256 matched reused dependencies. No original DB, production configuration, provider or frontend changes.

## Initial run and reproduced gap
Actual scripts/backup.js and scripts/restore.js used in independent processes against authenticated loopback Mongo, new dbpath, separate synthetic source and empty restore target; source writer disconnected before backup. Read-only backup user denied insert (13); restoration identity denied source read (13). Three collections, 1000 synthetic product records + 40 synthetic RFQ records and an empty validated collection, two binary media fixtures totaling 1.25 MiB. Raw per-document BSON hashes, index definitions, collection options and restored media hashes matched; source unchanged. Backup 188 ms, restore 254 ms. Existing archive, source target, occupied target and corrupt BSON refused. However validateBackup accepted a copy with missing outcome.json, although the manifest was marked complete. This is a reproduced completion-marker validation gap, not evidence of data loss.

## Correction and independent retest
validateBackup now requires the final backup outcome (regular file, at most 64 KiB, parseable JSON), operation/status complete, matching source, timestamps and document/collection/media counts; valid ordered timestamps and safe total count. Validation occurs before restore connection or target mutation. Checksums remain integrity checks, not authentication. Added one grouped regression with eleven variants: missing, malformed, oversize, wrong operation/status/source/start/completion/collection/document/media count. Each refuses restore and leaves target collections and media destination absent.

Native Jest backup suite 12/12 PASS, exit 0 (MongoMemoryServer requested 5.0.19 but explicitly used pinned 8.0.38; experimental VM warning observed). Docs translation replacement initially failed in the remote patch script, after code/test changes were applied; documentation corrected separately without changing tested code.

Fresh complete CLI retest: 5/5 grouped assertions PASS, 1040 documents, 3 collections, 2 media files; exact BSON/index/options/media comparison and unchanged source. Backup 206 ms; restore 331 ms. Missing outcome now rejected by validator and actual restore CLI before target collections/media creation. Existing archive/source/occupied target/corrupt archive refusals repeated. Mongo stopped in both runs; independent process scan found no owned E2A mongod. Exit 0. Test evidence/harness retained in isolated lab, no private data/credentials committed.

Tested Git blob IDs:
- backend/services/backup.js: 28eaf8f34519199dd3db36974b61826583de61ca
- backend/tests/backup.test.js: acb23b21f30df978051e9c24cbc0ddccc53724bb

## Boundaries
Synthetic binary files, not application image decoding or real customer content. Logical per-collection backup requires quiescent writers; no atomic snapshot, power-loss durability, encrypted/off-host archive, production backup schedule, users/roles or replica-set recovery claim. Timing is only this small synthetic fixture, not production RTO/RPO. E2B independent restore and actual restored-app commerce/media/privacy acceptance on Linux are next. Full operational backup retention/transport and production qualification remain OPEN.
