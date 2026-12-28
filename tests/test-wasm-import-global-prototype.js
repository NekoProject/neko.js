// Whether an import is a Global depends on the object and not on its prototype,
// which JS can change at any time, even while a start function runs.

import assert from 'neko:assert';

// (module (import "env" "f" (func $f))
//         (import "env" "g" (global $g T))
//         (export "g" (global $g))
//         (start $f))
const moduleFor = mutable => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 103, 3, 127, Number(mutable),
    7, 5, 1, 1, 103, 3, 0,
    8, 1, 0,
]));
const { Global } = WebAssembly;
const link = (mutable, g, f = () => {}) => new WebAssembly.Instance(moduleFor(mutable), { env: { f, g } }).exports.g;
const answer = value => Object.defineProperty(Global, Symbol.hasInstance, { value: () => value, configurable: true });

for (const mutable of [ true, false ]) {
    const what = mutable ? 'mutable' : 'immutable';
    const newGlobal = () => new Global({ value: 'i32', mutable }, 5);

    {
        const g = newGlobal();

        assert.is(link(mutable, g, () => Object.setPrototypeOf(g, null)), g, `${what}: changed by the start function`);
    }

    {
        const g = newGlobal();

        Object.setPrototypeOf(g, null);
        assert.is(link(mutable, g), g, `${what}: changed before`);
    }

    {
        const g = newGlobal();
        const exported = link(mutable, g, () => answer(false));

        delete Global[Symbol.hasInstance];
        assert.is(exported, g, `${what}: instanceof changed by the start function`);
    }

    for (const g of [ Object.create(Global.prototype), new Proxy(newGlobal(), {}) ]) {
        assert.throws(() => link(mutable, g), WebAssembly.LinkError, `${what}: only looks like a Global`);
    }
}

// A number doesn't become a Global either.
{
    const exported = link(false, 5, () => answer(true));

    delete Global[Symbol.hasInstance];
    assert.ok(exported instanceof Global);
    assert.eq(exported.value, 5);
}
