# E2D ? actual application recovery from encrypted archive ? 2026-11-30

Status: **PASS within the disposable native lab scope.** E2C native cleanup/retention acceptance was synchronized at 1d935eb98ab5b9d02ebb212a288dbbaf99c28adb before this drill. Application source was exported from e1e5ce2ef231e05c2832d036eda88ae9dce54ea8. The existing playground and pinned Node 24.22.1 / MongoDB 8.0.38 were reused; backend lockfile matched the reused dependencies. Corrected backup service Git blob remained 28eaf8f34519199dd3db36974b61826583de61ca.

## Fresh decrypt and archive verification

Used the existing E2C ciphertext, freshly decrypted into a new private E2D workspace. The earlier recovered plaintext directory was not used as the restoration input. Correct-recipient GnuPG exited 0 and returned DECRYPTION_OKAY and GOODMDC. The public-only writer, wrong recipient, bit-flipped ciphertext and truncated ciphertext each failed decryption. Their partial output files were removed before extraction; none was passed to the application.

The plaintext tar writer was limited to 64 MiB by RLIMIT_FSIZE. Before writing extracted files, the drill required relative member paths without traversal/backslashes, unique normalized names, only regular files/directories, at most 128 members, exact expected file sizes and a 64 MiB total limit. The trusted E2B fixture's file inventory and SHA-256 hashes served as the explicit test provenance anchor. All 48 files matched, totaling 31185 bytes. Extraction used newly created private paths and ignored archive ownership/permissions. Temporary plaintext tar was removed in finally cleanup, and the three homedir-specific GnuPG agents were stopped.

Public-key encryption alone does not authenticate an archive's creator. This drill used the trusted original synthetic fixture hashes to establish content provenance. It does not provide a general production encryption/extraction utility. References: https://github.com/gpg/gnupg/blob/master/doc/DETAILS and https://docs.python.org/3.12/library/tarfile.html.

## Actual restored application acceptance

Reused the reviewed E2B resume harness with only its source/workspace/archive/target paths adapted, then added complete data readback before commercial mutations. Backend dotenv loading was neutralized and original-database configuration pointed to a disabled loopback destination. Test-only tokens were freshly derived from restored synthetic accounts.

Two independent Node processes and fresh Mongo instances restored the freshly decrypted archive into distinct disposable target databases and media directories:

- First restore: **5/5 grouped assertions PASS**, exit 0.
- Final restore with complete archive readback: **6/6 grouped assertions PASS**, exit 0.

The final run compared raw BSON document SHA-256 multisets for every collection, all index definitions, collection options and every media checksum against the decrypted archive. Counts matched **22 collections, 22 documents, 68 indexes and one PNG**.

Actual Express routes returned public product/image HTTP 200, with exact restored image bytes. Buyer A and B read their own RFQs (200) and were denied cross-account RFQs (403) in both directions. The supplier responded to the restored pending RFQ at 95 MAD/unit and the buyer accepted the 1900 MAD agreement. The run verified one offer, one decision notification, completed decision state and closed conversation. The previous 4500 MAD agreement remained deep-equal, and exactly two RFQs existed.

The first five groups cover fresh restoration/application connection, public catalog/media, buyer access isolation, pending-RFQ continuation and unchanged prior agreement. The sixth group adds complete BSON/index/options/media comparison before the application writes new commercial state.

## Independent cleanup and evidence

After both processes exited, an independent process scan found zero E2D/E2C-owned processes and zero mongod processes in the lab. Temporary plaintext tar and failed-decryption outputs were absent. The trusted source fixture, decrypted archive and ciphertext hashes were independently unchanged after restoration. Disposable recovery keys remain in the original private lab homes with the modes independently checked in E2C; no keys, ciphertext, account data or raw application logs are committed.

- [Decrypt and negative cases](evidence/v49-e2d-20261130/decryption.json)
- [First restored application result](evidence/v49-e2d-20261130/first-restored-app.json)
- [Final complete restored application result](evidence/v49-e2d-20261130/verified-restored-app.json)
- [Independent cleanup/readback](evidence/v49-e2d-20261130/cleanup.json)
- [Source/runtime/harness provenance](evidence/v49-e2d-20261130/provenance.json)

Raw harnesses and private logs are retained only in the isolated lab. The evidence records their hashes. No application code correction was necessary for E2D.

## Acceptance boundary

E2C and E2D are closed for these synthetic lab rehearsals. The retention tool remains dry-run only and no backup deletion is authorized or performed. This exercise used actual application HTTP routes via Supertest and fresh standalone loopback Mongo, test-only account tokens and a small synthetic image/data fixture. Production login/session recovery, TLS/browser/device acceptance, protected production recovery keys, authenticated archive provenance, encrypted off-host storage/transport, scheduling, production RTO/RPO and live-data qualification remain separate open obligations. The V4.9 frontend and production environment were not changed.
