#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 0 ]]; then
  printf 'Usage: %s\n' "$0" >&2
  exit 64
fi
command -v flock >/dev/null || { printf 'BLOCKED: util-linux flock is unavailable\n' >&2; exit 2; }

tmp=$(mktemp -d "${TMPDIR:-/tmp}/jomla-pilot-flock-check.XXXXXX")
chmod 700 "$tmp"
generation_lock="$tmp/generation.lock"
api_lock="$tmp/api.lock"
worker_lock="$tmp/worker.lock"
api_ready="$tmp/api.ready"
worker_ready="$tmp/worker.ready"
api_pid=''
worker_pid=''
: > "$generation_lock"
: > "$api_lock"
: > "$worker_lock"

fail() { printf 'FAIL: %s\n' "$1" >&2; exit 1; }
cleanup() {
  set +e
  for pid in "$api_pid" "$worker_pid"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null
  done
  [[ -n "$api_pid" ]] && wait "$api_pid" 2>/dev/null
  [[ -n "$worker_pid" ]] && wait "$worker_pid" 2>/dev/null
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_ready() {
  local marker="$1" pid="$2"
  for _ in {1..100}; do
    [[ -e "$marker" ]] && return 0
    kill -0 "$pid" 2>/dev/null || fail "holder exited before acquiring locks: $marker"
    sleep 0.05
  done
  fail "timed out waiting for lock holder: $marker"
}
expect_conflict() {
  local lock="$1" label="$2" result
  if flock --exclusive --nonblock --conflict-exit-code 73 "$lock" true 2>/dev/null; then
    fail "$label unexpectedly acquired an exclusive lock"
  else
    result=$?
  fi
  [[ "$result" -eq 73 ]] || fail "$label failed for an unexpected reason (exit $result)"
}

flock --shared --nonblock --no-fork "$generation_lock" \
  flock --exclusive --nonblock --no-fork "$api_lock" \
  /bin/sh -c 'umask 077; : > "$1"; exec sleep 60' sh "$api_ready" &
api_pid=$!
wait_ready "$api_ready" "$api_pid"
printf 'PASS: API acquired shared generation + exclusive API lock\n'

expect_conflict "$api_lock" 'duplicate API role'
printf 'PASS: duplicate API role was refused\n'

flock --shared --nonblock --no-fork "$generation_lock" \
  flock --exclusive --nonblock --no-fork "$worker_lock" \
  /bin/sh -c 'umask 077; : > "$1"; exec sleep 60' sh "$worker_ready" &
worker_pid=$!
wait_ready "$worker_ready" "$worker_pid"
printf 'PASS: worker role coexisted with API under shared generation lock\n'

expect_conflict "$generation_lock" 'generation switch while roles are active'
printf 'PASS: exclusive generation switch was refused while a role held the shared lock\n'

kill -TERM "$api_pid"
wait "$api_pid" 2>/dev/null || true
api_pid=''
if flock --exclusive --nonblock --conflict-exit-code 73 "$api_lock" true 2>/dev/null; then
  printf 'PASS: API role lock released after API process termination\n'
else
  fail 'API role lock remained held after API process termination'
fi
expect_conflict "$generation_lock" 'generation switch while worker remains active'
printf 'PASS: worker continued to block generation switch after API stopped\n'

kill -TERM "$worker_pid"
wait "$worker_pid" 2>/dev/null || true
worker_pid=''
if flock --exclusive --nonblock --conflict-exit-code 73 "$generation_lock" true 2>/dev/null; then
  printf 'PASS: exclusive generation lock acquired after both roles stopped\n'
else
  fail 'generation lock remained held after both role processes terminated'
fi

printf 'PASS: synthetic flock lock-contract check completed\n'
printf 'LIMIT: temporary locks only; this does not qualify installed systemd units, writer inventory, MongoDB, or stale-admission recovery\n'
