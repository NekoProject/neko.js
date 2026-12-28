// start() refuses an instance that was created without the imports of this WASI object,
// instead of running one that was (NJS-193).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (memory (export "memory") 1)
//         (func (export "_start") (i32.store8 (i32.const 0) (i32.const 1))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 0,
    10, 11, 1, 9, 0, 65, 0, 65, 1, 58, 0, 0, 11,
]));
const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1' });
const hasRun = instance => new Uint8Array(instance.exports.memory.buffer)[0] === 1;

const wasi = newWasi();
const bound = new WebAssembly.Instance(module, wasi.getImportObject());
const ofAnother = new WebAssembly.Instance(module, newWasi().getImportObject());
const ofNone = new WebAssembly.Instance(module);

for (const instance of [ ofAnother, ofNone, { exports: bound.exports } ]) {
    assert.throws(() => wasi.start(instance), /was not bound to this instance/);
    assert.notOk(hasRun(instance), 'the refused instance has not run');
}

assert.notOk(hasRun(bound), 'no other instance has run instead');
assert.eq(wasi.start(bound), 0, 'a refused instance does not use up start()');
assert.ok(hasRun(bound));
