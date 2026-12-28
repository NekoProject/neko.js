// What makes an object a Memory is not its prototype, which programs can change
// at any time, also while the module is instantiated (NJS-86).

import assert from 'neko:assert';

const { LinkError, Memory } = WebAssembly;

// (module (import "env" "f" (func $f))
//         (import "env" "m" (memory 1))
//         (export "m" (memory 0))
//         (func $start
//             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1)))
//             (drop (memory.grow (i32.const 1)))
//             (call $f)
//             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1))))
//         (start $start))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 2, 1, 0,
    7, 5, 1, 1, 109, 2, 0,
    8, 1, 1,
    10, 37, 1, 35, 0, 65, 0, 65, 0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 65, 1, 64, 0, 26, 16, 0, 65, 0, 65,
    0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 11,
]));
const newInstance = (m, f = () => {}) => new WebAssembly.Instance(module, { env: { m, f } }).exports;

{
    const m = new Memory({ initial: 1 });
    const { buffer } = m;
    const exports = newInstance(m, () => Object.setPrototypeOf(m, null));

    assert.is(exports.m, m, 'the start function removes the prototype');
    assert.eq(buffer.byteLength, 0, 'and the memory has grown');
}

{
    const m = new Memory({ initial: 1 });

    Object.setPrototypeOf(m, null);
    assert.is(newInstance(m).m, m, 'without the prototype');
}

{
    class SubMemory extends Memory {}

    const m = new SubMemory({ initial: 1 });

    assert.is(newInstance(m).m, m, 'an object of a subclass');
    assert.eq(new Uint8Array(m.buffer)[0], 2);
}

assert.throws(() => newInstance(Object.create(Memory.prototype)), LinkError, 'only the prototype');
assert.throws(() => newInstance(new Proxy(new Memory({ initial: 1 }), {})), LinkError, 'a proxy of a Memory');
