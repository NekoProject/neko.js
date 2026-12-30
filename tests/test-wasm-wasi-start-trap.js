// A trap in start() throws the same WebAssembly.RuntimeError as a call of the export (NJS-495).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (memory (export "memory") 1) (func (export "_start") unreachable))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 0,
    10, 5, 1, 3, 0, 0, 11,
]));
const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
const instance = new WebAssembly.Instance(module, wasi.getImportObject());

function thrownBy(fn) {
    try {
        fn();
    } catch (e) {
        return e;
    }

    assert.fail('it has to throw');
}

const fromExport = thrownBy(() => instance.exports._start());
const fromStart = thrownBy(() => wasi.start(instance));

assert.ok(fromStart instanceof WebAssembly.RuntimeError);
assert.eq(fromStart.name, 'RuntimeError');
assert.eq(fromStart.message, fromExport.message);
assert.deepEqual(Object.getOwnPropertyNames(fromStart), Object.getOwnPropertyNames(fromExport));
