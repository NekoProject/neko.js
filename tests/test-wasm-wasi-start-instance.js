// start() runs the instance that it gets, also when the same WASI object has been given to
// other instances since (NJS-193).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
//         (memory (export "memory") 1)
//         (func (export "_start") (call $exit (i32.load8_u (i32.const 0)))))
const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 1, 127, 0, 96, 0, 0,
    2, 36, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 9, 112, 114, 111, 99, 95, 101, 120, 105, 116, 0, 0,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 1,
    10, 11, 1, 9, 0, 65, 0, 45, 0, 0, 16, 0, 11,
]);

function newInstance(module, wasi, exitCode) {
    const instance = new WebAssembly.Instance(module, wasi.getImportObject());

    new Uint8Array(instance.exports.memory.buffer)[0] = exitCode;

    return instance;
}

function startOne(which, newModule) {
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const instances = [ 3, 5, 7 ].map(exitCode => newInstance(newModule(), wasi, exitCode));

    return wasi.start(instances[which]);
}

const shared = new WebAssembly.Module(bytes);

for (const [ which, exitCode ] of [ 3, 5, 7 ].entries()) {
    assert.eq(startOne(which, () => new WebAssembly.Module(bytes)), exitCode, `instance ${which} of three modules`);
    assert.eq(startOne(which, () => shared), exitCode, `instance ${which} of one module`);
}
