// A module can import WASI functions without exporting a memory, or without having one. As in
// Node.js, start() and initialize() refuse it, and not the compilation (NJS-471).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];

// (module
//   (import "wasi_snapshot_preview1" "random_get" (func $random (param i32 i32) (result i32)))
//   (memory 1)                                      ;; if memory is not 'none'
//   (global $n (export "n") (mut i32) (i32.const 0))
//   (func $f
//     (global.set $n (i32.add (global.get $n) (i32.const 1)))
//     (drop (call $random (i32.const 0) (i32.const 8))))
//   (export "memory" (memory 0))                    ;; if memory is 'exported'
//   (export "memory" (global $n))                   ;; if memory is 'a global'
//   (export "<name>" (func $f)))
function newModule(name, memory) {
    const exports = { exported: [ [ ...string('memory'), 2, 0 ] ], 'a global': [ [ ...string('memory'), 3, 0 ] ] };
    const entries = [ [ ...string('n'), 3, 0 ], [ ...string(name), 0, 1 ], ...exports[memory] ?? [] ];

    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 2, 96, 0, 0, 96, 2, 127, 127, 1, 127 ]),
        ...section(2, [ 1, ...string('wasi_snapshot_preview1'), ...string('random_get'), 0, 1 ]),
        ...section(3, [ 1, 0 ]),
        ...memory === 'none' ? [] : section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 1, 65, 0, 11 ]),
        ...section(7, [ entries.length, ...entries.flat() ]),
        ...section(10, [ 1, 16, 0, 35, 0, 65, 1, 106, 36, 0, 65, 0, 65, 8, 16, 0, 26, 11 ]),
    ]));
}

for (const [ method, name ] of [ [ 'start', '_start' ], [ 'initialize', '_initialize' ] ]) {
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const newInstance = memory => new WebAssembly.Instance(newModule(name, memory), wasi.getImportObject());

    for (const memory of [ 'none', 'not exported', 'a global' ]) {
        const { exports } = newInstance(memory);

        assert.throws(() => wasi[method]({ exports }), /not bound/);
        assert.throws(() => wasi[method](newInstance(memory)), TypeError, `${method}(), memory: ${memory}`);
    }

    const instance = newInstance('exported');

    wasi[method](instance);
    assert.eq(instance.exports.n.value, 1, `the refused calls do not use up ${method}()`);
}

{
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const { exports } = new WebAssembly.Instance(newModule('run', 'none'), wasi.getImportObject());

    assert.throws(() => exports.run(), WebAssembly.RuntimeError, 'a WASI function has no memory to write to');
    assert.eq(exports.n.value, 1);
}
