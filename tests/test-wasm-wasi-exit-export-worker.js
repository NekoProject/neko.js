// With returnOnExit: false, proc_exit() in an exported function ends only the worker that called
// it, and no more JS runs there: not after the call, not in a `finally` block, not in the JS
// function between two calls (NJS-470) or around proc_exit() (NJS-506).
import assert from 'neko:assert';

import { newExiting } from './helpers/wasi-exit-modules.js';

const url = URL.createObjectURL(new Blob([ `
    import { WASI } from 'neko:wasi';

    onmessage = ({ data: { module, way, ran } }) => {
        const wasi = new WASI({ version: 'wasi_snapshot_preview1', returnOnExit: false });
        const quit = exit => {
            try {
                exit();
                ran[0] = 1;
            } catch {
                ran[0] = 2;
            } finally {
                ran[0] = 3;
            }
        };
        const { proc_exit } = wasi.wasiImport;
        const instance = new WebAssembly.Instance(module, {
            wasi_snapshot_preview1: { proc_exit: way === 'wrapped' ? code => quit(() => proc_exit(code)) : proc_exit },
            env: { callback: () => quit(instance.exports.exit) },
        });

        if (way === 'wrapped') {
            wasi.initialize(instance);
        }
        setTimeout(() => ran[0] = 4, 0);
        postMessage('ready');
        if (way === 'nested') {
            instance.exports.call();
            ran[0] = 5;
        } else {
            quit(instance.exports.exit);
        }
    };
` ]));

for (const way of [ 'export', 'nested', 'wrapped' ]) {
    const ran = new Int32Array(new SharedArrayBuffer(4));
    const w = new Worker(url);

    w.onerror = e => assert.fail(`error event: ${e.message}`);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ module: newExiting(), way, ran });
    });
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.eq(ran[0], 0, `no JS runs after the exit: ${way}`);
}

URL.revokeObjectURL(url);
