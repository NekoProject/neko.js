---
sidebar_position: 2
title: CLI Reference
---

# CLI Reference

The `neko` binary is the entry point to neko.js. It runs scripts, evaluates expressions, serves HTTP applications, runs tests, bundles and compiles code, and provides an interactive REPL.

```bash
neko [options] [subcommand] [args]
```

Run `neko --help` for a summary, or `neko <subcommand> --help`-style usage by invoking a subcommand with missing arguments.

## Global options

These options apply before the subcommand:

| Option | Description |
|--------|-------------|
| `-v`, `--version` | Print the version (`v<version>`) and exit |
| `-h`, `--help` | Print help and exit |
| `-e EXPRESSION`, `--eval EXPRESSION` | Evaluate a JavaScript expression, like [`neko eval`](#neko-eval). What follows is not run as a subcommand, but the expression can read it from `neko.args` |
| `--memory-limit LIMIT` | Set the memory limit (in bytes) for the JavaScript runtime |
| `--stack-size SIZE` | Maximum JavaScript stack size, in bytes (default: 1024 KB) |
| `--wasm-stack-size SIZE` | WebAssembly stack size, in bytes (default: 512 KB) |
| `--tls-ca FILE` | Path to a PEM file with the CA certificates to trust, instead of all [default ones](#ca-certificates) |
| `--preload FILE` | Load a module before the program (`run`, `eval`, `serve`, the REPL or stdin), and in every Worker before its script. Can be repeated; the modules load in the given order, each one finishing (including top-level `await`) before the next |

For example, to make a polyfill available to code you can't or don't want to change:

```bash
neko --preload ./buffer-shim.js run app.js
```

A preload is an ordinary module, and a module only runs once. If a preload is the file of the program or imports it, that file has already run when the program would start, and doesn't run again. As in Node.js, `import.meta.main` is `false` in it. The same applies to the file of a Worker.

## Subcommands

### `neko run`

Run a JavaScript program.

```bash
neko run app.js
```

| Option | Description |
|--------|-------------|
| `--import-map FILE` | Path to an [import map](guides/modules.md#import-maps) JSON file, for the program and every Worker |

If the file ends in `.wasm`, `neko run` acts as a [WASI](#running-wasi-modules) runner instead of evaluating JavaScript.

#### Exit codes

A program chooses its exit code with `neko.exit(code)`. Otherwise it is:

| Exit code | Meaning |
|-----------|---------|
| `0` | The program ran to its end, and there was nothing left to wait for |
| `1` | There was an uncaught error or an unhandled rejection. This includes an error in an [event listener](guides/migrating-from-txiki.md#events), and one in a Worker without an `error` listener. After an error in a callback, such as that of a timer, the program goes on if an `error` listener calls `preventDefault()` |
| `13` | A top-level `await` was still waiting when there was nothing left that could settle it, so the rest of the program never ran. As in Node.js, there is also a warning on stderr. In a Worker, there is only the warning |

They are the same for `neko eval`, `neko serve` and [executables](#neko-compile).

### `neko eval`

Evaluate a JavaScript expression passed on the command line:

```bash
neko eval "console.log(1 + 1)"
```

As in Node.js, `-e` does the same:

```bash
neko -e "console.log(1 + 1)"
```

### `neko serve`

Serve an HTTP (or HTTPS) application from a module that default-exports a `fetch` handler:

```bash
neko serve app.js
```

See the [Serving HTTP](guides/serve.md) guide for the module shape, WebSocket support, and TLS options.

### `neko test`

Run every `test-*.js` file in a directory (defaults to the current directory). Each test runs as a separate `neko run` subprocess.

```bash
neko test tests/
```

The test runner is tuned with environment variables:

| Variable | Description |
|----------|-------------|
| `VERBOSE_TESTS` | When set, print verbose output |
| `NEKO_TEST_TIMEOUT` | Per-test timeout in milliseconds (default `30000`). It includes the time until all processes that the test started have closed its output |
| `NEKO_TEST_CONCURRENCY` | Number of tests to run in parallel, at least 1 (default: `navigator.hardwareConcurrency`) |

The exit code is 0 if all tests passed, and 1 if any test failed or a variable has an invalid value.

### `neko bundle`

Bundle a JavaScript/TypeScript file (and its imports) into a single file using esbuild.

```bash
neko bundle app.js bundle.js
```

See the [Code Bundling](guides/code-bundling.md) guide for options and details.

### `neko compile`

Compile a single JavaScript file into a self-contained standalone executable.

```bash
neko compile bundle.js
```

See the [Standalone Executables](guides/standalone-executables.md) guide.

### `neko app`

Manage [TPK app packages](guides/app-packages.md) — multi-file applications packaged into a `.tpk` archive or a standalone executable.

```bash
neko app init      # scaffold a new app
neko app pack      # package into a .tpk file
neko app compile   # compile into a standalone executable
```

## The REPL

Running `neko` with no subcommand on a TTY starts an interactive read-eval-print loop with syntax-highlighted output and persistent command history.

```bash
neko
```

A command that isn't finished continues on the next line. `Ctrl-C` cancels it, and quits when pressed twice with nothing typed. `Ctrl-D` on an empty line quits, too.

An error in a callback, such as that of a timer, is printed above what you are typing, and the session goes on. The same goes for a promise that rejects when nothing handles it.

Lines starting with `.` are directives rather than JavaScript:

| Directive | Description |
|-----------|-------------|
| `.help` | Print the directive list |
| `.time` | Toggle display of evaluation timing |
| `.strict` | Toggle strict-mode evaluation |
| `.depth N` | Set the object inspection depth (default `2`) |
| `.hidden` | Toggle display of non-enumerable properties |
| `.color` | Toggle colored output |
| `.dark` | Select the dark color theme |
| `.light` | Select the light color theme |
| `.clear` | Clear the terminal |
| `.clear-history` | Clear the command history |
| `.load FILE` | Load and evaluate source from a file |
| `.quit` | Exit the REPL |

The toggle directives (`.time`, `.strict`, `.hidden`, `.color`) accept an optional boolean argument, e.g. `.color yes`. Command history is persisted to `$NEKO_HOME/history.db` (see [environment variables](#environment-variables)); on builds compiled without SQLite, history is silently disabled.

## Reading a script from stdin

When `neko` is run with no subcommand and stdin is **not** a TTY, it reads the entire input and evaluates it as a script. This makes `neko` convenient in pipelines:

```bash
echo "console.log('hi')" | neko
neko < script.js
```

## Running WASI modules

When the argument to `neko run` ends in `.wasm`, neko.js instantiates it as a [WASI](https://wasi.dev/) module. It can import the functions from `wasi_snapshot_preview1`, or from `wasi_unstable` as old modules do. The current directory (`.`) and the filesystem root (`/`) are pre-opened, any trailing arguments are forwarded to the module as WASI arguments, and the guest's exit code becomes the process exit code.

```bash
neko run module.wasm arg1 arg2
```

On Windows, the root is that of the drive you start neko.js from. The module can open `C:\dir\file` there as well as `/dir/file`, but no files on other drives.

For programmatic control over WASI, use the [`neko:wasi`](/docs/api/neko-wasi) module directly.

## Environment variables

| Variable | Description |
|----------|-------------|
| `NEKO_HOME` | Overrides the home/cache directory (default `~/.neko`). Stores the HTTP cookie jar (`cookies.txt`), the cached esbuild binary (`esbuild/<version>/`), the REPL history database (`history.db`), extracted app packages (`tpk_cache/<buildId>/`), and the `localStorage` database (`localStorage.db`). |
| `NEKO_CA_BUNDLE` | Path to a custom TLS CA bundle PEM file. |
| `SSL_CERT_FILE` | Fallback path to a custom TLS CA bundle PEM file. |
| `NODE_EXTRA_CA_CERTS` | Path to a PEM file with certificates to trust in addition to the CA bundle. |
| `DENO_CERT` | Same as `NODE_EXTRA_CA_CERTS`. When both are set, both files are used. |
| `NODE_USE_SYSTEM_CA` | `0` stops neko.js from trusting the CAs installed in macOS or Windows, which it does by default. |

[CA certificates](#ca-certificates) explains how these work together.

`fetch()` upgrades to HTTP/3 automatically when an origin advertises it via an
`Alt-Svc` response header. The upgrade is transparent: a warm HTTP/1.1 or HTTP/2
connection keeps being reused, and HTTP/3 is tried on the next fresh connection
to that origin. If the QUIC path does not answer (for example a network that
silently drops UDP), the request falls back to HTTP/1.1 or HTTP/2 on its own.

Outbound HTTP requests also honor the standard proxy environment variables — see the [HTTP Proxy Support](guides/http-proxy.md) guide.

## CA certificates

By default, neko.js trusts:

- the Mozilla CA bundle, which is embedded in it
- on macOS and Windows, the CAs that a user or an administrator installed in the system, such as the private CA of a company
- on Windows, a few root certificates of Microsoft that come with it, which some of Microsoft's own servers need, such as those of Windows Update

Whoever can install a CA in the system can therefore decrypt the HTTPS traffic of your program, as with a browser. Set `NODE_USE_SYSTEM_CA=0` to trust the embedded bundle only. Node.js has the same variable, but reads the system's CAs only when it is `1`.

To trust **only** the certificates in a PEM file, use `--tls-ca`, `NEKO_CA_BUNDLE` or `SSL_CERT_FILE`. The first of these that is set replaces everything above. If the file cannot be read, or a certificate in it fails to parse, neko.js prints a warning and trusts the default certificates.

To trust a private CA **as well**, set `NODE_EXTRA_CA_CERTS`. It adds to any of the above. A certificate in it that fails to parse is skipped with a warning.

On Linux, neko.js does not read the system's CAs. Set `SSL_CERT_FILE` to the file your distribution keeps them in, for example `/etc/ssl/certs/ca-certificates.crt` on Debian and Ubuntu.

### When a CA in the system is not used

neko.js reads the system's CAs once, when it first needs them. It leaves these out, without a warning:

- CAs that the system does not trust for TLS servers. On macOS, this includes certificates in the keychain that nobody marked as trusted.
- Intermediate certificates, unless macOS is set to trust them as a root.
- CAs with name constraints, which limit a CA to some domains. neko.js cannot enforce them.
- Certificates that neko.js cannot parse.

If a server is refused although its CA is installed, export the CA to a PEM file and set `NODE_EXTRA_CA_CERTS` to its path. neko.js then trusts the CA, or warns that it cannot parse it. A CA with name constraints that you add this way is trusted for every domain.
