import assert from 'neko:assert';

// Compiled code is not a value of the language, so only neko.engine can copy it.

const code = neko.engine.compile(new TextEncoder().encode('globalThis.ran = 42;'), 'compiled.js');

assert.throws(
    () => structuredClone(code),
    e => e instanceof DOMException && e.name === 'DataCloneError',
    'structuredClone() throws'
);

await neko.engine.evalBytecode(neko.engine.deserialize(neko.engine.serialize(code)));
assert.eq(globalThis.ran, 42, 'the copy of neko.engine runs');
