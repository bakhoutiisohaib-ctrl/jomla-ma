#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
fail() { printf 'D2_BLOCKED %s\n' "$1" >&2; exit 2; }
[[ $# == 1 && $1 == --disposable-lab ]] || fail 'explicit --disposable-lab required'
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || fail 'Linux x86_64 required'
[[ $EUID -ne 0 ]] || fail 'use an unprivileged disposable VM account'
[[ -r /etc/os-release ]] || fail 'os-release missing'
. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 ]] || fail 'Ubuntu 24.04 required'
for c in curl git gpg gpgconf sha256sum tar xz awk grep df mktemp env ldd; do command -v "$c" >/dev/null || fail "missing tool: $c"; done
grep -qw avx /proc/cpuinfo || fail 'AVX unavailable'
awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2} END {exit !(t>=3145728 && a>=1536000)}' /proc/meminfo || fail 'insufficient memory'
[[ $(df -Pk "$HOME" | awk 'END{print $4}') -ge 4194304 ]] || fail 'need 4 GiB free in home'
[[ $(df -Pk /tmp | awk 'END{print $4}') -ge 2097152 ]] || fail 'need 2 GiB free in /tmp'
work=$(mktemp -d "$HOME/jomla-d2.XXXXXXXX")
printf 'D2_WORKSPACE %s\n' "$work"
trap 'printf "D2_STOPPED line=%s; evidence=%s\\n" "$LINENO" "$work" >&2' ERR
mkdir "$work/home" "$work/gnupg" "$work/evidence"
chmod 700 "$work/gnupg"
# Public-key verification may start a homedir-scoped gpg-agent.
trap 'gpgconf --homedir "$work/gnupg" --kill gpg-agent >/dev/null 2>&1 || true' EXIT
cd "$work"
export PATH=/usr/bin:/bin
unset NODE_OPTIONS NODE_PATH BASH_ENV ENV
fetch() { env -i PATH=/usr/bin:/bin HOME="$work/home" curl --fail --show-error --silent --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 300 --retry 1 -o "$2" "$1"; }
commit=568945fe33771317e5c5c50a5cff65fdddd3facf
nodever=24.22.1
mongover=8.0.38
nodearchive=node-v${nodever}-linux-x64.tar.xz
mongoarchive=mongodb-linux-x86_64-ubuntu2404-${mongover}.tgz
printf 'Source commit: %s\nNode: %s\nMongoDB: %s\n' "$commit" "$nodever" "$mongover" | tee "$work/evidence/versions.txt"
uname -r >> "$work/evidence/versions.txt"
env -i PATH=/usr/bin:/bin HOME="$work/home" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 git init -q repo
env -i PATH=/usr/bin:/bin HOME="$work/home" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 git -C repo fetch --depth=1 https://github.com/bakhoutiisohaib-ctrl/jomla-ma.git "$commit"
env -i PATH=/usr/bin:/bin HOME="$work/home" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null git -C repo -c core.hooksPath=/dev/null checkout --detach FETCH_HEAD
[[ $(git -C repo rev-parse HEAD) == "$commit" ]] || fail 'source mismatch'
fetch "https://nodejs.org/dist/v${nodever}/${nodearchive}" "$nodearchive"
printf '%s  %s\n' 6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6 "$nodearchive" | sha256sum -c -
tar -xJf "$nodearchive"
nodebin="$work/node-v${nodever}-linux-x64/bin"
[[ $("$nodebin/node" --version) == "v$nodever" ]] || fail 'Node version mismatch'
fetch "https://fastdl.mongodb.org/linux/${mongoarchive}" "$mongoarchive"
fetch "https://fastdl.mongodb.org/linux/${mongoarchive}.sig" "$mongoarchive.sig"
fetch https://pgp.mongodb.com/server-8.0.asc server-8.0.asc
fingerprint=$(gpg --batch --homedir "$work/gnupg" --with-colons --show-keys server-8.0.asc | awk -F: '$1=="pub"{n++;p=1;next} p&&$1=="fpr"{print $10;p=0} END{if(n!=1)exit 1}')
[[ $fingerprint == 4B0752C1BCA238C0B4EE14DC41DE058A4E7DCA05 ]] || fail 'Mongo signing key mismatch'
gpg --batch --homedir "$work/gnupg" --import server-8.0.asc
gpg --batch --homedir "$work/gnupg" --verify "$mongoarchive.sig" "$mongoarchive"
sha256sum "$nodearchive" "$mongoarchive" >> "$work/evidence/versions.txt"
tar -xzf "$mongoarchive"
mongod="$work/${mongoarchive%.tgz}/bin/mongod"
[[ -x $mongod ]] || fail 'mongod missing'
if ldd "$mongod" | grep -q 'not found'; then fail 'Mongo shared library missing; see vendor prerequisites'; fi
"$mongod" --version > "$work/evidence/mongod-version.txt"
grep -Fx "db version v$mongover" "$work/evidence/mongod-version.txt" >/dev/null || fail 'Mongo version mismatch'
cd "$work/repo/backend"
env -i PATH="$nodebin:/usr/bin:/bin" HOME="$work/home" MONGOMS_DISABLE_POSTINSTALL=1 npm ci --include=dev --no-audit --no-fund > "$work/evidence/npm.log" 2>&1
cd "$work/repo"
run_test() {
  local mode=$1 rc=0 line result
  env -i PATH="$nodebin:/usr/bin:/bin" HOME="$work/home" TMPDIR=/tmp MONGOMS_SYSTEM_BINARY="$mongod" MONGOMS_VERSION="$mongover" node backend/scripts/verify-performance-d.cjs "--$mode" > "$work/evidence/$mode.log" 2>&1 || rc=$?
  printf '%s\n' "$rc" > "$work/evidence/$mode.exit"
  if [[ $rc != 0 ]]; then fail "$mode failed; inspect private log"; fi
  line=$(grep -m1 '^EVIDENCE_DIR /tmp/jomla-performance-d-' "$work/evidence/$mode.log")
  result="${line#EVIDENCE_DIR }/result.json"
  [[ -f $result ]] || fail "$mode result missing"
  "$nodebin/node" -e 'const a=require("node:assert/strict"),f=require("node:fs"),r=JSON.parse(f.readFileSync(process.argv[1])),lab=process.argv[2]==="lab",n=lab?40:2;a.equal(r.status,"PASS");a.equal(r.mode,lab?"--lab":"--smoke");a.equal(r.products,lab?1000:100);a.equal(r.requests,lab?640:32);a.equal(r.tradeJourneys,n);a.equal(r.offers,n*2);a.equal(r.threads,n);a.equal(r.notifications,n*5);a.equal(r.originalDatabaseUsed,false);a.equal(r.ownerPreviewTouched,false);a(r.minSampledFreeMiB>=(lab?900:700));a.equal(r.dbSamples.length,2);a(r.hostSamples.length>0);console.log(JSON.stringify({mode:r.mode,requests:r.requests,journeys:r.tradeJourneys,p95Ms:r.rows[0].p95Ms,peakInflight:r.rows[0].maxObservedInflight,minFreeMiB:r.minSampledFreeMiB}))' "$result" "$mode" | tee "$work/evidence/$mode-summary.json"
  cp -- "$result" "$work/evidence/$mode-result.json"
}
run_test smoke
run_test lab
printf 'D2_WORKLOAD_PASS evidence=%s\n' "$work/evidence"
