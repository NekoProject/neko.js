// Compiling a buffer without bytes, such as a detached one, fails with a CompileError
// like any other bytes that aren't a module, as in Node.js (NJS-413).

import assert from 'neko:assert';

const emptyModule = [ 0, 97, 115, 109, 1, 0, 0, 0 ];

const detached = Uint8Array.from(emptyModule).buffer;
const detachedView = new Uint8Array(detached);

structuredClone(detached, { transfer: [ detached ] });

const resizable = new ArrayBuffer(8, { maxByteLength: 16 });

new Uint8Array(resizable).set(emptyModule);

const outOfBounds = new Uint8Array(resizable, 0, 8);

resizable.resize(4);

const noBytes = {
    'empty ArrayBuffer': new ArrayBuffer(0),
    'empty Uint8Array': new Uint8Array(),
    'empty Uint16Array': new Uint16Array(),
    'empty view of a module': new Uint8Array(Uint8Array.from(emptyModule).buffer, 8),
    'detached ArrayBuffer': detached,
    'view of a detached ArrayBuffer': detachedView,
    'view that is out of bounds': outOfBounds,
};

const { CompileError } = WebAssembly;

async function assertCompileError(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.ok(error instanceof CompileError, `${message}: ${error}`);
}

for (const [ name, bytes ] of Object.entries(noBytes)) {
    assert.throws(() => new WebAssembly.Module(bytes), CompileError, `Module: ${name}`);
    await assertCompileError(WebAssembly.compile(bytes), `compile: ${name}`);
    await assertCompileError(WebAssembly.instantiate(bytes), `instantiate: ${name}`);
}

for (const body of [ new Uint8Array(), null ]) {
    const response = () => new Response(body, { headers: { 'content-type': 'application/wasm' } });
    const name = body ? 'empty body' : 'no body';

    await assertCompileError(WebAssembly.compileStreaming(response()), `compileStreaming: ${name}`);
    await assertCompileError(WebAssembly.instantiateStreaming(response()), `instantiateStreaming: ${name}`);
}
