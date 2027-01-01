// JS can call the functions on `wasiImport`. As in Node.js, they use the memory of the instance
// that start() or initialize() got, and return EINVAL for arguments of other types (NJS-506).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

import { newForwarding } from './helpers/wasi-forwarding-module.js';

const { Instance, LinkError, RuntimeError } = WebAssembly;

const EBADF = 8;
const EINVAL = 28;
const version = 'wasi_snapshot_preview1';
// Imports no function.
const module = newForwarding({});

{
    const { sched_yield, fd_close, proc_exit } = new WASI({ version }).wasiImport;

    assert.throws(() => sched_yield(), /^Error: wasi\.start\(\) or wasi\.initialize\(\) has not been called/);
    assert.throws(() => fd_close(77), /has not been called/);
    assert.throws(() => proc_exit(3), /has not been called/);
    assert.eq(sched_yield(1), EINVAL, 'Node.js looks at the arguments first');
    assert.eq(fd_close('77'), EINVAL);
}

{
    const wasi = new WASI({ version, args: [ 'a', 'bcd' ] });
    const instance = new Instance(module);
    const view = new DataView(instance.exports.memory.buffer);
    const { args_sizes_get, clock_time_get, fd_close, fd_filestat_set_size, proc_exit, sched_yield } = wasi.wasiImport;

    wasi.initialize(instance);

    assert.eq(sched_yield(), 0);
    assert.eq(args_sizes_get(8, 12), 0);
    assert.eq([ view.getUint32(8, true), view.getUint32(12, true) ], [ 2, 6 ], 'in the memory of the instance');

    // A module passes an i32 from 2 ** 31 on to JS as a negative number.
    for (const fd of [ 77, -1, 2 ** 32 - 1, -(2 ** 31), 2 ** 31 ]) {
        assert.eq(fd_close(fd), EBADF, `fd_close(${fd})`);
    }
    for (const fd of [ 1.5, '77', undefined, null, true, NaN, 77n, 2 ** 32, -(2 ** 31) - 1, { valueOf: () => 77 } ]) {
        assert.eq(fd_close(fd), EINVAL, `fd_close() with ${typeof fd} ${String(fd)}`);
    }
    assert.eq(fd_close(), EINVAL);
    assert.eq(fd_close(77, 0), EINVAL);
    assert.eq(proc_exit('3'), EINVAL);

    assert.eq(fd_filestat_set_size(77, 0n), EBADF);
    assert.eq(fd_filestat_set_size(77, 0), EINVAL, 'an i64 is a BigInt');
    assert.eq(clock_time_get(0, 0n, 16), 0);
    assert.ok(Math.abs(Number(view.getBigUint64(16, true) / 1000000n) - Date.now()) < 60000);

    assert.throws(() => args_sizes_get(65536, 0), RuntimeError, 'outside of the memory');
    assert.eq(sched_yield(), 0, 'the next call works');

    assert.throws(() => proc_exit(3), RuntimeError);
    assert.eq(sched_yield(), 0);
}

{
    const wasi = new WASI({ version, preopens: { '/': `${import.meta.dirname}/no-such-directory` } });
    const instance = new Instance(module);

    assert.throws(() => wasi.initialize(instance), LinkError);
    assert.throws(() => wasi.initialize(instance), LinkError, 'the object has not started');
    assert.throws(() => wasi.wasiImport.sched_yield(), /has not been called/);
}
