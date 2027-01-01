---
sidebar_position: 5
title: Modules
---

# Modules

neko.js uses standard ES modules. Every `.js` file is treated as a module, and you can import from local files, HTTP URLs, the standard library, and more.

## Local imports

Relative and absolute paths work as expected:

```javascript
import { helper } from './lib/utils.js';
import config from '../config.js';
```

File extensions are always required — there is no automatic `.js` resolution or `index.js` lookup.

Symbolic links are resolved, as in Node.js: a file is the same module through every link to it, and its relative imports start from the directory it is really in. This also applies to the program itself, so a link to it can be anywhere.

In code that a module passes to `eval()` or `new Function()`, relative imports start from the directory of that module.

Code that you pass to `neko eval` or to stdin is in no file. As in Node.js, its relative imports start from the directory that `neko` was started in, even after `neko.chdir()`. In the REPL, they start from the directory that was current when you entered the last line, also in a function from an earlier line. In Node.js, such a function keeps the directory of its own line.

## Standard library (`neko:`)

Built-in modules are imported with the `neko:` prefix:

```javascript
import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';
```

See the [Standard Library](../features/standard-library.md) for the full list.

## HTTP imports

You can import modules directly from HTTP and HTTPS URLs:

```javascript
import { render } from 'https://esm.sh/preact';
import data from 'https://example.com/api/config.js';
```

The module is fetched synchronously during module resolution. The URL is used as the module identifier for caching — the same URL won't be fetched twice.

In a module that was imported this way, relative specifiers and those that start with `/` or `//` are resolved against its URL, as in a browser.

Code that arrives over plain HTTP can be replaced by anyone on the network, so an import that starts with HTTPS stays on HTTPS:

- Importing an `https:` URL fails if the server redirects to an `http:` URL.
- A module that was loaded over HTTPS can't import from an `http:` URL, as in Deno. This also applies to URLs that come from an [import map](#import-maps).

Your own files can still import from `http:` URLs.

## Import attributes

Import attributes let you import non-JavaScript files as modules. The `type` attribute controls how the file is interpreted.

### JSON

```javascript
import data from './data.json' with { type: 'json' };
// data is the parsed JSON object

import pkg from './package.json' with { type: 'json' };
console.log(pkg.version);
```

The attribute is optional if the file name ends in `.json`:

```javascript
import data from './data.json';

const { default: pkg } = await import('./package.json');
```

For a symbolic link, the name of the file it points to counts. For an HTTP import, the path of the URL has to end in `.json`. A query after it makes no difference.

Node.js and browsers always require the attribute, so keep it in code that also runs there. Use the same form everywhere in a program: importing a file both with and without the attribute gives two separate objects.

### Text

```javascript
import template from './template.html' with { type: 'text' };
// template is a string containing the file contents

import query from './query.sql' with { type: 'text' };
```

The file is read as UTF-8. A byte order mark at its start is not part of the string.

### Bytes

```javascript
import wasm from './module.wasm' with { type: 'bytes' };
// wasm is a Uint8Array containing the raw file bytes

import cert from './cert.pem' with { type: 'bytes' };
```

All three types expose their value as the `default` export.

## `import.meta`

| Property | Value |
|---|---|
| `url` | URL of the module, but only its file name in programs compiled with `neko compile` |
| `main` | `true` in the module the program was started with, `false` in all others. Also `false` in Workers, in the file given to `neko serve`, and if a [`--preload`](../cli.md#global-options) module has already loaded the file |
| `dirname` | Absolute path of the directory the module is in |
| `basename` | File name of the module |
| `path` | Absolute path of the module |

Only modules loaded from a file have `dirname`, `basename` and `path`. In modules imported from an HTTP URL, in Workers started from a `blob:` URL and in programs compiled with [`neko compile`](standalone-executables.md), they are `undefined`. The TypeScript types declare them as `string` everywhere, as the types of Node.js do with `dirname`, so check them yourself in code that also runs there.

## Import maps

[Import maps](https://github.com/WICG/import-maps) let you map bare specifiers (like `"lodash"`) to file paths or URLs. Without an import map, bare specifiers fail because they don't resolve to a file path.

### CLI flag

```bash
neko run --import-map import-map.json app.js
```

### TPK app packages

For [TPK app packages](app-packages.md), add `imports` and `scopes` directly to `app.json`:

```json
{
    "version": 0,
    "build": {},
    "main": "src/main.js",
    "imports": {
        "utils": "./src/lib/utils.js"
    }
}
```

### Programmatic

Use `neko.setImportMap(map, baseDir)` to install a map from JavaScript — handy when the map is computed at runtime or shipped in a non-JSON form. Relative targets in `map` are resolved against `baseDir`. If that is relative itself, it starts from the directory that is current when you call `setImportMap()`:

```javascript
neko.setImportMap({
    imports: {
        'lodash': './vendor/lodash/index.js',
        'lodash/': './vendor/lodash/',
    },
    scopes: {
        './legacy/': {
            'pkg': './vendor/pkg-v1/index.js',
        },
    },
}, import.meta.dirname);

const _ = await import('lodash');
```

`neko.setImportMap()` must be called *before* the affected `import` / `import()` runs — already-resolved modules are not retroactively remapped. Calling it again replaces the previous map.

### Workers

Every Worker uses the map of `--import-map` or `app.json`, and so do the `--preload` modules that run in it.

`neko.setImportMap()` only affects the main thread or the Worker that calls it. To use such a map everywhere, call it in a [`--preload`](../cli.md#global-options) module, which runs on the main thread and in every Worker:

```javascript
// import-map.js
neko.setImportMap({
    imports: {
        'lodash': './vendor/lodash/index.js',
    },
}, import.meta.dirname);
```

```bash
neko --preload ./import-map.js run app.js
```

### Format

An import map is a JSON object with two optional fields: `imports` and `scopes`. Paths are resolved relative to the import map file (or `app.json` for TPK apps).

#### Basic mappings

```json
{
    "imports": {
        "lodash": "./vendor/lodash/index.js",
        "api": "https://cdn.example.com/api.js"
    }
}
```

```javascript
import _ from 'lodash';      // → ./vendor/lodash/index.js
import api from 'api';       // → https://cdn.example.com/api.js
```

#### Prefix mappings

Keys ending with `/` act as path prefixes:

```json
{
    "imports": {
        "lodash/": "./vendor/lodash/"
    }
}
```

```javascript
import { merge } from 'lodash/merge.js';  // → ./vendor/lodash/merge.js
```

#### Scoped mappings

Override mappings for specific directories:

```json
{
    "imports": {
        "pkg": "./vendor/pkg-v2/index.js"
    },
    "scopes": {
        "./legacy/": {
            "pkg": "./vendor/pkg-v1/index.js"
        }
    }
}
```

Files inside `./legacy/` resolve `pkg` to v1, while everything else gets v2. The most specific scope (longest prefix match) wins.

What counts is where a file really is: a symbolic link in `./legacy/` to a file outside of it is not in the scope.

### Notes

- Only one import map can be active at a time.
- The import map must be set before any modules are loaded.
- `neko:*` built-in modules are not affected by import maps unless explicitly mapped.
- The map applies to imports, not to the paths given to `neko run`, `neko serve`, `--preload` and `new Worker()`.
- Unmatched specifiers fall through to default resolution.
