// The Makefile has esbuild inject these for a bare setTimeout() or clearTimeout() in this
// bundle. The global setTimeout() waits at least 1 ms, which fetch() would add to every
// response, and turns a delay that is too long into 1 ms.
import core from 'tjs:internal/core';

export const { setTimeout, clearTimeout } = core;
