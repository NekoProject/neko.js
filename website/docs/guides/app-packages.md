---
sidebar_position: 3
title: App Packages (TPK)
---

# App Packages (TPK)

:::warning[Experimental]
The TPK format and `neko app` commands are experimental. The format, CLI, and behavior may change in future releases.
:::

TPK is a simple packaging format for neko.js applications. It lets you bundle a multi-file app into a single `.tpk` archive or compile it into a standalone executable — without needing a separate bundling step.

Unlike [`neko compile`](standalone-executables.md), which embeds a single pre-compiled JavaScript file as bytecode, `neko app compile` packages your entire source tree (multiple files, ES module imports, assets) as a ZIP archive appended to the runtime binary. The app is extracted to a cache directory on first run and reused for subsequent launches.

## Quick start

```bash
# Scaffold a new app
neko app init

# Run it directly during development
neko run app/src/main.js

# Package as a standalone executable
neko app compile myapp
./myapp
```

## App structure

A TPK app lives in an `app/` directory:

```
app/
    app.json          # manifest
    src/
        main.js       # entry point
        ...           # other source files
```

### Manifest (`app.json`)

The manifest describes the app and is updated automatically at build time:

```json
{
    "version": 0,
    "build": {},
    "main": "src/main.js"
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `version` | Yes | Schema version. Must be `0`. |
| `build` | No | Populated automatically by `pack` / `compile`. |
| `build.id` | — | UUIDv4, regenerated on every build. |
| `build.timestamp` | — | ISO 8601 UTC timestamp of the build. |
| `main` | No | Entry point relative to the app root. Defaults to `src/main.js`. |
| `imports` | No | [Import map](modules.md#import-maps) mappings for bare specifiers. |
| `scopes` | No | [Import map](modules.md#import-maps) scoped overrides. |

## CLI commands

### `neko app init`

Creates a template app in the current directory:

```bash
neko app init
```

This generates:

- `app/app.json` — manifest with an empty `build` section
- `app/src/main.js` — hello-world entry point

Errors if the `app/` directory already exists.

### `neko app pack [outfile]`

Packages the app into a `.tpk` file (a standard ZIP archive):

```bash
neko app pack              # writes <build-id>.tpk
neko app pack myapp.tpk    # writes myapp.tpk
```

`pack` and `compile` fail if the entry point is not a file in `app/`.

A fresh `build.id` and `build.timestamp` are generated on every invocation and written into the `app.json` inside the archive.

### `neko app compile [outfile]`

Compiles the app into a standalone executable:

```bash
neko app compile              # in ~/hello: writes ./hello (hello.exe on Windows)
neko app compile myapp        # writes ./myapp
```

Without a name, the executable is called like the current directory. If that is `app`, pass a name: on Linux and macOS the `app/` directory is in the way. You also need one if a file with that name exists that is not an executable made by neko.js.

The resulting binary is fully self-contained — it includes the neko.js runtime and the packaged app. No installation is needed to run it.

## How it works

### Packaging

`neko app pack` collects every file under `app/`, generates a fresh build ID and timestamp, updates the in-memory manifest, and creates a ZIP archive containing:

```
app.json
src/
    main.js
    ...
```

### Compiling

`neko app compile` performs the same packaging step and then appends the result to a copy of the `neko` binary with a trailer:

```
[Original neko executable]
[Build UUID — 32 bytes, ASCII]
[SHA-256 of ZIP data — 32 bytes]
[ZIP data — N bytes]
[ZIP data size — 8 bytes, little-endian]
[Magic — 4 bytes: "TPK\0"]
```

### Running a compiled executable

On startup, the runtime detects the TPK trailer by reading the last 4 bytes of its own binary. If it finds the `TPK\0` magic, it:

1. Reads the ZIP size, UUID, SHA-256 hash, and ZIP data from the trailer.
2. Verifies the SHA-256 hash to ensure integrity.
3. Checks for a cached extraction in the neko.js home directory (`{NEKO_HOME}/tpk_cache/{buildId}/`, `~/.neko` by default).
4. If no cache exists, extracts the ZIP to a temporary directory and atomically renames it into place.
5. Checks that `app.json` and the entry point are regular files, and validates the manifest (`version` and `build.id`). If the cache is damaged, the app fails with an error that names the cache directory to remove.
6. Runs the entry point specified by `main`.

Since the build ID is a fresh UUID on every build, each build gets its own cache directory. Old cache directories are not removed automatically; delete them from `{NEKO_HOME}/tpk_cache/` when they are no longer needed.

## TPK vs `neko compile`

| | `neko compile` | `neko app compile` |
|---|---|---|
| Input | Single `.js` file | Multi-file `app/` directory |
| Format | QuickJS bytecode | ZIP archive (source files) |
| Bundling needed? | Yes (use `neko bundle` first) | No |
| Multiple files? | No | Yes (preserves directory structure) |
| Integrity check | No | SHA-256 |

Use `neko compile` when you have a single bundled JavaScript file. Use `neko app compile` when you want to package a multi-file application without a separate bundling step.

## Example: multi-file app

```bash
neko app init
```

Edit `app/src/main.js`:

```javascript
import { greet } from './lib/greet.js';

greet('world');
```

Create `app/src/lib/greet.js`:

```javascript
export function greet(name) {
    console.log(`Hello, ${name}!`);
}
```

Build and run:

```bash
neko app compile hello
./hello
# Hello, world!
```
