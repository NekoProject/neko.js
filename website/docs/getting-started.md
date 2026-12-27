---
sidebar_position: 1
title: Getting Started
---

# Getting Started

**neko.js** is a small and powerful JavaScript runtime. It targets state-of-the-art ECMAScript and aims to be [WinterTC](https://wintertc.org/) compliant.

It's built on the shoulders of giants: it uses [QuickJS-ng](https://github.com/quickjs-ng/quickjs) as its JavaScript engine and [libuv](https://libuv.org/) as the platform layer.

## Installation

:::note
There is no neko.js release yet. For now, build it from source or with Nix.
:::

### Build from source

neko.js can be [built from source](building.md) on GNU/Linux, macOS, Windows, and other Unixes.

### [Nix](https://nixos.org/)

The repository is a flake that packages the `neko` binary for Linux (x86_64, aarch64) and macOS (aarch64). Build it from a clone:

```bash
git clone https://github.com/NekoProject/neko.js && cd neko.js
nix build
./result/bin/neko --version
```

### Prebuilt binaries

*Available from the first release on.* The [GitHub Releases](https://github.com/NekoProject/neko.js/releases) page will have binaries for macOS and Windows:

| Platform | Architecture |
|----------|-------------|
| macOS | arm64, x86_64 |
| Windows | x86_64 |

Download the zip for your platform, extract it, and add the `neko` binary to your `PATH`.

### [mise](https://mise.jdx.dev/) (per-project)

*Available from the first release on.* Pin a neko.js version per project and run it without a system-wide install:

```bash
mise use "github:NekoProject/neko.js[exe=neko]"
```

See [Using with mise](guides/mise.md) for details.

:::warning[Name clash with the Neko VM]
The [Neko VM](https://nekovm.org/) also installs an executable called `neko`. If you have both, the one that comes first on your `PATH` wins, and package managers may report a file conflict.
:::

## Quick start

Once `neko` is on your `PATH`, try evaluating an expression:

```bash
neko eval "console.log('hello world')"
```

Run a script with `neko run`:

```bash
echo "console.log('hello from a file')" > hello.js
neko run hello.js
```

Or start the interactive REPL by running `neko` with no arguments:

```bash
neko
```

Explore all the subcommands and options:

```bash
neko --help
```

See the [CLI Reference](cli.md) for the full list of subcommands, options, and environment variables.

> If you [built from source](building.md) instead of installing a package, invoke the binary as `./build/neko` and try the bundled scripts, e.g. `./build/neko run examples/hello_world.js`.

## Supported platforms

- GNU/Linux
- macOS
- Windows
- Other Unixes (please test!)

## What's included

neko.js comes with a rich set of features out of the box:

- [Web Platform APIs](features/web-platform-apis.md) — `fetch`, `WebSocket`, `Console`, `setTimeout`, `Crypto`, Web Workers, and more
- [Runtime Features](features/runtime-features.md) — TCP/UDP sockets, file I/O, child processes, signal handling, DNS
- [Standard Library](features/standard-library.md) — `neko:sqlite`, `neko:ffi`, `neko:path`, `neko:hashing`, and more
- [HTTP Server](/docs/api/global.neko.Function.serve) — high-performance HTTP server with WebSocket support
- [Standalone Executables](guides/standalone-executables.md) — compile your scripts into self-contained binaries

See the [API Reference](/docs/api-reference) for the full documentation.
