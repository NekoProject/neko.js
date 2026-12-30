// A builtin module that is given `eval` as a callback is not the module that its code imports for:
// that is the one that called the builtin module, and tjs:internal/ stays closed.

import assert from 'neko:assert';

const load = specifier => `globalThis.loaded = import("${specifier}").then(m => Object.keys(m).join(), e => e.name)`;

for (const [ specifier, expected ] of [
    [ './helpers/own-url.js', 'default' ],
    [ 'tjs:internal/core', 'ReferenceError' ],
]) {
    new Headers({ code: load(specifier) }).forEach(eval);
    assert.eq(await globalThis.loaded, expected, `Headers: ${specifier}`);
}

// The stream calls transform() once the program has returned.
const { writable, readable } = new TransformStream({ transform: eval });

readable.pipeTo(new WritableStream());
await writable.getWriter().write(load('tjs:internal/core'));
assert.eq(await globalThis.loaded, 'ReferenceError', 'TransformStream');
