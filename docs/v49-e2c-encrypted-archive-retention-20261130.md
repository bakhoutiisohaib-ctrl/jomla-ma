# E2C — encrypted archive rehearsal and retention dry-run — 2026-11-30

Status: **E2C scoped native rehearsal PASS. Independent cleanup and retention verification completed; E2D encrypted restored-app acceptance next.** Parent 3cf19b6882389090657c3d331f1df2eb721ec6ed. Existing iximiuz kernel 6.12.119, GnuPG 2.4.4; exact E2B synthetic archive and corrected backup validator reused. No production environment, original database, off-host service or UI change.

## Actual lab encryption rehearsal

Source validated (22 collections). Generated ephemeral lab-only RSA3072 recovery and wrong-recipient keys, in separate mode-0700 GnuPG homes; encryption writer imported only public key and fingerprint matched. Verified writer had no secret key. Encrypted archive using AES256 and recipient public key; ciphertext mode 0600. Both public-only writer and wrong key failed decryption. Bit-flipped and truncated ciphertext rejected; any partial plaintext output from failed decrypt removed, never extracted. Correct recipient decrypt returned DECRYPTION_OKAY and GOODMDC. Tar member paths/types checked against trusted original fixture and all 48 file hashes matched. Corrected validator accepted the recovered archive (22 collections, one media file). Temporary verified tar removed. Process exit 0, including trap stopping the three homedir-specific GnuPG agents. Test keys and synthetic evidence retained in isolated lab. SSH authorization expired before the subsequent independent lab verification; no claim of independently verified post-run process/key cleanup. This is a rehearsal, not a production encryption utility or signed archive. Public-key encryption alone does not authenticate the creator. Production requires verified recipient fingerprint, protected off-host recovery key, authenticated provenance, bounded extraction, encrypted off-host transport and periodic actual recovery testing. Do not use ephemeral unprotected test keys for production.

References: https://gnupg.org/documentation/manuals/gnupg/Operational-GPG-Commands.html and https://www.gnupg.org/documentation/manuals/gnupg24/gpg.1.html.

## Retention planner

Proposed policy (owner has not approved deletion): latest verified snapshot per last 7 populated UTC days, 4 populated ISO weeks and 3 populated months; retain newest two verified snapshots and every held/unverified record. Input is an externally verified inventory, not a verifier. Strict schema, unique safe identifiers, timestamps UTC/not future, bounded input. Only dry-run output; no filesystem deletion or provider action. Reference retention model: https://restic.readthedocs.io/en/stable/060_forget.html. No restic installation claimed.

After lab authentication expired, tested exact new Python scripts in separate local Linux tool environment (Python 3.13.5, kernel 6.18.57), 7/7 unittest cases, exit 0. Dense 120-record fixture retained 11 unique records across overlapping buckets and marked 109 for review, no deletion. Also tested holds/unverified, minimum two, same-day ties, refusal of invalid/duplicate/oversize data and no input mutation. Tested blobs f4957d61a5bde9a84c1f4bc8ec9cd4b3d5e389bf and cc52f0157fc51b57e9d3b26318b60ac0d157f5b4. No native iximiuz planner run claimed.

Next: reauthorize existing lab; independently check crypto test cleanup, run same retention tests there, then restore the decrypted archive into a fresh Mongo instance and exercise actual application routes in E2D only after E2C scope closed. Off-host storage, production key management and live retention/deletion remain separate OPEN obligations. No actual customer data or keys committed.


## Independent native follow-up at e1e5ce2

Reauthorized the same playground on 2026-11-30. Read-only process scan found zero E2C-owned encryption processes. Key homes are 0700, ciphertext 0600, and retained disposable recovery-key files 0600. Writer secret-key count is zero. No temporary plaintext tar remained; the previously verified recovered fixture and disposable keys are retained privately for the recovery drill. No keys or archive bytes are committed.

Exported exact e1e5ce2 source into a fresh lab workspace. Native Python 3.12 retention tests passed 7/7 (exit 0). A separate actual CLI run with 120 synthetic daily records retained 11 and returned 109 review candidates. No deletion occurred. Source hash and independent cleanup findings are in [native evidence](evidence/v49-e2c-20261130/e2c-final.json); [test output](evidence/v49-e2c-20261130/retention-tests.txt).

E2C is closed within this synthetic encryption/retention dry-run scope. Production key management, signed provenance, off-host transport/storage and deletion authorization remain open. E2D will freshly decrypt the ciphertext and restore actual application state into another disposable Mongo instance.


E2D subsequently passed fresh decryption, four negative decryptions and two independent actual restored-app drills (5/5 and 6/6 grouped assertions), with complete BSON/index/options/media verification and independent cleanup. See [E2D acceptance](v49-e2d-encrypted-restored-app-20261130.md).
