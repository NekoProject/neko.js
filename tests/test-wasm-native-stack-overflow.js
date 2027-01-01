// Endless recursion through two instances throws, wherever the native stack ends. WAMR checked
// that there were 16 KB left, or 3 KB for a WASI function. The interpreter of the released
// builds needed more, so the program crashed from some depths (NJS-489).

import assert from 'neko:assert';

import { overflow } from './helpers/wasm-native-stack-overflow.js';

// ASan turns off WAMR's check of the native stack.
if (!neko.env.ASAN_OPTIONS) {
    const expected = Array(64).fill('RuntimeError');

    assert.deepEqual(overflow(), expected, 'on the main thread');

    const url = URL.createObjectURL(new Blob([ `
        import { overflow } from '${new URL('./helpers/wasm-native-stack-overflow.js', import.meta.url)}';

        postMessage(overflow());
    ` ]));
    const w = new Worker(url);

    const names = await new Promise((resolve, reject) => {
        w.onmessage = ({ data }) => resolve(data);
        w.onerror = ({ message }) => reject(new Error(message));
    });

    URL.revokeObjectURL(url);
    w.terminate();
    assert.deepEqual(names, expected, 'in a Worker');
}
