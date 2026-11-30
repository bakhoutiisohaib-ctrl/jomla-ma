# E4B.2A — local Linux process-identity separation rehearsal — 2026-12-01

Status: **PASS scoped local process identity / Unix socket permission tests; E4B.2 native lab and live upstream acceptance OPEN.** Source de2c4da713db9a6760194b5d8bfd66c92982d3ae. iximiuz labctl SSH reattempt returned authentication required (exit 1); no new lab, no bypass. Windows worktree clean; remote ref matched. Used separate Linux tool container kernel 6.18.57 and Node 22.16.0, not the iximiuz systemd host. PID 1 is supervisord. Exact IPC source and original tests checked against Git blobs 05f6ff434fc4bf5299e29b42132f08b48077e7a2 and 4fb48e80f95ee23fcb3ae2b9355a33a8d06602c7. Original native test suite freshly passed 11/11 (7.155 s).

## Actual independent process rehearsal

Root-owned fresh temporary parent directory mode 0755. Broker UID 61051, primary shared group 61053; client UID/GID 61052 with supplementary group 61053; outsider UID/GID 61054 no shared group. Checked these numeric identities absent from local passwd/group records; no user/group accounts created. setpriv applied no-new-privs and empty capability bounding set; client /proc/self/status independently showed zero effective capabilities and NoNewPrivs=1. Broker-owned setgid socket directory mode 2750; actual socket owner broker, group shared, mode 0660. Random 32-byte HMAC key in root-owned group-read-only file mode 0440. Synthetic broker-only file mode 0400. Generated a real temporary RSA2048 pair, signed synthetic bytes, injected local public-key fixture (not Google key or login token). Broker/client processes distinct.

Eight grouped checks passed:
1. Socket ownership, group, type and mode.
2. Authorized separate UID fetches correct public key, verifies real synthetic RSA signature; unknown key authenticated null.
3. Client cannot read broker-only file, unlink socket or rewrite shared key.
4. Outsider cannot read key, traverse socket directory or connect.
5. Authorized filesystem group with wrong HMAC key fails closed.
6. SIGKILL of owned broker leaves stale socket; client lookup fails closed.
7. Replacement broker refuses stale socket without deleting it (exit 1).
8. Operator removes only owned stale socket after confirmed child death; replacement starts and authorized client succeeds; SIGTERM gracefully removes socket.

Harness exit 0. Independent process and directory readback: no processes under these test UIDs and no jomla-ipc-id-* directories remain. No private key, shared key or private fixture committed. Exact executed harness blob 9a28632cfcae2e06820390f6a6a2f4bb6fa2fb9d retained beside this evidence. To reproduce only in a fresh disposable Linux environment with root, setpriv and Node, export exact source backend/ and copy verify-identities.cjs to the temporary workspace root beside backend/, then run node verify-identities.cjs. Do not run on original or production hosts; choose unused UIDs/GIDs.

## Operational finding and boundaries

Stale socket after abrupt exit requires an operator-reviewed lifecycle cleanup or safely provisioned service RuntimeDirectory. Do not implement unconditional unlink; prove ownership, confirmed process death, safe directory and replacement behavior. No systemd service tested, no actual network sandbox enforcement, no broker-to-Google live TLS, no real token, no OAuth consent, no production readiness claim. Existing E4A public JWKS probe remains independent. Next E4B.2B native systemd distinct identities / egress / lifecycle and actual Google key resolver through broker after lab authentication. E4B real login remains OPEN. No runtime integration, UI, production or DNS changes.
