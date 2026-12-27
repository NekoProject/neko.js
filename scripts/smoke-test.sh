#!/usr/bin/env bash
#
# Runs a neko executable through the parts that depend most on the platform it was built for:
#
#   scripts/smoke-test.sh [--no-ffi] <path to neko>
#
# Pass --no-ffi for the static Linux executables, which have no neko:ffi. This is a quick check for
# executables built on another machine; `neko test tests/` covers much more, but needs the libraries
# that `make` puts into build/.

set -euo pipefail

ffi=1
if [ "${1-}" = --no-ffi ]; then
    ffi=0
    shift
fi
if [ $# -ne 1 ]; then
    echo "usage: smoke-test.sh [--no-ffi] <path to neko>" >&2
    exit 2
fi

neko="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
# Not `neko run tests/<name>.js`: on Windows, a script given with forward slashes fails to import
# its helpers (NJS-50).
cd "$(dirname "$0")/../tests"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

failed=0
check() {
    echo "== neko $*"
    "$neko" "$@" || { echo "FAILED: neko $*" >&2; failed=1; }
}

check --version
# Downloads esbuild, so it also covers DNS and the built-in CA certificates.
check bundle helpers/bundle-input.js "$tmp/bundle.js"
check run test-compile.js
check run test-fetch.js
check run test-storage.js
check run test-wasm-import-worker-concurrent.js
if [ "$ffi" = 1 ]; then
    check run test-ffi-dlopen-libname-alias.js
fi

exit "$failed"
