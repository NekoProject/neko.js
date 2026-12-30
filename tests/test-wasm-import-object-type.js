// The import object is undefined or an object. Anything else is a TypeError, also when the
// module imports nothing, and before the bytes are looked at (NJS-494).

import assert from 'neko:assert';

const { Instance, Module } = WebAssembly;

const empty = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
// (module (import "m" "f" (func)))
const importing = Uint8Array.of(
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 7, 1, 1, 109, 1, 102, 0, 0,
);
const noModule = new Uint8Array(1);

const toResponse = bytes => new Response(bytes, { headers: { 'content-type': 'application/wasm' } });

async function assertTypeError(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${message}: ${error}`);
    assert.ok(error.message.includes('Argument 1'), `${message}: ${error}`);
}

for (const value of [ null, 0, 1, NaN, '', 'a', false, true, 1n, Symbol('a') ]) {
    const name = `${typeof value} ${String(value)}`;

    for (const bytes of [ empty, importing ]) {
        const module = new Module(bytes);

        assert.throws(() => new Instance(module, value), TypeError, `Instance: ${name}`);
        await assertTypeError(WebAssembly.instantiate(module, value), `instantiate a Module: ${name}`);
    }

    for (const bytes of [ empty, importing, noModule, new Uint8Array() ]) {
        await assertTypeError(WebAssembly.instantiate(bytes, value), `instantiate ${bytes.length} bytes: ${name}`);
        await assertTypeError(WebAssembly.instantiateStreaming(toResponse(bytes), value),
            `instantiateStreaming ${bytes.length} bytes: ${name}`);
    }
}

// The source of a stream isn't touched.
const response = toResponse(empty);

await assertTypeError(WebAssembly.instantiateStreaming(response, 1), 'instantiateStreaming a Response');
assert.eq(response.bodyUsed, false, 'the body can still be read');

const source = { then: () => assert.fail('waited for the source') };

await assertTypeError(WebAssembly.instantiateStreaming(source, 1), 'instantiateStreaming a promise');

// Nothing to import: undefined is as good as leaving it out.
assert.ok(new Instance(new Module(empty), undefined) instanceof Instance);
assert.ok(await WebAssembly.instantiate(new Module(empty), undefined) instanceof Instance);
assert.ok((await WebAssembly.instantiate(empty, undefined)).instance instanceof Instance);
assert.ok((await WebAssembly.instantiateStreaming(toResponse(empty), undefined)).instance instanceof Instance);

// Functions and arrays are objects, and their properties are what the module imports.
const m = { f: () => {} };

for (const [ name, imports ] of Object.entries({
    'object': { m },
    'object without a prototype': { __proto__: null, m },
    'function': Object.assign(() => {}, { m }),
    'class': class {
        static m = m;
    },
    'array': Object.assign([], { m }),
    'Number object': Object.assign(new Number(1), { m }),
    'Proxy of a function': new Proxy(Object.assign(() => {}, { m }), {}),
})) {
    const module = new Module(importing);

    assert.ok(new Instance(module, imports) instanceof Instance, `Instance: ${name}`);
    assert.ok(await WebAssembly.instantiate(module, imports) instanceof Instance, `instantiate a Module: ${name}`);
    assert.ok((await WebAssembly.instantiate(importing, imports)).instance instanceof Instance,
        `instantiate bytes: ${name}`);
    assert.ok((await WebAssembly.instantiateStreaming(toResponse(importing), imports)).instance instanceof Instance,
        `instantiateStreaming: ${name}`);
}
