# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

neko.js is a fork of [txiki.js](https://github.com/saghul/txiki.js), a small JavaScript runtime built on QuickJS-ng (JS engine), libuv (platform I/O), and libwebsockets (HTTP/WebSocket). It targets WinterTC compliance and provides Web Platform APIs, plus a `neko:*` standard library and standalone executables (`neko compile`). Supported platforms are Linux, macOS and Windows; CI also builds for Alpine (musl) and Android.

A `(#1234)` in a commit subject is an upstream pull request. This project's own issues are written `NJS-N`.

## Naming

neko.js keeps the upstream names internally so that txiki.js changes still merge.

| Where | Name |
|---|---|
| Anything a user sees: binary, `website/`, `types/`, `examples/`, `README.md`, CLI messages, User-Agent | `neko`, `neko.js`, `neko:*`, `NEKO_*` |
| C symbols, CMake targets, file names, `src/js/`, code comments, license headers | `tjs`, `TJS_*`, txiki.js |
| Existing tests | `tjs`: they are the compatibility suite for the alias. Tests for neko.js-only behavior use `neko` |

`neko` and `tjs` are the same global object. The module normalizer (`modules.c`) maps `neko:x` to the
builtin `tjs:x`, so both specifiers load one instance. Each `NEKO_*` variable falls back to its `TJS_*` name.

After merging upstream, rename what it added to the user-facing files, run `make js`, and check:

    git grep -nPi 'txiki|\btjs\b' -- website types examples README.md

## Issues and Delivery

Issues live in the todou project `nekojs`. The repository is not bound to it, so pass `-p nekojs` to every `todou` command.

Label an issue with each area it touches:

| Label | Covers |
|---|---|
| `area:runtime` | C core in `src/`: runtime lifecycle, module loader, workers, WebAssembly, Web Crypto and the `mod_*.c` modules outside `area:net` |
| `area:net` | HTTP, WebSocket, TLS, DNS and sockets: the C code and the JS built on it (`fetch`, `neko.serve`, Direct Sockets) |
| `area:js` | The rest of `src/js/`: polyfills, the `neko` global and the `neko:*` standard library |
| `area:cli` | `neko` options and subcommands, the test runner and the REPL (`src/cli.c`, `src/js/run-main/`, `src/js/run-repl/`) |
| `area:docs` | `website/`, `types/`, `README.md` and `AGENTS.md` |
| `area:build` | CMake, Makefile, Nix, Docker, CI, `deps/` and `patches/` |

An issue counts as Shipped once its change is merged into `master` and pushed to `origin`. Every push to `master` also publishes a snapshot of the types package to npm, `<next patch>-master.<commit time>.g<commit>` under the `master` dist-tag (`deploy-types.yml`), and builds the executables for every platform with that same version, which stay on the workflow run as artifacts (`release.yml`).

Releases are separate, and the user decides when to make one. Run `scripts/version.sh set YY.MM.MICRO`, which edits `CMakeLists.txt`, merge that, then push a `vYY.MM.MICRO` tag on it. The tag triggers `release.yml` (a GitHub release with the executables) and `deploy-types.yml` (npm types package, under `latest`). Both fail if the tag and `CMakeLists.txt` disagree. `deploy-docs.yml` (website) only runs when started by hand.

CI runs on pull requests only, so a branch merged directly into `master` is never checked by it. Before handing over a branch, run `make lint`, `make format`, `make js` and `make test`, and commit whatever `make format` and `make js` changed. After changing `types/`, also run `make test-types`.

To run the tests on every released platform before that, push the branch to `ci/<name>` on `origin`. `release.yml` then builds the executables and runs the smoke test and the whole suite (`scripts/ci-test.sh`) on each. A failed test only becomes an annotation and leaves the job green, so check them: `gh api repos/NekoProject/neko.js/check-runs/<job id>/annotations`. Delete the remote branch afterwards.

## Build Commands

A new clone or worktree needs its submodules first: `git submodule update --init --recursive --depth 1`.

```bash
make                # Build (Release). Output: build/neko
make debug          # Build (Debug)
make js             # Rebuild JS bundles only (after editing src/js/)
make test           # Run all tests
make test-advanced  # Run advanced/integration tests (runs pnpm install in tests/advanced/)
make test-types     # Type-check types/ and its tests
make format         # Run clang-format on C sources
make lint           # Run ESLint on JS sources
```

JS dependencies are managed with pnpm (version pinned in `packageManager` in `package.json`). Run `pnpm install` at the repo root before `make js`, `make lint`, `make test-types` or building the docs. It installs the root and `website/` packages from the single `pnpm-lock.yaml`. `tests/advanced/` is a standalone, unlocked project.

After modifying files in `src/js/`, run `make js && make` to rebuild, and commit the regenerated `src/bundles/c/` (see [JS Bundle Pipeline](#js-bundle-pipeline)).

After modifying C files, just run `make`.

### Build Options

Options are read when CMake configures, and `make` only configures when `build/` has no CMake cache. The cache keeps them for later builds, so the variables are only needed the first time. To change an option (including `make debug`), run `make distclean` first or configure a separate directory with `cmake -B build-<name>`.

```bash
BUILDTYPE=Debug make          # Debug build
MIMALLOC=OFF make             # Disable mimalloc (required for ASAN)
BUILD_WITH_ASAN=ON MIMALLOC=OFF make  # Enable AddressSanitizer (must disable mimalloc)
BUILD_WITH_UBSAN=ON make      # Enable UndefinedBehaviorSanitizer (Linux/macOS only)
BUILD_WITH_GC_STRESS=ON make  # Force a full GC before every JS allocation (GC stress)
BUILD_WITH_WASM=OFF make      # Disable WebAssembly / WAMR (drops the WebAssembly global and neko:wasi)
BUILD_WITH_FFI=OFF make       # Disable libffi (drops the neko:ffi module)
BUILD_WITH_SQLITE=OFF make    # Disable SQLite (drops the neko:sqlite module; localStorage falls back to in-memory)
```

#### Size-optimized builds

These flags shrink the binary. Choose either `BUILD_WITH_SMALL_COLD_CODE` or `MinSizeRel`; all others can be
combined freely.

```bash
BUILD_WITH_STRIP=ON make            # Strip the symbol table from the binary after linking
BUILD_WITH_LTO=ON make              # Enable link-time optimization (slower link, usually faster, not always smaller)
BUILD_WITH_GC_SECTIONS=ON make      # Per-function/data sections + linker dead-code stripping
BUILD_WITH_SMALL_COLD_CODE=ON make  # -Os for SQLite, the networking libraries and most of src/ (with Release)
BUILDTYPE=MinSizeRel make           # Optimize for size instead of speed (-Os)
```

`BUILD_WITH_STRIP` runs `${CMAKE_STRIP}` as a post-build step (skipped when `CMAKE_STRIP` is
unset, e.g. MSVC). `BUILD_WITH_LTO` falls back to a warning if the toolchain can't do IPO.
`BUILD_WITH_GC_SECTIONS` maps to `-Wl,--gc-sections` (GNU/lld), `-Wl,-dead_strip` (Apple), or
`/OPT:REF /OPT:ICF` (MSVC). `BUILDTYPE=MinSizeRel` is a standard CMake build type (no extra flag).
`BUILD_WITH_SMALL_COLD_CODE` is what we release: JS runs as fast as without it, parsing URLs is about 6%
slower and SQLite about 2%. With `MinSizeRel` it would only set two files back to `-O3`. Configuring fails
with it on MSVC.

ASAN and mimalloc are mutually exclusive. UBSAN is not supported on MSVC.

### Sanitizer Builds

**ASAN** (AddressSanitizer): Detects memory errors (use-after-free, buffer overflow, etc.).
```bash
cmake -B build-asan -DCMAKE_BUILD_TYPE=RelWithDebInfo -DBUILD_WITH_ASAN=ON -DBUILD_WITH_MIMALLOC=OFF
cmake --build build-asan
./build-asan/neko test tests/
```

**UBSAN** (UndefinedBehaviorSanitizer): Detects undefined behavior (misaligned access, integer overflow, etc.).
```bash
cmake -B build-ubsan -DCMAKE_BUILD_TYPE=RelWithDebInfo -DBUILD_WITH_UBSAN=ON
cmake --build build-ubsan
UBSAN_OPTIONS="halt_on_error=1:suppressions=$(pwd)/ubsan.supp" ./build-ubsan/neko test tests/
```

UBSAN requires a suppressions file (`ubsan.supp`) for known issues in vendored dependencies (WAMR alignment). Fix UBSan issues in our own code (`src/`) rather than adding suppression rules.

### GC Stress Testing

`BUILD_WITH_GC_STRESS=ON` defines QuickJS's `FORCE_GC_AT_MALLOC`, which runs a full garbage collection before *every* JS object allocation. This surfaces GC bugs — objects that are collected while still referenced (missing GC roots / mark hooks). Such premature frees usually only manifest as use-after-free, so combine it with ASAN to actually catch them:
```bash
cmake -B build-gcstress -DCMAKE_BUILD_TYPE=RelWithDebInfo -DBUILD_WITH_GC_STRESS=ON -DBUILD_WITH_ASAN=ON -DBUILD_WITH_MIMALLOC=OFF
cmake --build build-gcstress
TJS_GC_STRESS=1 ./build-gcstress/neko test tests/
```

Set `TJS_GC_STRESS=1` when running the test suite against a GC-stress build: a full GC before every allocation starves the event loop, so a handful of timing-sensitive tests (e.g. `test-performance`) skip themselves when that variable is set rather than failing on wall-clock assertions. The first `neko bundle` call (esbuild download) is implemented in JS and is pathologically slow under GC stress, so the CI job warms the shared `~/.neko` esbuild cache with a normal build first.

GC stress is orthogonal to the allocator and the sanitizers; it just changes the GC trigger threshold. It makes execution drastically slower (a full GC per allocation), so the CI job runs it on Linux only.

### Nix

```bash
nix develop ./.nix            # Devshell with everything the commands above need (direnv loads it too)
nix build                     # Package from the root flake. Output: result/bin/neko
nix build .#nekojs-cross      # Every released platform, cross-compiled. Output: result/neko-<platform>
nix build .#nekojs-macos-arm64  # One of them. Output: result/bin/neko
scripts/sync-nix-deps.sh      # Run after bumping a deps/ submodule, then commit flake.nix and flake.lock
scripts/smoke-test.sh result/bin/neko  # Quick check of an executable built on another machine
```

The devshell (`.nix/`) and the package (repo root) are separate flakes with separate locks, on
purpose: update each with its own `nix flake update nixpkgs --flake <dir>`.

The packages compile the committed `src/bundles/c/`, so run `make js` before `nix build` after
editing `src/js/`. Flakes only see files git tracks; `git add` new ones first.

`cross/default.nix` cross-compiles with zig, whose headers and libraries replace each platform's SDK.
`cross/macos/` and `cross/windows/` declare the few things neko.js and its dependencies use that zig
does not ship. When one of them starts using another function of an Apple framework, the macOS build
fails to compile or link: add the function to the header and to the `.tbd` there.

Linux comes in two variants. `neko-linux-<arch>` is static (musl) and runs on every distribution, but
has no `neko:ffi`, because a static executable cannot load libraries. `neko-linux-<arch>-gnu` has it and
needs glibc.

`release.yml` publishes what `cross/default.nix` builds: one job per target on Linux, then
`scripts/smoke-test.sh` and `scripts/ci-test.sh` on a machine of the target's own platform. It lists the
targets again, so add a new one there too. The libraries that the tests load come from the `testlibs`
output of the same packages (`nix build .#nekojs-macos-arm64^testlibs`).

## Running Tests

```bash
./build/neko test tests/                    # All tests
./build/neko run tests/test-something.js    # Single test file (use "run", not "test")
VERBOSE_TESTS=1 ./build/neko test tests/    # Verbose output
```

Test files must be named `test-*.js` and live in `tests/`. They use `tjs:assert` or `neko:assert` for assertions (see [Naming](#naming)).

**One test, one file.** Each test file should cover a single feature or behavior. Prefer
splitting distinct behaviors into separate `test-*.js` files (e.g. `test-fetch-h2-post-body.js`,
`test-fetch-h2-empty-body.js`) over accumulating many unrelated cases in one file — a focused
file is easier to run in isolation (`neko run tests/test-foo.js`) and makes a failure point
directly at the behavior that broke.

Interactive behavior is tested on a real terminal with `tests/helpers/terminal.js`. It needs `python3`;
without it, and on Windows, these tests do nothing.

`test-tls-system-ca*.js` need CAs installed in macOS or Windows, which `scripts/ci-system-ca.sh` only does
on GitHub Actions, so locally they do nothing. After changing `src/system-ca.c` or what is trusted by
default, run them by pushing to `ci/<name>`. Check that the step "Install CAs in the system" succeeded:
without it, they do nothing there either and still pass.

### Feature-gated tests

When a test file requires a feature that can be compiled out (e.g. `BUILD_WITH_WASM=OFF`),
add its filename or glob to the matching feature key in `tests/feature-skip.json`. The test
runner reads this file and skips matched tests on builds where the feature is absent
(detected via `neko.engine.features`). Only `*` wildcards at a single position are supported
(no `**`, no `?`).

## Architecture

### Two-Layer Design: C modules + JS polyfills

**C layer** (`src/`): Native modules (`mod_*.c`) expose low-level APIs to JS via QuickJS bindings. Key files:
- `vm.c` / `private.h` — TJSRuntime lifecycle (QuickJS runtime + libuv loop); `tjs__bootstrap_core` registers all native modules
- `modules.c` — ES module resolution and loading (`neko:*` and `tjs:*`, files, HTTP imports, import attributes)
- `builtins.c` — Table of the `tjs:*` standard library modules, embedded as bytecode
- `cli.c` — Entry point; arguments are parsed in `src/js/run-main/index.js`
- `mod_*.c` — Native module implementations (fs, os, process, dns, udp, tls, sqlite3, ffi, etc.)
- `httpclient.c` / `httpserver.c` / `ws.c` — HTTP and WebSocket via libwebsockets
- `lws-evlib.c` — Runs libwebsockets on the runtime's libuv loop; its header comment documents the liveness and close rules
- `webcrypto.c` — Web Crypto API
- `wasm.c` — WebAssembly via WAMR

**JS layer** (`src/js/`): Builds on C APIs to implement Web Platform interfaces.
- `polyfills/` — Browser API polyfills (EventTarget, fetch, WebSocket, console, crypto, etc.). **Import order in `index.js` matters** — dependencies before dependents. A bare `setTimeout()` in this bundle is not the global one: see `internal-timers.js`.
- `core/` — Initializes the global object, `neko` and its alias `tjs`
- `stdlib/` — Standard library modules importable as `neko:modulename` (path, sqlite, ffi, hashing, etc.)
- `internal/` — Modules shared between the bundles
- `run-main/` — CLI argument parsing and subcommands (test runner, bundler, compiler)
- `run-repl/` — REPL implementation
- `worker/` — Web Worker bootstrap

### Runtime Startup and Workers

`TJS_NewRuntimeInternal` (`vm.c`) collects every native module's functions into one object, `tjs:internal/core`, then evaluates the `polyfills` bundle and the `core` bundle, which creates the frozen `neko` global and its `tjs` alias. The main runtime continues with `run-main`; a Worker continues with `worker-bootstrap` and then its script. Only `tjs:` modules can import `tjs:internal/*`, so tests cannot reach it.

Each Worker is a full `TJSRuntime` on its own thread, with its own JS heap, libuv loop and lws context. Keep mutable state in `TJSRuntime`. Process-wide library setup goes in `tjs__global_init`, which runs once. A CLI setting that Workers should inherit has to be copied in `worker_entry` (`worker.c`).

In libuv and lws callbacks, call JS event handlers through `tjs_call_handler`, which reports exceptions, drains microtasks and checks for unhandled rejections. A callback that settles a promise without calling a handler ends with `tjs__execute_jobs`, which does the last two. As in Node.js, no JS runs once the runtime has stopped (an uncaught error, `terminate()`, `self.close()`, `neko.exit()` in a Worker, teardown), so both do nothing then. Native operations still complete, and their callbacks must release what they own without relying on JS. A native handle with an operation in flight keeps its JS wrapper alive with a `TJSHandlePin` (`private.h`), which also defines how the handle is detached at teardown. A native function that JS calls, such as `HttpClient.abort()`, may call a handler before it returns. Microtasks and unhandled rejections then wait until the outermost callback is done, as in Node.js.

In `src/js/`, those event handlers dispatch their events with `fireEvent()` (`polyfills/event-target.js`), which runs the microtasks after each listener. A method that the program calls uses `dispatchEvent()`: no microtask may run before it returns.

### Adding Modules

- **Native module:** add the source to `CMakeLists.txt`, declare its init function in `private.h` and call it from `tjs__bootstrap_core`.
- **Standard library module:** `make js` picks up `src/js/stdlib/<name>.js` by itself, but `builtins.c` must include the generated C file and list the module.
- **Types:** the website's API reference is generated from `types/src/`, so a public API change needs its `.d.ts` updated. New files are referenced from `types/src/index.d.ts`, and a new standard library module also needs its `tjs:*` declaration in `types/src/tjs-modules.d.ts`. The type tests are in `types/tests/`, one file per feature; mark each line that must be rejected with `// @ts-expect-error`. The guides are in `website/docs/`.

### JS Bundle Pipeline

JS source → esbuild bundle → tjsc (QuickJS bytecode compiler) → C byte arrays → compiled into binary.

The Makefile `js` target runs this pipeline. The esbuild output in `src/bundles/js/` is git-ignored. The C files in `src/bundles/c/` are committed, so a build needs neither Node nor pnpm. CI's codegen job runs `make js` and fails if they differ from the commit.

Bumping `deps/quickjs` or a bundled npm package also changes the C files. Make does not track npm packages, so delete `src/bundles/js/` before running `make js` after bumping one.

### Dependencies (deps/)

- Git submodules: quickjs, libuv, mimalloc, libwebsockets, mbedtls, wamr.
- Sources committed directly: ada, miniz, sqlite3, tweetnacl.
  `deps/miniz` has changes of ours (`git log deps/miniz`) that a newer version must get again: upstream
  accepts damaged data that zlib refuses.

CMake applies `patches/<name>-*.patch` to libuv, mbedtls, mimalloc, quickjs and wamr when it configures, so modified files in these submodules are expected. To change their code, add or edit a patch. After editing a patch that was already applied, reset the submodule with `git -C deps/<name> checkout .` and configure again.

`deps/libwebsockets` is a fork, [orz-forks/libwebsockets](https://github.com/orz-forks/libwebsockets). The branch `neko/v5.1-stable` is upstream's `v5.1-stable` at `ded49e2f` plus our changes, one commit each:

- To change its code, commit to that branch and push it, then bump the submodule and run `scripts/sync-nix-deps.sh`. Leave the fork's `main` alone.
- To move to a newer upstream, rebase onto it as a new branch. Do not force-push the old one: earlier neko.js commits pin its commits.
- txiki.js still carries its changes as `patches/lws-*.patch`. When a merge from upstream adds or changes one, commit it to the branch and leave the file out.

## Code Conventions

- C code follows `.clang-format` style; run `make format` before committing
- Prefer `Promise.withResolvers()` for deferred promises
- Platform-specific C code uses `#ifdef _WIN32` / `#ifndef _WIN32` guards
- `src/js/` imports stdlib modules as `tjs:modulename` (e.g., `import assert from 'tjs:assert'`)
- Comment only what the code can't say itself. Add a comment when the *why* is
  non-obvious — an unusual approach, a subtle invariant, a workaround, a non-local
  consequence. Do **not** add comments that restate what the code plainly does; if
  reading the code tells you the same thing, the comment is noise. Delete such comments.
- Don't defend against states that can't happen. If an invariant must always hold,
  assert it with `CHECK(...)` (which aborts), not with a fallback branch that
  silently "handles" the impossible case. Fallback-for-the-impossible hides bugs;
  a `CHECK` documents the invariant and fails loudly if it is ever violated.
- In JS classes, keep internal state in real private fields (`#foo`), never in
  `_foo`-prefixed public properties. When another class in the same module needs
  access, expose a module-private accessor from a `static {}` block instead of
  widening the public API. Use a module-scoped `Symbol` key only for state that
  must hang off an object of another class (e.g. pinning an owner on a native
  object to keep it alive).
