---
sidebar_position: 2
title: Building
---

# Building

[CMake](https://cmake.org/) is necessary.

:::note
The neko.js build depends on a number of git submodules. If you didn't already clone the repository recursively, make sure you initialize these submodules with `git submodule update --init` before proceeding to the build.
:::

## GNU/Linux

Install dependencies (`build-essential`, `cmake`, `libffi-dev`):

```bash
# On Debian / Ubuntu
# version `>= 24.04` required
sudo apt install build-essential cmake libffi-dev
```

```bash
# Amazon Linux, al.2023
dnf install -y git gcc14 gcc14-c++ cmake libffi-devel libatomic
ln -s /usr/bin/gcc14-gcc /usr/bin/cc
ln -s /usr/bin/gcc14-c++ /usr/bin/c++
```

## macOS

Install dependencies (`cmake`):

```bash
brew install cmake
```

## Unix systems

```bash
# Get the code
git clone --recursive https://github.com/NekoProject/neko.js --shallow-submodules && cd neko.js
# Compile it!
make
# Run the REPL
./build/neko
```

## Windows

Building requires Visual Studio 2022 (or the Build Tools) and [vcpkg](https://vcpkg.io/).

### Prerequisites

1. Install [Visual Studio 2022](https://visualstudio.microsoft.com/) with the "Desktop development with C++" workload,
   or install the [Build Tools for Visual Studio 2022](https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022).

2. Install and bootstrap [vcpkg](https://vcpkg.io/en/getting-started.html):

```powershell
git clone https://github.com/microsoft/vcpkg.git
cd vcpkg
.\bootstrap-vcpkg.bat
```

3. Install the required dependencies:

```powershell
.\vcpkg install libffi
```

### Build

Run these commands from a "Developer PowerShell for VS 2022" or "x64 Native Tools Command Prompt":

```powershell
cmake -B build -DCMAKE_TOOLCHAIN_FILE=path/to/vcpkg/scripts/buildsystems/vcpkg.cmake
cmake --build build --config Release
```

The executable will be at `build\Release\neko.exe`.

### Running the tests

```powershell
.\build\Release\neko.exe test tests/
```

## Cross-compiling with Nix

On Linux or an Apple Silicon Mac, [Nix](https://nixos.org/) can build the executables for every platform at once:

```bash
nix build .#nekojs-cross
ls result/
```

| File                      | Runs on                               | `neko:ffi` |
|---------------------------|---------------------------------------|------------|
| `neko-linux-arm64`        | Any Linux distribution (static, musl) | No         |
| `neko-linux-arm64-gnu`    | Linux with glibc 2.28 or later        | Yes        |
| `neko-linux-x86_64`       | Any Linux distribution (static, musl) | No         |
| `neko-linux-x86_64-gnu`   | Linux with glibc 2.28 or later        | Yes        |
| `neko-macos-arm64`        | macOS 13 or later                     | Yes        |
| `neko-macos-x86_64`       | macOS 13 or later                     | Yes        |
| `neko-windows-arm64.exe`  | Windows 10 or later                   | Yes        |
| `neko-windows-x86_64.exe` | Windows 10 or later                   | Yes        |

On Linux, use the static executable unless you need to load shared libraries. It cannot do that, so
besides `neko:ffi`, SQLite's `loadExtension()` does not work in it either.

To build a single platform, use its name, for example `nix build .#nekojs-macos-arm64`.

## Optional features

Some subsystems are built in by default but can be disabled at build time to produce a
smaller binary.

| CMake option            | Default | Effect                          | Approx savings |
|-------------------------|---------|---------------------------------|----------------|
| `BUILD_WITH_WASM=OFF`   | ON      | Remove WebAssembly / WASI       | ~0.4 MB        |
| `BUILD_WITH_SQLITE=OFF` | ON      | Remove the `neko:sqlite` module | ~1.5 MB        |

When WebAssembly is disabled, the `WebAssembly` global is not installed and the `neko:wasi`
module is not available. When SQLite is disabled, the `neko:sqlite` module is not available
and `localStorage` falls back to a non-persistent, in-memory store (`sessionStorage` is
unaffected). The active set of feature flags is exposed to JS via `neko.engine.features`
(e.g. `neko.engine.features.wasm`, `neko.engine.features.sqlite`, `neko.engine.features.ffi`).

Unix/macOS example:

```bash
BUILD_WITH_WASM=OFF make
BUILD_WITH_SQLITE=OFF make
```

Direct CMake example (the flags can be combined):

```bash
cmake -B build-slim -DCMAKE_BUILD_TYPE=Release -DBUILD_WITH_WASM=OFF -DBUILD_WITH_SQLITE=OFF
cmake --build build-slim
```

## Size-optimized builds

These flags shrink the binary **without removing any feature** — they only change how the
code is compiled and linked. Choose either `BUILD_WITH_SMALL_COLD_CODE` or `MinSizeRel`; all others
can be combined freely.

| CMake option                    | Default | Effect                                                                               |
|---------------------------------|---------|--------------------------------------------------------------------------------------|
| `BUILD_WITH_STRIP=ON`           | OFF     | Strip the symbol table from the binary after linking                                 |
| `BUILD_WITH_LTO=ON`             | OFF     | Enable link-time optimization (usually faster code, not always smaller; slower link) |
| `BUILD_WITH_GC_SECTIONS=ON`     | OFF     | Per-function/data sections plus linker dead-code stripping                           |
| `BUILD_WITH_SMALL_COLD_CODE=ON` | OFF     | Compile SQLite, the networking libraries and most of `src/` with `-Os`               |
| `BUILDTYPE=MinSizeRel`          | —       | Standard CMake build type that optimizes for size                                    |

Notes:

- `BUILD_WITH_STRIP` runs the toolchain's `strip` as a post-build step. It is skipped where
  `CMAKE_STRIP` is unset (e.g. MSVC).
- `BUILD_WITH_LTO` falls back to a warning (not an error) if the toolchain cannot do
  interprocedural optimization. The code is usually faster, but the binary is not always smaller:
  with Clang it can even grow.
- `BUILD_WITH_GC_SECTIONS` maps to `-Wl,--gc-sections` (GNU/lld), `-Wl,-dead_strip` (Apple), or
  `/OPT:REF /OPT:ICF` (MSVC).
- `BUILD_WITH_SMALL_COLD_CODE` is meant for `Release` builds, and the released binaries use it. The
  JS engine, the WebAssembly interpreter, mimalloc and the cryptography keep their optimization
  level, so JavaScript runs as fast as without it. Parsing URLs is about 6% slower, and SQLite
  about 2%.
- Do not combine `BUILD_WITH_SMALL_COLD_CODE` with `MinSizeRel`. That already compiles everything
  with `-Os`, so the option would only set `src/text-coding.c` and `src/ed25519.c` back to `-O3` and
  make the binary larger.
- `BUILD_WITH_SMALL_COLD_CODE` needs GCC or Clang. With MSVC, configuring fails.
- `BUILDTYPE=MinSizeRel` needs no extra flag; it is a standard CMake build type. It compiles with
  `-Os` on GCC/Clang and `/O1` on MSVC.

:::warning[Performance trade-off]
`BUILDTYPE=MinSizeRel` optimizes for size (`-Os` on GCC/Clang), which favors small code over fast 
code. Compared to the default `Release` build (`-O2`), compute-heavy JavaScript can run measurably 
slower, so prefer it only when binary size matters more than throughput.
:::

Direct CMake example, with the same options as the released binaries:

```bash
cmake -B build-small -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_WITH_SMALL_COLD_CODE=ON -DBUILD_WITH_STRIP=ON -DBUILD_WITH_GC_SECTIONS=ON
cmake --build build-small
```

And one that optimizes everything for size:

```bash
cmake -B build-min -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DBUILD_WITH_STRIP=ON -DBUILD_WITH_LTO=ON -DBUILD_WITH_GC_SECTIONS=ON
cmake --build build-min
```

## Customizing the build

If you are making a custom build and are modifying any of the JS files that are part of the runtime, you'll need to regenerate the C code for them, so your changes become part of the build.

```bash
# First install the JS dependencies (requires pnpm)
pnpm install
# Now bundle the code and compile it into C source files
make js
```
