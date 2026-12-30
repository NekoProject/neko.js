// An instance that can't be created because a segment doesn't fit takes its functions out of the
// table again, unlike in Node.js, which leaves them there. Nothing of it stays in memory then,
// and neither does the instance whose function it has replaced (NJS-485).

import assert from 'neko:assert';

const { Instance, RuntimeError, Table } = WebAssembly;

// Every instance imports a function because only its native part holds that. So a WeakRef to it
// tells whether the instance is gone.
// (module (import "env" "js" (func))
//         (func (export "f") (result i32) (i32.const 5)))
const provider = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 1,
    7, 5, 1, 1, 102, 0, 1,
    10, 6, 1, 4, 0, 65, 5, 11,
]));
// The last segment doesn't fit into a table of two elements.
// (module (import "env" "js" (func))
//         (import "env" "t" (table $t 1 funcref))
//         (func $f (result i32) (i32.const 6))
//         (elem (table $t) (i32.const 0) func $f)
//         (elem (table $t) (i32.const 2) func $f))
const failing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 1,
    9, 17, 2, 2, 0, 65, 0, 11, 0, 1, 1, 2, 0, 65, 2, 11, 0, 1, 1,
    10, 6, 1, 4, 0, 65, 6, 11,
]));
const newProvider = js => new Instance(provider, { env: { js } }).exports;
const t = new Table({ element: 'anyfunc', initial: 2 }, null);
const failed = [];
const replaced = [];

t.set(1, newProvider(() => {}).f);

function fail() {
    const js = () => {};
    const failingJs = () => {};

    replaced.push(new WeakRef(js));
    failed.push(new WeakRef(failingJs));

    t.set(0, newProvider(js).f);
    assert.throws(() => new Instance(failing, { env: { js: failingJs, t } }), RuntimeError);
    assert.is(t.get(0), null, 'the function of the failed instance is not in the table');
}

for (let i = 0; i < 5; i++) {
    fail();
}

for (let i = 0; i < 3; i++) {
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
}

const count = refs => refs.filter(ref => ref.deref() !== undefined).length;

assert.eq(count(failed), 0, 'the failed instances are gone');
assert.eq(count(replaced), 0, 'the instances whose functions they have replaced are gone');
assert.eq(t.get(1)(), 5, 'the other function stays');
