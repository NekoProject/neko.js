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

import path from 'tjs:internal/path';

export function getTjsHome() {
    return tjs.env.NEKO_HOME ?? tjs.env.TJS_HOME ?? path.join(tjs.homeDir, '.neko');
}
