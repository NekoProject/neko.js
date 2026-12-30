// start() and initialize() run a `_start` and an `_initialize` of any type, without arguments
// and ignoring the results, and also one that the module imports. As in Node.js (NJS-471).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];

// (module
//   (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
//   (import "env" "f" (func $imported (param i32) (result i32 i32)))
//   (memory (export "memory") 1)
//   (func $defined (param i32) (result i32 i32)
//     (i32.store8 (i32.const 1) (i32.add (local.get 0) (i32.const 1)))
//     (if (i32.load8_u (i32.const 0)) (then (call $exit (i32.load8_u (i32.const 0)))))
//     (i32.const 8) (i32.const 9))
//   (export "<name>" (func <index>)))
function newModule(name, index) {
    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 2, 96, 1, 127, 0, 96, 1, 127, 2, 127, 127 ]),
        ...section(2, [ 2, ...string('wasi_snapshot_preview1'), ...string('proc_exit'), 0, 0,
            ...string('env'), ...string('f'), 0, 1 ]),
        ...section(3, [ 1, 1 ]),
        ...section(5, [ 1, 0, 1 ]),
        ...section(7, [ 2, ...string('memory'), 2, 0, ...string(name), 0, index ]),
        ...section(10, [ 1, 31, 0,
            65, 1, 32, 0, 65, 1, 106, 58, 0, 0,
            65, 0, 45, 0, 0, 4, 64, 65, 0, 45, 0, 0, 16, 0, 11,
            65, 8, 65, 9,
            11 ]),
    ]));
}

const imported = 1;
const defined = 2;

function run(method, name, index, { exitCode = 0, f = () => [ 1, 2 ] } = {}) {
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const instance = new WebAssembly.Instance(newModule(name, index), { ...wasi.getImportObject(), env: { f } });
    const memory = new Uint8Array(instance.exports.memory.buffer);

    memory[0] = exitCode;

    const returned = wasi[method](instance);

    return { returned, hasRun: memory[1] === 1 };
}

{
    const { returned, hasRun } = run('start', '_start', defined);

    assert.eq(returned, 0, 'the results of _start are not the exit code');
    assert.ok(hasRun);
}

{
    const { returned, hasRun } = run('start', '_start', defined, { exitCode: 7 });

    assert.eq(returned, 7, 'the code that proc_exit() got');
    assert.ok(hasRun);
}

{
    const { returned, hasRun } = run('initialize', '_initialize', defined);

    assert.eq(returned, undefined);
    assert.ok(hasRun);
}

for (const [ method, name, expected ] of [ [ 'start', '_start', 0 ], [ 'initialize', '_initialize', undefined ] ]) {
    const calls = [];
    const f = (...args) => {
        calls.push(args);

        return [ 1, 2 ];
    };

    assert.eq(run(method, name, imported, { f }).returned, expected, `an imported ${name}`);
    assert.deepEqual(calls, [ [ 0 ] ]);

    const error = new Error('from f');

    assert.throws(() => run(method, name, imported, { f: () => {
        throw error;
    } }), e => e === error, `an error in an imported ${name}`);
}

{
    // (module (memory (export "memory") 1) (global (export "_start") i32 (i32.const 0)))
    const module = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 0, 65, 0, 11 ]),
        ...section(7, [ 2, ...string('memory'), 2, 0, ...string('_start'), 3, 0 ]),
    ]));
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });

    assert.throws(() => wasi.start(new WebAssembly.Instance(module, wasi.getImportObject())), TypeError,
        '_start has to be a function');
}
