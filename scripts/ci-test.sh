#!/usr/bin/env bash
#
# Runs all tests with the neko and the test libraries in build/. On GitHub Actions, each failed test
# also becomes an annotation, which can be read without the log:
#
#   gh api repos/NekoProject/neko.js/check-runs/<job id>/annotations

set -uo pipefail

cd "$(dirname "$0")/.."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The tests share the esbuild that `neko bundle` downloads, and would all download it at once.
./build/neko bundle tests/helpers/bundle-input.js "$tmp/bundle.js" || exit 1

./build/neko test tests/ 2>&1 | tee "$tmp/log"
status=${PIPESTATUS[0]}

if [ "${GITHUB_ACTIONS-}" = true ] && [ "$status" != 0 ]; then
    # GitHub keeps 10 annotations per step and 4096 characters of each.
    awk '
        function escape(s) { gsub(/%/, "%25", s); gsub(/\n/, "%0A", s); return s }
        function tail(s) { return length(s) > 3500 ? "...\n" substr(s, length(s) - 3500) : s }
        function annotate(title, message) { printf "::error title=%s::%s\n", title, escape(tail(message)) }
        function flush() {
            if (name == "") return
            if (++failures <= 9) annotate(name, body)
            else rest = rest name ": " cause "\n"
            name = body = cause = ""
        }
        { gsub(/\033\[[0-9;]*m|\r/, ""); all = tail(all $0 "\n") }
        /^test-[^ ]+\.js +(OK|SKIP|FAIL|TIMEOUT)$/ {
            flush()
            if ($2 == "FAIL" || $2 == "TIMEOUT") name = $1
        }
        name != "" {
            body = body $0 "\n"
            if (cause == "" && previous == "stderr:") cause = $0
            previous = $0
        }
        END {
            flush()
            if (rest != "") annotate("More failed tests", rest)
            if (!failures) annotate("The test runner failed", all)
        }
    ' "$tmp/log"
fi

exit "$status"
