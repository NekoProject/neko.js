#!/usr/bin/env bash
#
# Prints the version deploy-types.yml publishes @neko.js/types as, based on the one in CMakeLists.txt:
#
#   scripts/types-version.sh release 26.12.0   that version, or an error if CMakeLists.txt has another
#   scripts/types-version.sh snapshot          26.12.1-master.<commit time>.g<commit>, for HEAD

set -euo pipefail

cd "$(dirname "$0")/.."

part() {
    sed -nE "s/^set\(TJS__VERSION_$1 \"?([^\")]*)\"?\)$/\1/p" CMakeLists.txt
}

major="$(part MAJOR)" minor="$(part MINOR)" patch="$(part PATCH)" suffix="$(part SUFFIX)"

case "${1-}" in
    release)
        version="$major.$minor.$patch$suffix"
        if [ "${2-}" != "$version" ]; then
            echo "cannot release ${2-}: CMakeLists.txt has version $version" >&2
            exit 1
        fi
        ;;
    snapshot)
        time="$(TZ=UTC git show -s --date=format-local:%Y%m%d%H%M%S --format=%cd HEAD)"
        commit="$(git rev-parse HEAD)"
        # The `g` keeps an all-digit hash from being a number, which semver does not let start with 0.
        version="$major.$minor.$((patch + 1))-master.$time.g${commit:0:7}"
        ;;
    *)
        echo "usage: types-version.sh release <version> | snapshot" >&2
        exit 2
        ;;
esac

echo "$version"
