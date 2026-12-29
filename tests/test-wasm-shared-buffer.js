// A SharedArrayBuffer isn't the bytes of a module, but a typed array on one is, as in
// Node.js (NJS-415).

import assert from 'neko:assert';

const emptyModule = [ 0, 97, 115, 109, 1, 0, 0, 0 ];

function share(bytes, options) {
    const buffer = new SharedArrayBuffer(bytes.length, options);

    new Uint8Array(buffer).set(bytes);

    return buffer;
}

async function assertRejects(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${message}: ${error}`);
}

const refused = {
    'a module': share(emptyModule),
    'a module, growable': share(emptyModule, { maxByteLength: 16 }),
    'other bytes': share([ 1, 2, 3, 4 ]),
    'no bytes': share([]),
};

for (const [ name, buffer ] of Object.entries(refused)) {
    assert.throws(() => WebAssembly.validate(buffer), TypeError, `validate: ${name}`);
    assert.throws(() => new WebAssembly.Module(buffer), TypeError, `Module: ${name}`);
    await assertRejects(WebAssembly.compile(buffer), `compile: ${name}`);
    await assertRejects(WebAssembly.instantiate(buffer), `instantiate: ${name}`);
}

const { Module, Instance } = WebAssembly;

for (const TypedArray of [ Uint8Array, Uint16Array, Float64Array ]) {
    const { name, BYTES_PER_ELEMENT } = TypedArray;
    const padded = share([ ...Array(8).fill(255), ...emptyModule, ...Array(8).fill(255) ]);
    const view = new TypedArray(padded, 8, 8 / BYTES_PER_ELEMENT);

    assert.eq(WebAssembly.validate(view), true, `validate: ${name}`);
    assert.eq(WebAssembly.validate(new TypedArray(padded)), false, `validate: ${name} with other bytes`);
    assert.ok(new Module(view) instanceof Module, `Module: ${name}`);
    assert.ok(await WebAssembly.compile(view) instanceof Module, `compile: ${name}`);
    assert.ok((await WebAssembly.instantiate(view)).instance instanceof Instance, `instantiate: ${name}`);
}
