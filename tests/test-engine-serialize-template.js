import assert from 'neko:assert';

// The strings of a tagged template are arrays, too, but in compiled code they have their own format.

const { compile, serialize, deserialize, evalBytecode } = neko.engine;
const code = 'globalThis.strings = (s => s)`a${1}\\u{41}b${2}`;';

await evalBytecode(deserialize(serialize(compile(new TextEncoder().encode(code), 'template.js'))));

const { strings } = globalThis;

assert.eq([ ...strings ], [ 'a', 'Ab', '' ], 'strings');
assert.eq([ ...strings.raw ], [ 'a', '\\u{41}b', '' ], 'raw strings');
assert.eq(Object.keys(strings), [ '0', '1', '2' ], 'raw is not enumerable');

for (const [ name, list ] of Object.entries({ strings, raw: strings.raw })) {
    assert.ok(Array.isArray(list), `${name}: is an array`);
    assert.eq(Object.isExtensible(list), false, `${name}: is not extensible`);
    assert.eq(Object.getOwnPropertyDescriptor(list, 0).writable, false, `${name}: the elements can't be changed`);
}
