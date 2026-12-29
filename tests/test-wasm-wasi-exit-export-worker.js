// With returnOnExit: false, proc_exit() in an exported function ends only the worker that called
// it, and no more JS runs there: not after the call, not in a `finally` block, not in the JS
// function between two calls (NJS-470).
import assert from 'neko:assert';

import { newExiting } from './helpers/wasi-exit-modules.js';

const url = URL.createObjectURL(new Blob([ `
    import { WASI } from 'neko:wasi';

    onmessage = ({ data: { module, nested, ran } }) => {
        const wasi = new WASI({ version: 'wasi_snapshot_preview1', returnOnExit: false });
        const quit = () => {
            try {
                instance.exports.exit();
                ran[0] = 1;
            } catch {
                ran[0] = 2;
            } finally {
                ran[0] = 3;
            }
        };
        const instance = new WebAssembly.Instance(module, { ...wasi.getImportObject(), env: { callback: quit } });

        setTimeout(() => ran[0] = 4, 0);
        postMessage('ready');
        if (nested) {
            instance.exports.call();
            ran[0] = 5;
        } else {
            quit();
        }
    };
` ]));

for (const nested of [ false, true ]) {
    const ran = new Int32Array(new SharedArrayBuffer(4));
    const w = new Worker(url);

    w.onerror = e => assert.fail(`error event: ${e.message}`);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ module: newExiting(), nested, ran });
    });
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.eq(ran[0], 0, `no JS runs after the exit, nested: ${nested}`);
}

URL.revokeObjectURL(url);
