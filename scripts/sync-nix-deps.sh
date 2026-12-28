#!/usr/bin/env bash
#
# Copies the deps/ submodule revisions into flake.nix and relocks it. Run it after
# bumping a submodule: Nix cannot see submodule revisions, so without this it would
# keep building the old ones. With --check, only report a mismatch (needs jq, but no Nix).

set -euo pipefail

cd "$(dirname "$0")/.."

FLAKE="$(mktemp)"
trap 'rm -f "$FLAKE"' EXIT
cp flake.nix "$FLAKE"
STALE=()

from_lock() {
    jq -r --arg input "$1" --arg part "$2" --arg kind "$3" \
        '.nodes[.nodes[.root].inputs[$input] // ""][$part][$kind] // "nothing"' flake.lock
}

# `kind` is what the URL in flake.nix pins, named as in flake.lock: a commit (rev) or a tag (ref).
sync() {
    local name="$1" kind="$2" rev="$3" locked
    if ! grep -qE "^ *$name = .*/[^/\"]+\"" flake.nix; then
        echo "flake.nix has no input for $name" >&2
        exit 1
    fi

    # `original` repeats the URL, but Nix builds `locked`, and resolving a merge conflict can
    # leave the two at different commits. Which commit a tag stands for is not known offline,
    # so for a tag only `original` is checked.
    locked="$(from_lock "$name" original "$kind")"
    if [ "$kind" = rev ] && [ "$locked" = "$rev" ]; then
        locked="$(from_lock "$name" locked rev)"
    fi

    if ! grep -qE "^ *$name = .*/$rev\"" flake.nix; then
        echo "$name: flake.nix is not at $rev"
    elif [ "$locked" != "$rev" ]; then
        echo "$name: flake.lock is at $locked, not at $rev"
    else
        return 0
    fi
    STALE+=("$name")
    sed -E "s#^( *$name = .*/)[^/\"]+\"#\1$rev\"#" "$FLAKE" > "$FLAKE.new"
    mv "$FLAKE.new" "$FLAKE"
}

while read -r _ rev _ path; do
    sync "$(basename "$path")" rev "$rev"
done < <(git ls-files --stage deps | grep '^160000')
sync mbedtls-framework rev "$(git -C deps/mbedtls rev-parse HEAD:framework)"
sync simde ref "$(sed -n 's/^ *GIT_TAG *//p' deps/wamr/core/iwasm/libraries/simde/simde.cmake)"

if [ "${#STALE[@]}" -eq 0 ]; then
    echo "flake.nix and flake.lock match the submodules."
elif [ "${1:-}" = "--check" ]; then
    echo "Run scripts/sync-nix-deps.sh and commit the result." >&2
    exit 1
else
    cat "$FLAKE" > flake.nix
    # `nix flake lock` would keep a wrong `locked` whose `original` matches flake.nix.
    nix flake update "${STALE[@]}"
fi
