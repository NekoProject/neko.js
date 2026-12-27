#!/usr/bin/env bash
#
# Copies the deps/ submodule revisions into flake.nix and relocks it. Run it after
# bumping a submodule: Nix cannot see submodule revisions, so without this it would
# keep building the old ones. With --check, only report a mismatch (needs no Nix).

set -euo pipefail

cd "$(dirname "$0")/.."

FLAKE="$(mktemp)"
trap 'rm -f "$FLAKE"' EXIT
cp flake.nix "$FLAKE"
STALE=0

sync() {
    local name="$1" rev="$2"
    if ! grep -qE "^ *$name = .*/[^/\"]+\"" flake.nix; then
        echo "flake.nix has no input for $name" >&2
        exit 1
    fi
    if ! grep -qE "^ *$name = .*/$rev\"" flake.nix || ! grep -qE "\"(rev|ref)\": \"$rev\"" flake.lock; then
        echo "$name: flake is not at $rev"
        STALE=1
        sed -E "s#^( *$name = .*/)[^/\"]+\"#\1$rev\"#" "$FLAKE" > "$FLAKE.new"
        mv "$FLAKE.new" "$FLAKE"
    fi
}

while read -r _ rev _ path; do
    sync "$(basename "$path")" "$rev"
done < <(git ls-files --stage deps | grep '^160000')
sync mbedtls-framework "$(git -C deps/mbedtls rev-parse HEAD:framework)"
sync simde "$(sed -n 's/^ *GIT_TAG *//p' deps/wamr/core/iwasm/libraries/simde/simde.cmake)"

if [ "$STALE" -eq 0 ]; then
    echo "flake.nix matches the submodules."
elif [ "${1:-}" = "--check" ]; then
    echo "Run scripts/sync-nix-deps.sh and commit the result." >&2
    exit 1
else
    cat "$FLAKE" > flake.nix
    nix flake lock .
fi
