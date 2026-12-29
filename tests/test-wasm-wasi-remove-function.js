// A module does not get a WASI function that the program has taken out of `wasiImport`. It
// used to, because the function was not visible there (NJS-434).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, LinkError } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "random_get" (func $random (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $yield (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $yield)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 74, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 10, 114, 97, 110, 100, 111, 109, 95, 103, 101, 116, 0, 0, 22, 119, 97, 115, 105,
    95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 11, 115, 99,
    104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 1,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 2,
    10, 6, 1, 4, 0, 16, 1, 11,
]));

const version = 'wasi_snapshot_preview1';
const newImport = () => new WASI({ version }).wasiImport;
const newInstance = wasiImport => new Instance(module, { [version]: wasiImport });
const without = {
    'undefined'(wasiImport) {
        return { ...wasiImport, sched_yield: undefined };
    },
    'delete'(wasiImport) {
        const copy = { ...wasiImport };

        delete copy.sched_yield;

        return copy;
    },
    'rest'({ sched_yield: _, ...rest }) {
        return rest;
    },
    'an allow list'({ random_get }) {
        return { random_get };
    },
    'filter'(wasiImport) {
        return Object.fromEntries(Object.entries(wasiImport).filter(([ name ]) => name !== 'sched_yield'));
    },
    'Proxy'(wasiImport) {
        return new Proxy(wasiImport, { get: (target, name) => name === 'sched_yield' ? undefined : target[name] });
    },
};

for (const [ how, take ] of Object.entries(without)) {
    assert.throws(() => newInstance(take(newImport())), LinkError, how);
}

assert.eq(newInstance(newImport()).exports.run(), 0);

{
    // Without a copy
    const wasi = new WASI({ version });

    wasi.wasiImport.sched_yield = () => 5;
    assert.eq(new Instance(module, wasi.getImportObject()).exports.run(), 5);

    delete wasi.wasiImport.sched_yield;
    assert.throws(() => new Instance(module, wasi.getImportObject()), LinkError);
}

{
    // A Proxy is a function of the program, and not the one of WASI.
    const wasiImport = newImport();
    const sched_yield = new Proxy(wasiImport.sched_yield, { apply: () => 7 });

    assert.eq(newInstance({ ...wasiImport, sched_yield }).exports.run(), 7);
}
