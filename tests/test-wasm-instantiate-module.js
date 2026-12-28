// WebAssembly.instantiate() resolves to the Instance itself when it gets a
// Module, and to { module, instance } when it gets bytes.

import assert from 'tjs:assert';
import data from './wasm/import.wasm' with { type: 'bytes' };

// What the promise rejects with, or undefined if it doesn't.
const rejection = promise => promise.then(() => undefined, e => e);

const empty = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
const emptyModule = await WebAssembly.compile(empty);

assert.ok(await WebAssembly.instantiate(emptyModule) instanceof WebAssembly.Instance, 'a Module gives an Instance');

const fromBytes = await WebAssembly.instantiate(empty);

assert.ok(fromBytes.module instanceof WebAssembly.Module, 'bytes give a module');
assert.ok(fromBytes.instance instanceof WebAssembly.Instance, 'bytes give an instance');

// Each call makes a new Instance with the imports it was given.
const module = new WebAssembly.Module(data);
const makeImports = add => ({ env: { add, log: () => {} }, math: { mul: (a, b) => a * b } });
const sum = await WebAssembly.instantiate(module, makeImports((a, b) => a + b));
const difference = await WebAssembly.instantiate(module, makeImports((a, b) => a - b));

assert.eq(sum.exports.call_add(7, 3), 10, 'the first instance calls its own import');
assert.eq(difference.exports.call_add(7, 3), 4, 'the second instance calls its own import');

const linkError = await rejection(WebAssembly.instantiate(module, { env: {}, math: {} }));

assert.ok(linkError instanceof WebAssembly.LinkError, 'a missing import rejects with a LinkError');

// Only a real Module counts as one.
const typeError = await rejection(WebAssembly.instantiate(Object.create(WebAssembly.Module.prototype)));

assert.ok(typeError instanceof TypeError, 'an object that only inherits from Module is rejected');
