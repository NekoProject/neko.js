# neko.js — A nimble JavaScript runtime

*neko.js* is a small and powerful JavaScript runtime. It targets state-of-the-art ECMAScript
and aims to be [WinterTC] compliant.

It is a fork of [txiki.js], and programs written for txiki.js run unmodified. See
[Migrating from txiki.js](website/docs/guides/migrating-from-txiki.md) for what was renamed.

It's built on the shoulders of giants: it uses [QuickJS-ng] as its JavaScript engine and [libuv] as the platform layer.

## Quick start

```bash
# Get the code
git clone --recursive https://github.com/NekoProject/neko.js --shallow-submodules && cd neko.js
# Compile it!
make
# Run the REPL
./build/neko
```

See [Building](website/docs/building.md) for detailed instructions including Windows support.

## Features

- Web Platform APIs: `fetch`, `WebSocket`, `Console`, `setTimeout`, `Crypto`, Web Workers, and more
- TCP, UDP, and Unix sockets
- HTTP server with WebSocket support
- File I/O, child processes, signal handling
- Standard library: `neko:sqlite`, `neko:ffi`, `neko:path`, `neko:hashing`, and more
- Standalone executables via `neko compile`

## Documentation

The documentation lives in [`website/docs/`](website/docs/). Start with
[Getting Started](website/docs/getting-started.md) or the [CLI Reference](website/docs/cli.md).

## Supported platforms

* GNU/Linux
* macOS
* Windows
* Other Unixes (please test!)

## Credits

neko.js builds on the work of [saghul](https://github.com/saghul) and the
[txiki.js contributors](https://github.com/saghul/txiki.js/graphs/contributors). Thank you!

[QuickJS-ng]: https://github.com/quickjs-ng/quickjs
[libuv]: https://libuv.org/
[txiki.js]: https://github.com/saghul/txiki.js
[WinterTC]: https://wintertc.org/
