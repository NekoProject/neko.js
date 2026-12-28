#!/usr/bin/env bash
#
# The version that deploy-types.yml and release.yml publish under, based on the one in CMakeLists.txt:
#
#   scripts/version.sh release 26.12.0   prints that version, or fails if CMakeLists.txt has another
#   scripts/version.sh snapshot          prints 26.12.1-master.<commit time>.g<commit>, for HEAD
#   scripts/version.sh set <version>     writes a version printed by the above into CMakeLists.txt

set -euo pipefail

cd "$(dirname "$0")/.."

part() {
    sed -nE "s/^set\(TJS__VERSION_$1 \"?([^\")]*)\"?\)$/\1/p" CMakeLists.txt
}

major="$(part MAJOR)" minor="$(part MINOR)" patch="$(part PATCH)" suffix="$(part SUFFIX)"
current="$major.$minor.$patch$suffix"

# npm drops leading zeros, so it would publish 27.01.0 as 27.1.0, and bash reads 08 as an octal number.
number='(0|[1-9][0-9]*)'
identifier="($number|[0-9]*[A-Za-z-][0-9A-Za-z-]*)"

# Leaves the parts of the version in BASH_REMATCH.
check() {
    if [[ ! "$1" =~ ^$number\.$number\.$number(-$identifier(\.$identifier)*)?$ ]]; then
        echo "not a version (YY.MM.MICRO, without leading zeros): $1" >&2
        exit 1
    fi
}

case "${1-}" in
    release)
        version="$current"
        if [ "${2-}" != "$version" ]; then
            echo "cannot release ${2-}: CMakeLists.txt has version $version" >&2
            exit 1
        fi
        check "$version"
        ;;
    snapshot)
        check "$current"
        time="$(TZ=UTC git show -s --date=format-local:%Y%m%d%H%M%S --format=%cd HEAD)"
        commit="$(git rev-parse HEAD)"
        # The `g` keeps an all-digit hash from being a number, which semver does not let start with 0.
        version="$major.$minor.$((patch + 1))-master.$time.g${commit:0:7}"
        ;;
    set)
        version="${2-}"
        check "$version"
        sed -E \
            -e "s/^(set\(TJS__VERSION_MAJOR) .*/\1 ${BASH_REMATCH[1]})/" \
            -e "s/^(set\(TJS__VERSION_MINOR) .*/\1 ${BASH_REMATCH[2]})/" \
            -e "s/^(set\(TJS__VERSION_PATCH) .*/\1 ${BASH_REMATCH[3]})/" \
            -e "s/^(set\(TJS__VERSION_SUFFIX) .*/\1 \"${BASH_REMATCH[4]-}\")/" \
            CMakeLists.txt > CMakeLists.txt.new
        mv CMakeLists.txt.new CMakeLists.txt
        ;;
    *)
        echo "usage: version.sh release <version> | snapshot | set <version>" >&2
        exit 2
        ;;
esac

echo "$version"
