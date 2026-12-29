import assert from 'neko:assert';
import path from 'neko:path';
import bytes from './wasm/answer.wasm' with { type: 'bytes' };

// A module can be sent to several Workers, and back.

const module = new WebAssembly.Module(bytes);
const timer = setTimeout(() => {
    throw new Error('timeout');
}, 30000);

await Promise.all(Array.from({ length: 4 }, async () => {
    const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'wasm-module-worker.js'));
    const { promise, resolve, reject } = Promise.withResolvers();

    worker.onmessage = e => resolve(e.data);
    worker.onmessageerror = () => reject(new Error('messageerror'));
    worker.postMessage({ module });

    const { module: copy, isModule, result } = await promise;

    worker.terminate();
    assert.ok(isModule, 'a Module in the Worker');
    assert.is(result, 42);
    assert.is(new WebAssembly.Instance(copy).exports.answer(), 42, 'and back');
}));

clearTimeout(timer);
