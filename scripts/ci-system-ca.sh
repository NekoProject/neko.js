#!/usr/bin/env bash
#
# Installs CAs in the system for tests/test-tls-system-ca*.js, which do nothing otherwise, and leaves
# server certificates issued by them in $NEKO_TEST_SYSTEM_CA_DIR. Only runs on GitHub Actions, whose
# machines are thrown away afterwards: nothing removes the CAs again.

set -euo pipefail

if [ "${GITHUB_ACTIONS-}" != true ]; then
    echo "This installs CAs in the system and only runs on GitHub Actions." >&2
    exit 1
fi

# Git for Windows would take the subject /CN=... for a path. All files below are in the current directory.
export MSYS_NO_PATHCONV=1

mkdir "$RUNNER_TEMP/system-ca"
cd "$RUNNER_TEMP/system-ca"

ca_extensions='basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign'
server_extensions='subjectAltName=DNS:localhost,IP:127.0.0.1
extendedKeyUsage=serverAuth'

key() {
    openssl ecparam -genkey -name prime256v1 -noout -out "$1"
}

# issue <name> <subject> <key> <extensions> [<issuer>]: self-signed without an issuer.
issue() {
    local signer=(-signkey "$3")
    if [ $# = 5 ]; then
        signer=(-CA "$5.pem" -CAkey "$5-key.pem")
    fi
    openssl req -new -key "$3" -subj "/CN=$2" -out request.csr
    printf '%s\n' "$4" > extensions.cnf
    openssl x509 -req -in request.csr "${signer[@]}" -set_serial "0x$(openssl rand -hex 8)" -days 30 -sha256 \
        -extfile extensions.cnf -out "$1.pem"
}

# ca <name> [<extension>] [<issuer>]: <name>-ca.pem, and <name>-cert.pem for a server.
ca() {
    key "$1-ca-key.pem"
    issue "$1-ca" "neko.js test $1 CA" "$1-ca-key.pem" "$ca_extensions
${2-}" ${3:+"$3"}
    issue "$1-cert" localhost server-key.pem "$server_extensions" "$1-ca"
}

key server-key.pem
key root-key.pem
issue root 'neko.js test root' root-key.pem "$ca_extensions"

ca trusted
ca denied
ca code-signing 'extendedKeyUsage=codeSigning'
ca name-constraints 'nameConstraints=permitted;DNS:corp.example'
ca intermediate '' root
ca trust-as-root '' root
issue self-signed-cert localhost server-key.pem "$server_extensions"
cp self-signed-cert.pem self-signed-ca.pem
rm root-key.pem ./*-ca-key.pem

case "$RUNNER_OS" in
    macOS)
        keychain=/Library/Keychains/System.keychain
        trust() {
            sudo security add-trusted-cert -d -k "$keychain" "$@"
        }
        trust -r trustRoot -p ssl trusted-ca.pem
        trust -r trustRoot self-signed-ca.pem
        trust -r deny denied-ca.pem
        trust -r trustRoot -p codeSign code-signing-ca.pem
        trust -r trustRoot name-constraints-ca.pem
        trust -r trustAsRoot trust-as-root-ca.pem
        sudo security add-certificates -k "$keychain" intermediate-ca.pem
        dir="$PWD"
        ;;
    Windows)
        for name in trusted self-signed denied code-signing name-constraints; do
            certutil -f -addstore Root "$name-ca.pem"
        done
        certutil -f -addstore Disallowed denied-ca.pem
        certutil -f -addstore CA intermediate-ca.pem
        dir="$(cygpath -m "$PWD")"
        ;;
    *)
        echo "neko.js does not read the CAs of this system: $RUNNER_OS" >&2
        exit 1
        ;;
esac

# Last, so that the tests don't fail on CAs that were not installed.
echo "NEKO_TEST_SYSTEM_CA_DIR=$dir" >> "$GITHUB_ENV"
