#!/bin/sh

set -e

if [ "$1" != "${1#-}" ]; then
    # if the first argument is an option like `--help` or `-h`
    exec neko "$@"
fi

if [ "$1" = "repl" ]; then
    exec neko
fi

case "$1" in
    run | eval | serve | test | bundle | compile | app )
    # if the first argument is a known command
    exec neko "$@";;
esac

exec "$@"
