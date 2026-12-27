/* global tjs */

// Resolves the neko.js home directory: $NEKO_HOME, $TJS_HOME (the txiki.js
// name), or ~/.neko by default.
//
// This is computed on every call, not cached: standalone tpk apps point
// both variables at their cache directory at runtime, and lazy consumers (such
// as localStorage) must see that value.
//
// User code cannot import this module — the native loader rejects user-land
// `import 'tjs:internal/home'` calls.

import core from 'tjs:internal/core';
import path from 'tjs:internal/path';

export function getTjsHome() {
    return tjs.env.NEKO_HOME ?? tjs.env.TJS_HOME ?? path.join(tjs.homeDir, '.neko');
}

// Separate from getTjsHome() because a program made with `neko compile` must not
// leave an empty directory behind. Call this only right before writing there.
export function ensureTjsHome() {
    const home = getTjsHome();

    try {
        mkdirRecursive(home);
    } catch (_) {
        // Ignore.
    }

    return home;
}

function mkdirRecursive(dir) {
    const parent = path.dirname(dir);

    if (parent === dir) {
        return;
    }

    mkdirRecursive(parent);

    try {
        core.mkdirSync(dir, 0o777);
    } catch (e) {
        // Cannot rely on checking for EEXIST since the OS could throw other errors like EROFS.

        const st = core.statSync(dir);

        if (!st.isDirectory) {
            throw e;
        }
    }
}
