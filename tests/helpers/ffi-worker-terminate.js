// Terminates a Worker while a C function that it called through FFI has not returned.
//
// Usage: ffi-worker-terminate.js <wait|callback|busy|builtin|nested|outer|exit|throw|short>
import assert from 'neko:assert';

import { FFI, sopath } from './ffi.js';

const { types } = FFI;
const call = neko.args.at(-1);
const callsBack = [ 'callback', 'busy', 'builtin' ].includes(call);
const { symbols } = FFI.dlopen(sopath, {
    release: { returns: types.void },
    calls_until_release: { returns: types.sint },
    is_sleeping: { returns: types.sint },
});

const source = `
    import FFI from 'neko:ffi';

    const { types } = FFI;

    onmessage = ({ data: { call, callsBack, sopath, ran, source } }) => {
        const { symbols } = FFI.dlopen(sopath, {
            wait_for_release: { returns: types.sint },
            call_until_release: { args: [ types.jscallback() ], returns: types.sint },
            sleep_ms: { args: [ types.sint ], returns: types.void },
        });
        const bytes = new Uint8Array(call === 'builtin' ? 32 << 20 : 0);
        const callback = new FFI.JSCallback(types.sint, [ types.sint ], n => {
            Atomics.add(ran, 0, 1);

            if (n === 0) {
                postMessage('ready');
            }

            while (call === 'busy') {}

            // fill() takes some ms, and QuickJS does not notice terminate() during or right after it.
            for (let i = 0; call === 'builtin' && i < 30; i++) {
                bytes.fill(i);
                Atomics.add(ran, 0, 1);
            }

            return 1;
        });

        if (call === 'timer') {
            setInterval(() => Atomics.add(ran, 0, 1), 1);
            postMessage('ready');

            return;
        }

        if (call === 'nested' || call === 'outer') {
            const inner = new Worker(URL.createObjectURL(new Blob([ source ])));

            inner.onmessage = () => {
                postMessage('ready');

                if (call === 'outer') {
                    symbols.wait_for_release();
                }
            };
            inner.postMessage({ call: call === 'outer' ? 'timer' : 'wait', sopath, ran });

            return;
        }

        if (!callsBack) {
            postMessage('ready');
        }

        try {
            if (callsBack) {
                symbols.call_until_release(callback);
            } else if (call === 'throw') {
                symbols.sleep_ms(1000);
            } else if (call === 'short') {
                for (;;) {
                    symbols.sleep_ms(5);
                }
            } else {
                symbols.wait_for_release();
            }

            Atomics.store(ran, 1, 1);
            console.log('after the call');
        } catch (e) {
            console.log('caught', e);
        } finally {
            console.log('finally');
        }
    };
`;

async function start() {
    const w = new Worker(URL.createObjectURL(new Blob([ source ])));
    const ran = new Int32Array(new SharedArrayBuffer(8));

    w.onerror = e => assert.fail(`error event: ${e.message}`);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ call, callsBack, sopath, ran, source });
    });

    if (call !== 'builtin') {
        // The Worker has posted its message just before the call.
        await new Promise(resolve => setTimeout(resolve, 50));
    }

    return { w, ran };
}

const { w, ran } = await start();

if (call === 'exit') {
    neko.exit(7);
}

if (call === 'throw') {
    throw new Error('main fails');
}

if (call === 'short') {
    w.terminate();

    // A busy machine can delay the Worker for longer than terminate() waits, but not every time.
    for (let i = 0; symbols.is_sleeping(); i++) {
        assert.ok(i < 5, 'terminate() waits for a call that returns soon');
        await new Promise(resolve => setTimeout(resolve, 100));
        (await start()).w.terminate();
    }
} else if (call === 'outer') {
    w.terminate();

    // As in Node.js, the inner Worker goes on until C has returned.
    let count = ran[0];

    while (ran[0] === count) {
        await new Promise(resolve => setTimeout(resolve, 1));
    }

    symbols.release();

    while (ran[0] !== count) {
        count = ran[0];
        await new Promise(resolve => setTimeout(resolve, 200));
    }
} else {
    w.terminate();

    const before = ran.join();
    const calls = symbols.calls_until_release();

    // C goes on, but none of its calls reaches JS.
    while (callsBack && symbols.calls_until_release() < calls + 5) {
        await new Promise(resolve => setTimeout(resolve, 1));
    }

    assert.eq(ran.join(), before, 'no JS runs once terminate() has returned');
    // The program ends when C has returned. JS that runs then would print something.
    symbols.release();
}

console.log('terminated');
