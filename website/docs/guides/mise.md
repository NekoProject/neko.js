---
sidebar_position: 0
title: Using with mise
---

# Using neko.js with mise

[mise](https://mise.jdx.dev/) (mise-en-place) is a polyglot tool-version manager. Use it to
pin a specific neko.js version per project and put `neko` on your `PATH` — no system-wide
install, reproducible across machines and CI.

:::note
neko.js has no release yet, so the commands on this page only work once the first one is
published. Until then, [build from source](../building.md).

neko.js isn't in the mise registry either, so you install it straight from GitHub Releases via
mise's `github` backend. Releases ship binaries for **Linux**, **macOS** and **Windows** (arm64 /
x86_64); on other Unixes, build from source. On Linux, mise picks the `-gnu` binary if your
distribution uses glibc, and the static one otherwise.
:::

## Prerequisites

Install mise — see the [mise installation docs](https://mise.jdx.dev/installing-mise.html) —
then verify:

```bash
mise --version
```

## Add neko.js to a project

From your project root:

```bash
mise use "github:NekoProject/neko.js[exe=neko]"
```

This installs the latest release and writes a `mise.toml`:

```toml
[tools]
"github:NekoProject/neko.js" = { version = "latest", exe = "neko" }
```

- `github:NekoProject/neko.js` — fetch the binary from the project's GitHub Releases.
- `exe = "neko"` — the release archive ships a `neko` binary; this tells mise which executable
  to expose.

Commit `mise.toml` so everyone on the project gets the same runtime.

## Pin a version

Reproducible builds want an exact version instead of `latest`:

```bash
mise use "github:NekoProject/neko.js[exe=neko]@26.11.0"
```

List the available versions:

```bash
mise ls-remote "github:NekoProject/neko.js"
```

Upgrade later with `mise upgrade` (respects your version spec) or by editing `mise.toml`.

## Run neko

Run through mise:

```bash
mise exec -- neko run app.js
mise exec -- neko --version
```

Or [activate mise in your shell](https://mise.jdx.dev/getting-started.html#activate-mise) 
so `neko` is on your `PATH` automatically inside the project directory:

```bash
neko run app.js
```

## Define project tasks

mise doubles as a task runner, handy for wiring scripts to the pinned runtime:

```toml
[tools]
"github:NekoProject/neko.js" = { version = "26.11.0", exe = "neko" }

[tasks.start]
run = "neko run src/main.js"

[tasks.test]
run = "neko test tests/"
description = "Run the test suite"
```

run task in terminal:

```bash
mise run start # or: mise start
mise run test  # or: mise test
mise run       # interactive TUI
```

## CI

Install the pinned tools with one command, then run as usual:

```bash
mise install
mise exec -- neko run app.js
```

Or use the official [mise GitHub Action](https://github.com/jdx/mise-action), which reads
`mise.toml` and puts `neko` on the `PATH`:

```yaml
- uses: jdx/mise-action@v2
- run: neko run app.js
```
