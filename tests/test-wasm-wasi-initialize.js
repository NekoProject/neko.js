// initialize() runs _initialize of a reactor, once. As in Node.js, instantiating the module
// doesn't (NJS-381).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];

// (module
//   (import "wasi_snapshot_preview1" "random_get" (func $random (param i32 i32) (result i32)))
//   (memory (export "memory") 1)
//   (global $n (export "n") (mut i32) (i32.const 0))
//   (func $f
//     (global.set $n (i32.add (global.get $n) (i32.const 1)))
//     (drop (call $random (i32.const 0) (i32.const 8)))
//     (if (i32.load8_u (i32.const 100)) (then unreachable)))
//   (export "<name>" (func $f)) ...)
function newModule(...names) {
    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 2, 96, 0, 0, 96, 2, 127, 127, 1, 127 ]),
        ...section(2, [ 1, ...string('wasi_snapshot_preview1'), ...string('random_get'), 0, 1 ]),
        ...section(3, [ 1, 0 ]),
        ...section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 1, 65, 0, 11 ]),
        ...section(7, [ names.length + 2, ...string('memory'), 2, 0, ...string('n'), 3, 0,
            ...names.flatMap(name => [ ...string(name), 0, 1 ]) ]),
        ...section(10, [ 1, 26, 0,
            35, 0, 65, 1, 106, 36, 0,
            65, 0, 65, 8, 16, 0, 26,
            65, 228, 0, 45, 0, 0, 4, 64, 0, 11,
            11 ]),
    ]));
}

const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1' });

function newInstance(wasi, ...names) {
    return new WebAssembly.Instance(newModule(...names), wasi.getImportObject());
}

{
    const wasi = newWasi();
    const instance = newInstance(wasi, '_initialize');
    const memory = new Uint8Array(instance.exports.memory.buffer, 0, 8);

    assert.eq(instance.exports.n.value, 0, 'the instantiation does not run _initialize');
    assert.eq(wasi.initialize(instance), undefined);
    assert.eq(instance.exports.n.value, 1, 'initialize() does');
    assert.ok(memory.some(byte => byte !== 0), '_initialize can call WASI functions');

    assert.throws(() => wasi.initialize(instance), /already started/);
    assert.throws(() => wasi.start(instance), /already started/);
    assert.eq(instance.exports.n.value, 1, '_initialize runs once');
}

{
    const wasi = newWasi();

    assert.eq(wasi.initialize(newInstance(wasi)), undefined, '_initialize is optional');
    assert.throws(() => wasi.initialize(newInstance(wasi)), /already started/);
}

{
    const wasi = newWasi();
    const command = newInstance(wasi, '_start');

    assert.throws(() => wasi.initialize(command), TypeError, 'a command needs start()');
    assert.eq(command.exports.n.value, 0);
    assert.eq(wasi.start(command), 0, 'the refused call does not use up start()');
    assert.eq(command.exports.n.value, 1);
    assert.throws(() => wasi.initialize(newInstance(wasi, '_initialize')), /already started/);
}

{
    const wasi = newWasi();
    const both = newInstance(wasi, '_start', '_initialize');

    assert.throws(() => wasi.initialize(both), TypeError);
    assert.throws(() => wasi.start(both), TypeError);
    assert.eq(both.exports.n.value, 0, 'a module that is both a command and a reactor does not run');
}

{
    const wasi = newWasi();
    const ofAnother = newInstance(newWasi(), '_initialize');

    assert.throws(() => wasi.initialize(ofAnother), /was not bound to this instance/);
    assert.eq(ofAnother.exports.n.value, 0);
}

{
    // (module (memory (export "memory") 1) (global (export "_initialize") i32 (i32.const 0)))
    const module = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 0, 65, 0, 11 ]),
        ...section(7, [ 2, ...string('memory'), 2, 0, ...string('_initialize'), 3, 0 ]),
    ]));
    const wasi = newWasi();
    const noFunction = new WebAssembly.Instance(module, wasi.getImportObject());

    assert.throws(() => wasi.initialize(noFunction), TypeError, '_initialize has to be a function');

    const instance = newInstance(wasi, '_initialize');

    wasi.initialize(instance);
    assert.eq(instance.exports.n.value, 1, 'the refused call does not use up initialize()');
}

{
    // (module (memory (export "memory") 1)
    //         (global $n (export "n") (mut i32) (i32.const 0))
    //         (func (export "_initialize") (global.set $n (i32.add (global.get $n) (i32.const 1)))))
    const module = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 1, 96, 0, 0 ]),
        ...section(3, [ 1, 0 ]),
        ...section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 1, 65, 0, 11 ]),
        ...section(7, [ 3, ...string('memory'), 2, 0, ...string('n'), 3, 0, ...string('_initialize'), 0, 0 ]),
        ...section(10, [ 1, 9, 0, 35, 0, 65, 1, 106, 36, 0, 11 ]),
    ]));
    const instance = new WebAssembly.Instance(module);

    assert.eq(newWasi().initialize(instance), undefined, 'without WASI functions, any WASI object will do (NJS-483)');
    assert.eq(instance.exports.n.value, 1);
}

{
    const wasi = newWasi();
    const instance = newInstance(wasi, '_initialize');

    new Uint8Array(instance.exports.memory.buffer)[100] = 1;
    assert.throws(() => wasi.initialize(instance), WebAssembly.RuntimeError, 'an error in _initialize is thrown');
    assert.throws(() => wasi.initialize(instance), /already started/, 'and it cannot run again');
}
