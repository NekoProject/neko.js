// start() returns the code of the proc_exit() that ended the program, also when an instance that
// it called through a table did that.
import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

import { newCaller, newExiting } from './helpers/wasi-exit-modules.js';

function run(callerWasi, exitingWasi) {
    const exiting = new WebAssembly.Instance(newExiting(), {
        ...exitingWasi.getImportObject(), env: { callback() {} }
    });
    const caller = new WebAssembly.Instance(newCaller('_start'), {
        ...callerWasi.getImportObject(), env: exiting.exports
    });

    return callerWasi.start(caller);
}

const newWasi = returnOnExit => new WASI({ version: 'wasi_snapshot_preview1', returnOnExit });
const wasi = newWasi(true);

assert.eq(run(wasi, wasi), 3, 'one WASI object for both');
assert.eq(run(newWasi(true), newWasi(true)), 3, 'one for each');
