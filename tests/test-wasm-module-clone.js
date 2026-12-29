import assert from 'neko:assert';
import bytes from './wasm/answer.wasm' with { type: 'bytes' };

const { Module, Instance } = WebAssembly;

class NamedModule extends Module {
    name = 'answer';
}

const module = new NamedModule(bytes);
const { a, list, cause } = structuredClone({ a: module, list: [ /x/, module ], cause: new Error('', { cause: module }) });

assert.ok(a !== module);
assert.is(list[1], a, 'a module that is there twice is one module in the copy');
assert.is(cause.cause, a);

// As in Node.js, the copy is a Module, without what the program added.
assert.is(Object.getPrototypeOf(a), Module.prototype);
assert.eq(Object.keys(a), []);

// All of them are loaded from the same bytes, so loading must not change these.
for (const copy of [ a, structuredClone(a), structuredClone(structuredClone(a)) ]) {
    assert.eq(Module.exports(copy), Module.exports(module));
    assert.eq(Module.imports(copy), Module.imports(module));
    assert.is(new Instance(copy).exports.answer(), new Instance(module).exports.answer());
}

assert.is(Module.length, 1, 'the argument for copies is not a public one');
assert.throws(() => structuredClone(module, { transfer: [ module ] }), { name: 'DataCloneError' });
