---
sidebar_position: 3
title: Standard Library
---

# Standard Library

neko.js ships a small standard library of modules that build on the core runtime. They are imported using the `neko:` scheme:

```js
import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';

assert.eq(path.basename('/home/user/file.txt'), 'file.txt');
```

## Modules

| Module | Description |
|--------|-------------|
| [`neko:assert`](/docs/api/neko-assert) | Assertion functions for testing |
| [`neko:ffi`](/docs/api/neko-ffi) | Foreign Function Interface for calling native libraries |
| [`neko:getopts`](/docs/api/neko-getopts) | Command-line argument parsing |
| [`neko:hashing`](/docs/api/neko-hashing) | Cryptographic hash functions ([guide](../guides/hashing.md)) |
| [`neko:ipaddr`](/docs/api/neko-ipaddr) | IP address parsing and manipulation |
| [`neko:path`](/docs/api/neko-path) | File path utilities (POSIX and Windows) |
| [`neko:posix-socket`](/docs/api/neko-posix-socket) | Low-level POSIX socket API |
| [`neko:readline`](/docs/api/neko-readline) | Interactive line editing and ANSI colors |
| [`neko:sqlite`](/docs/api/neko-sqlite) | SQLite3 database |
| [`neko:utils`](/docs/api/neko-utils) | Utility functions for formatting and inspecting values |
| [`neko:uuid`](/docs/api/neko-uuid) | UUID generation and validation |
| [`neko:wasi`](/docs/api/neko-wasi) | WebAssembly System Interface |

See the [API Reference](/docs/api-reference#standard-library) for the full per-symbol documentation.

## Build-time feature gating

A couple of modules depend on optional build features and may be absent from a custom build:

- `neko:sqlite` requires `BUILD_WITH_SQLITE` (on by default). When disabled, importing it throws and `localStorage` falls back to an in-memory store.
- `neko:wasi` (and the `WebAssembly` global) requires `BUILD_WITH_WASM` (on by default). When disabled, importing it throws a module-not-found error.
- `neko:ffi` requires `BUILD_WITH_FFI` (on by default). The static Linux executables are built without it. When disabled, importing it throws a module-not-found error.

Detect availability at runtime via [`neko.engine.features`](/docs/api/global.neko.Namespace.engine):

```js
if (neko.engine.features.sqlite) {
    const { Database } = await import('neko:sqlite');
    // ...
}
```
