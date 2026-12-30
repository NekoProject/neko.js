// start() refuses an instance that has the functions of another WASI object, instead of running
// one that has its own (NJS-193). An instance without WASI functions needs no WASI object, so
// any can start it, as in Node.js (NJS-483).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "proc_exit" (func (param i32)))    ;; if hasImport
//         (memory (export "memory") 1)
//         (func (export "_start") (i32.store8 (i32.const 0) (i32.const 1))))
const newModule = hasImport => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 1, 127, 0,
    ...hasImport ? [
        2, 36, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
        105, 101, 119, 49, 9, 112, 114, 111, 99, 95, 101, 120, 105, 116, 0, 1,
    ] : [],
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, hasImport ? 1 : 0,
    10, 11, 1, 9, 0, 65, 0, 65, 1, 58, 0, 0, 11,
]));
const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1' });
const hasRun = instance => new Uint8Array(instance.exports.memory.buffer)[0] === 1;

{
    const module = newModule(true);
    const wasi = newWasi();
    const bound = new WebAssembly.Instance(module, wasi.getImportObject());
    const ofAnother = new WebAssembly.Instance(module, newWasi().getImportObject());

    for (const instance of [ ofAnother, { exports: bound.exports } ]) {
        assert.throws(() => wasi.start(instance), /was not bound to this instance/);
        assert.notOk(hasRun(instance), 'the refused instance has not run');
    }

    assert.notOk(hasRun(bound), 'no other instance has run instead');
    assert.eq(wasi.start(bound), 0, 'a refused instance does not use up start()');
    assert.ok(hasRun(bound));
}

const withImport = newModule(true);
const withoutImport = newModule(false);
const withoutWasiFunctions = {
    'no import object': () => new WebAssembly.Instance(withoutImport),
    'the import object of this WASI object': wasi => new WebAssembly.Instance(withoutImport, wasi.getImportObject()),
    'the import object of another one': () => new WebAssembly.Instance(withoutImport, newWasi().getImportObject()),
    'a function of the program': () => new WebAssembly.Instance(withImport, {
        wasi_snapshot_preview1: { proc_exit() {} },
    }),
};

for (const [ description, newInstance ] of Object.entries(withoutWasiFunctions)) {
    const wasi = newWasi();
    const instance = newInstance(wasi);

    assert.eq(wasi.start(instance), 0, description);
    assert.ok(hasRun(instance), description);
}
