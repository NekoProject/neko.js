# API Reference

neko.js provides a comprehensive set of APIs for building applications. The global `neko` namespace contains core functionality, while additional features are available as importable standard library modules.

## Global APIs

The `neko` global object provides the following groups of APIs:

- **Filesystem** — File I/O, directory operations, path manipulation, and file watching.
- **Networking** — TCP, UDP, and Unix pipe sockets for building network applications.
- **HTTP Server** — High-performance HTTP server with WebSocket support via `neko.serve()`.
- **Process** — Spawn child processes, handle signals, and manage the current process.
- **System** — Environment variables, OS information, and runtime metadata.
- **Engine** — Low-level access to the JavaScript engine: bytecode compilation, serialization, 
garbage collection, and build-time feature flags (`neko.engine.features`).
- **Utilities** — Console helpers and interactive prompts.

## Standard Library

Additional functionality is available as ES modules that can be imported using the `neko:` scheme:

| Module | Description |
|--------|-------------|
| [`neko:assert`](api/neko-assert.md) | Assertion functions for testing |
| [`neko:ffi`](api/neko-ffi.md) | Foreign Function Interface for calling native libraries |
| [`neko:getopts`](api/neko-getopts.md) | Command-line argument parsing |
| [`neko:hashing`](api/neko-hashing.md) | Cryptographic hash functions |
| [`neko:ipaddr`](api/neko-ipaddr.md) | IP address parsing and manipulation |
| [`neko:path`](api/neko-path.md) | File path utilities (POSIX and Windows) |
| [`neko:posix-socket`](api/neko-posix-socket.md) | Low-level POSIX socket API |
| [`neko:readline`](api/neko-readline.md) | Interactive line editing and ANSI colors |
| [`neko:sqlite`](api/neko-sqlite.md) | SQLite3 database |
| [`neko:utils`](api/neko-utils.md) | Utility functions for formatting and inspecting values |
| [`neko:uuid`](api/neko-uuid.md) | UUID generation and validation |
| [`neko:wasi`](api/neko-wasi.md) | WebAssembly System Interface |

> **Note:** `neko:wasi` and the `WebAssembly` global require `BUILD_WITH_WASM=ON` (the
> default). On a build with WebAssembly disabled, importing `neko:wasi` throws a
> module-not-found error; check `neko.engine.features.wasm` to detect availability.

In addition, neko.js supports many [Web Platform APIs](/docs/features/web-platform-apis) such as `fetch`, `WebSocket`, `setTimeout`, `TextEncoder`, and more.
