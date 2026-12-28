---
sidebar_position: 1
title: Standalone Executables
---

# Creating Standalone Executables

Creating standalone executables is possible with `neko compile`. The resulting executable will bundle the given code and the neko.js runtime. No compiler is needed.

## Basic usage

Assuming a `bundle.js` file with some JS code, the following command will create a standalone executable:

```bash
neko compile bundle.js
```

The new executable will be called `bundle` on Unix platforms and `bundle.exe` on Windows.

## Custom output name

The output name can be customized by passing a second option:

```bash
neko compile bundle.js myexe
```

A file that already has the name you pass is replaced, unless the executable is made from it. Without a name, `neko compile` only replaces an executable that it made before: if any other file is called `bundle`, it fails and asks for a name.

## Bundling your code

The `neko compile` command doesn't do any code bundling — it expects a single JavaScript file as input. If your application spans multiple files or uses TypeScript, bundle it first with `neko bundle`:

```bash
neko bundle --minify my-app/index.ts bundle.js
neko compile bundle.js
```

See the [Code Bundling](code-bundling.md) guide for more details.

## Environment and data files

An executable reads the same [environment variables](../cli.md#environment-variables) as `neko`, including the ones for [CA certificates](../cli.md#ca-certificates). On macOS and Windows, it also trusts the CAs installed in the system it runs on. It does not parse `neko` options such as `--tls-ca`: all arguments go to your program.

An executable does not create the `~/.neko` directory unless your code uses `localStorage`. Cookies are kept in memory and are gone when the program exits.

## Multi-file applications

If your application spans multiple files and you want to preserve the directory structure without bundling, consider using [App Packages (TPK)](app-packages.md) instead. TPK packages your entire source tree into the executable as a ZIP archive.
