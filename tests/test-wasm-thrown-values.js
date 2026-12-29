// What JS throws while a module runs reaches the caller as it is, whatever value it is.

import assert from 'neko:assert';

// (module
//   (import "env" "get" (func $get (result i32)))
//   (import "env" "log" (func $log))
//   (func (export "run") (result i32) call $get call $log))
const callModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 2,
    10, 8, 1, 6, 0, 16, 0, 16, 1, 11,
]));

// (module
//   (import "env" "get" (func $get (result i32)))
//   (import "env" "log" (func $log))
//   (func (export "run") (param funcref) (result i32) call $get call $log))
const funcrefModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 13, 3, 96, 0, 1, 127, 96, 0, 0, 96, 1, 112, 1, 127,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 2,
    7, 7, 1, 3, 114, 117, 110, 0, 2,
    10, 8, 1, 6, 0, 16, 0, 16, 1, 11,
]));

// (module
//   (import "env" "get" (func $get (result i32)))
//   (import "env" "log" (func $log))
//   (func $start call $get drop call $log)
//   (start $start))
const startModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 1,
    8, 1, 2,
    10, 9, 1, 7, 0, 16, 0, 26, 16, 1, 11,
]));

// (module (func (export "run") (param i32) (result i32) local.get 0))
const argumentModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 127, 1, 127,
    3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 0,
    10, 6, 1, 4, 0, 32, 0, 11,
]));

let logged = 0;

const log = () => {
    logged++;
};

const instantiate = (module, get) => new WebAssembly.Instance(module, { env: { get, log } }).exports;

async function assertThrows(value, fn, what) {
    let thrown = false;

    logged = 0;

    try {
        await fn();
    } catch (e) {
        thrown = true;
        assert.is(e, value, what);
    }

    assert.ok(thrown, `${what}: throws`);
    assert.eq(logged, 0, `${what}: nothing runs afterwards`);
}

const values = {
    'undefined': undefined,
    'null': null,
    '0': 0,
    'an empty string': '',
    'false': false,
    'an error': new RangeError('from JS'),
    // Our own errors have this property on their way from native code to JS.
    'an object with wasmError': { wasmError: 'RuntimeError', message: 'from JS' },
    'a proxy': new Proxy({}, {
        get() {
            throw new Error('nothing may read a property of the value');
        },
    }),
};

for (const [ name, value ] of Object.entries(values)) {
    const thrower = () => {
        throw value;
    };

    const failing = { valueOf: thrower };

    for (const [ how, get ] of [ [ 'an import', thrower ], [ 'valueOf of a result', () => failing ] ]) {
        const what = `${name} from ${how}`;
        const { run } = instantiate(callModule, get);

        await assertThrows(value, () => run(), what);
        await assertThrows(value, () => instantiate(callModule, run).run(), `${what}, two instances`);
        await assertThrows(value, () => instantiate(funcrefModule, get).run(null), `${what}, funcref parameter`);
        await assertThrows(value, () => instantiate(startModule, get), `${what}, start function`);
        await assertThrows(value, () => WebAssembly.instantiate(startModule, { env: { get, log } }),
            `${what}, instantiate()`);
    }

    await assertThrows(value, () => instantiate(argumentModule).run(failing), `${name} from valueOf of an argument`);
}
