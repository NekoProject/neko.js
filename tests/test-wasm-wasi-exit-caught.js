// A program that has called proc_exit() goes on if JS catches the error. As in Node.js, start()
// returns the last exit code nevertheless, and not 0 (NJS-566).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

import { newCaller, newExiting } from './helpers/wasi-exit-modules.js';

const { Instance, RuntimeError } = WebAssembly;
const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1' });
const newInstance = (wasi, options, callback = () => {}) =>
    new Instance(newExiting(options), { ...wasi.getImportObject(), env: { callback } });

// What start() returns if `_start` calls `callback(exports, wasi)`.
function start(callback, wasi = newWasi()) {
    const instance = newInstance(wasi, { callName: '_start' }, () => callback(instance.exports, wasi));

    return wasi.start(instance);
}

function catchExit(fn) {
    try {
        fn();
    } catch (e) {
        assert.ok(e instanceof RuntimeError, `JS gets a RuntimeError, not ${e}`);

        return e;
    }

    assert.fail('proc_exit() has to throw');
}

const ways = {
    'an export': ({ exit }) => catchExit(exit),
    'another instance': (_, wasi) => catchExit(newInstance(wasi).exports.exit),
    'another instance, through a table': ({ table }) =>
        catchExit(new Instance(newCaller('call'), { env: { table } }).exports.call),
    'a start function': (_, wasi) => catchExit(() => newInstance(wasi, { startFunction: true })),
    'proc_exit() called by JS': (_, wasi) => catchExit(() => wasi.wasiImport.proc_exit(3)),
    'a promise': ({ exit }) => {
        (async () => exit())().catch(() => {});
    },
    'an earlier exit with another code': ({ exit }, wasi) => {
        catchExit(() => wasi.wasiImport.proc_exit(4));
        catchExit(exit);
    },
    'the error of an earlier exit': ({ exit }, wasi) => {
        const earlier = catchExit(() => wasi.wasiImport.proc_exit(4));

        catchExit(exit);
        throw earlier;
    },
};

for (const [ way, callback ] of Object.entries(ways)) {
    assert.eq(start(callback), 3, way);
}

assert.eq(start(({ exit }, wasi) => {
    catchExit(exit);
    catchExit(() => wasi.wasiImport.proc_exit(0));
}), 0, 'the last code is 0');

{
    const wasi = newWasi();

    catchExit(() => newInstance(wasi, { startFunction: true }));
    assert.eq(start(() => {}, wasi), 3, 'a start function before start()');
}

{
    const wasi = newWasi();
    const wasi_snapshot_preview1 = {
        proc_exit(code) {
            catchExit(() => wasi.wasiImport.proc_exit(code));
        },
    };
    const env = { callback() {} };
    const instance = new Instance(newExiting({ exitName: '_start' }), { wasi_snapshot_preview1, env });

    assert.eq(wasi.start(instance), 3, 'a function around proc_exit()');
}

const exitOther = () => newInstance(newWasi()).exports.exit();

assert.eq(start(() => catchExit(exitOther)), 0, 'the exit of another WASI object');
assert.eq(start((_, wasi) => {
    catchExit(() => wasi.wasiImport.proc_exit(4));
    exitOther();
}), 3, 'the exit of another WASI object ends the program');

const error = new RangeError('other');

assert.throws(() => start(({ exit }) => {
    catchExit(exit);
    throw error;
}), e => e === error, 'an error after the exit');
