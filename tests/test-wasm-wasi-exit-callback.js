// start() returns the exit code also when JS functions are between `_start` and proc_exit(), as
// long as they pass the error on (NJS-541). proc_exit() itself can be one of them (NJS-506).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

import { newCaller, newExiting } from './helpers/wasi-exit-modules.js';

const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1' });
const newInstance = (wasi, options, callback = () => {}) =>
    new WebAssembly.Instance(newExiting(options), { ...wasi.getImportObject(), env: { callback } });

// What start() returns if `_start` calls `callback(exports, wasi)`.
function start(callback) {
    const wasi = newWasi();
    const instance = newInstance(wasi, { callName: '_start' }, () => callback(instance.exports, wasi));

    return wasi.start(instance);
}

function catchExit(fn) {
    try {
        fn();
    } catch (e) {
        assert.ok(e instanceof WebAssembly.RuntimeError, `JS gets a RuntimeError, not ${e}`);
        assert.deepEqual(Object.getOwnPropertyNames(e).filter(name => name.startsWith('wa')), []);

        return e;
    }

    assert.fail('proc_exit() has to throw');
}

let depth = 0;
const ways = {
    'an export': ({ exit }) => exit(),
    'a function in a table': ({ table }) => table.get(0)(),
    'a start function': (_, wasi) => newInstance(wasi, { startFunction: true }),
    'another instance': (_, wasi) => newInstance(wasi).exports.exit(),
    'an instance of another WASI object': () => newInstance(newWasi()).exports.exit(),
    'another instance, through a table': ({ table }) =>
        new WebAssembly.Instance(newCaller('call'), { env: { table } }).exports.call(),
    'a second callback': ({ _start, exit }) => (depth++ === 0 ? _start() : exit()),
    'a function that throws the error again': ({ exit }) => {
        throw catchExit(exit);
    },
};

for (const [ way, callback ] of Object.entries(ways)) {
    assert.eq(start(callback), 3, way);
}

{
    const wasi = newWasi();
    const wasi_snapshot_preview1 = { proc_exit: code => wasi.wasiImport.proc_exit(code) };
    const env = { callback() {} };
    const module = newExiting({ exitName: '_start' });

    assert.eq(wasi.start(new WebAssembly.Instance(module, { wasi_snapshot_preview1, env })), 3, 'a wrapped proc_exit()');
}

assert.eq(start((_, wasi) => wasi.wasiImport.proc_exit(4)), 4, 'proc_exit() called by JS');

const other = new RangeError('other');

assert.throws(() => start(({ exit }) => {
    catchExit(exit);
    throw other;
}), e => e === other, 'an error that replaces the exit');

assert.eq(start(() => {
    assert.eq(start(({ exit }) => exit()), 3, 'start() below another start()');
}), 0, 'the exit of another program is not one of this program');
