# Project workflow

Start with `docs/HANDOFF.md` for current scope, outstanding gates and evidence,
and `docs/NEW_MACHINE.md` for portable setup. Update the handoff when a phase ends.

The owner requested GitHub synchronization after each completed development
phase (2026-11-21). Commits and ordinary pushes are authorized for that purpose.
Follow `docs/GITHUB_SYNC.md`: review the diff, perform targeted verification,
document limits, exclude secrets/private runtime evidence, commit, push, and
verify that the remote branch tip matches the local commit. Report failures
honestly; do not force-push, rewrite history, or deploy as part of synchronization.

Preserve unrelated work and original databases. Do not delete data, upgrade
dependencies, change DNS/security settings, or open public ports without a
specific user instruction. Use isolated synthetic data for tests.

## Mandatory V4.9 UI LOCK (owner decision, 2026-12-02)

Read and enforce [docs/V49_UI_LOCK.md](docs/V49_UI_LOCK.md) before any development phase. Before every phase, subphase, corrective batch and interrupted resumption, reopen and verify the original ZIP and its HTML entry directly, inspect the affected reference screen, and record the baseline. Prior screenshots or reports do not substitute for this check. Visual parity with the hash-pinned original V4.9 archive is a mandatory acceptance criterion alongside functional and security tests. Do not advance on FAIL or BLOCKED; do not redesign or densify the UI without explicit owner approval. Preserve all earlier security, data and Git rules. Store raw reference/evidence privately. No deployment is authorized.
