---
sidebar_position: 13
title: Migrating from txiki.js
---

# Migrating from txiki.js

neko.js is a fork of [txiki.js](https://github.com/saghul/txiki.js). Programs written for txiki.js run unmodified, with exceptions in [SQLite](#sqlite), [timers](#timers), [top-level `await`](#top-level-await), [Workers](#workers) and [assertions](#assertions): the `tjs` global and the `tjs:*` modules still work. What changes is the name of the executable, the data directory and the User-Agent.

## What was renamed

| | txiki.js | neko.js | Does the old name work? |
|---|---|---|---|
| Executable | `tjs` | `neko` | No |
| Global object | `tjs` | `neko` | Yes, both are the same object |
| Standard library | `tjs:sqlite`, `tjs:path`, … | `neko:sqlite`, `neko:path`, … | Yes, both load the same module instance |
| Version field | `tjs.engine.versions.tjs` | `neko.engine.versions.neko` | Yes, both have the same value |
| Data directory | `~/.tjs` | `~/.neko` | No |
| Environment variables | `TJS_HOME`, `TJS_CA_BUNDLE`, `TJS_TEST_TIMEOUT`, `TJS_TEST_CONCURRENCY` | `NEKO_HOME`, `NEKO_CA_BUNDLE`, `NEKO_TEST_TIMEOUT`, `NEKO_TEST_CONCURRENCY` | Yes, when the `NEKO_*` variable is not set |
| User-Agent and `navigator.userAgentData` | `txiki.js/<version>` | `neko.js/<version>` | No |
| npm types package | `@txikijs/types` | `@neko.js/types` | No |
| Release archives | `txiki-<platform>.zip` | `neko-<platform>.zip` | No |

The types package declares both names, so TypeScript code that uses `tjs` or imports `tjs:*` still type-checks.

## Data directory

neko.js picks its data directory in this order:

1. `NEKO_HOME`
2. `TJS_HOME`
3. `~/.neko`

Data in `~/.tjs` (cookies, `localStorage`, REPL history, the esbuild cache) is not copied over.

If you already set `TJS_HOME` for txiki.js, neko.js uses that directory too. Set `NEKO_HOME` to a different one so the two runtimes don't share their data.

## CA bundle

The CA bundle comes from the first of these that is set: `--tls-ca`, `NEKO_CA_BUNDLE`, `TJS_CA_BUNDLE`, `SSL_CERT_FILE`. Otherwise neko.js uses the embedded Mozilla bundle.

## SQLite

A query that reads an integer above 2<sup>53</sup> - 1, or below the negative of that, throws a `RangeError`: a `number` can't hold it exactly, and txiki.js returns a different value without saying so. Read such values as `bigint` with the [`readBigInts`](/docs/api/neko-sqlite) option.

## Timers

As in Node.js, `setTimeout()` and `setInterval()` wait for 1 ms if the delay is above 2147483647 ms (about 25 days); txiki.js waits for the whole delay. To wait longer, set another timer when the first one fires. The shortest delay is also 1 ms, for `setTimeout(callback, 0)` too.

## Top-level await

As in Node.js, a program exits with 13 and a warning if it ends while a top-level `await` is still waiting, because the rest of it never ran. txiki.js exits with 0. If such an `await` is there on purpose, call `neko.exit()` instead.

The `load` event fires once the program has run to its end; txiki.js already fires it at the first top-level `await`, and also when the program fails.

## Workers

As in Node.js, `neko.exit()` in a Worker ends only that Worker; in txiki.js it ends the whole program. To end the program, post a message to the main script and call `neko.exit()` there.

Messages for a Worker wait while it has no `message` listener, as they do in Node.js. In txiki.js, those that arrive once the module has run, or is at its first top-level `await`, are lost.

## Assertions

`tjs:assert` is stricter than in txiki.js, so a test that passed there can fail. `equal()` and its other names, such as `deepEqual()`, compare by the rules of `deepStrictEqual()` in Node.js. They notice different contents in a `Map`, a `Set`, an `ArrayBuffer` or a `DataView`, different properties of errors and class instances, and `0` in place of `-0`.

`throws()` fails if its first argument is not a function, and if the exception doesn't have the properties of the object given as the second argument. txiki.js accepts both.

## Bundling

`neko bundle` keeps imports of both `neko:*` and `tjs:*` out of the bundle. If you [run esbuild yourself](code-bundling.md#using-esbuild-directly), exclude both, because a dependency may still use the old names:

```bash
npx esbuild index.js --bundle --outfile=bundle.js \
    '--external:neko:*' '--external:tjs:*' \
    --target=esnext --platform=neutral --format=esm --main-fields=main,module
```

## Import maps

An [import map](modules.md#import-maps) matches the specifier as the script wrote it. A mapping for `neko:path` does not apply to `import 'tjs:path'`, and the other way around. Map both names if your code uses both.
