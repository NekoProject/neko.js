import assert from 'neko:assert';

// The properties of an array that are not elements are copied, too.

const copy = structuredClone(Object.assign([ 1, , 3 ], { name: 'x', list: [ , 1 ] }));

assert.ok(Array.isArray(copy), 'the copy is an array');
assert.eq(copy, Object.assign([ 1, , 3 ], { name: 'x', list: [ , 1 ] }), 'elements, holes and other properties');
assert.eq(
    Object.getOwnPropertyDescriptor(copy, 'name'),
    { value: 'x', writable: true, enumerable: true, configurable: true },
    'they are ordinary properties'
);

const empty = structuredClone([ Object.assign([], { name: 'x' }), 'after' ]);

assert.eq(empty[0].length, 0, 'an array without elements: length');
assert.eq(Object.entries(empty[0]), [ [ 'name', 'x' ] ], 'an array without elements: properties');
assert.eq(empty[1], 'after', 'what comes after it');

const match = structuredClone('xaby'.match(/a(?<g>b)(c)?/));

assert.eq([ ...match ], [ 'ab', 'b', undefined ], 'match: elements');
assert.eq(match.index, 1, 'match: index');
assert.eq(match.input, 'xaby', 'match: input');
assert.eq(match.groups.g, 'b', 'match: groups');
assert.eq(structuredClone([ ...'ab'.matchAll(/[ab]/g) ]).map(m => m.index), [ 0, 1 ], 'matchAll: index');

// Names that look like an index, but are none.
const names = [ '-1', '01', '1.5', '4294967295' ];
const looksLikeIndex = structuredClone(Object.assign([ 'element' ], Object.fromEntries(names.map(n => [ n, `at ${n}` ]))));

assert.eq(looksLikeIndex.length, 1, 'they do not change the length');
assert.eq(Object.keys(looksLikeIndex), [ '0', ...names ], 'they are copied');
assert.eq(names.map(n => looksLikeIndex[n]), names.map(n => `at ${n}`), 'with their values');

const proto = structuredClone(Object.defineProperty([ 1 ], '__proto__', { value: { n: 1 }, enumerable: true }));

assert.is(Object.getPrototypeOf(proto), Array.prototype, '__proto__ does not change the prototype');
assert.eq(Object.getOwnPropertyDescriptor(proto, '__proto__').value, { n: 1 }, '__proto__ is copied');

const object = { n: 1 };
const list = Object.assign([ object ], { object });

list.self = list;

const [ same, after ] = structuredClone([ list, object ]);

assert.is(same.object, same[0], 'a property and an element are the same object');
assert.is(same.self, same, 'a property is the array itself');
assert.is(after, same[0], 'the same object after the array');

const symbols = structuredClone(Object.assign([ 1 ], { [Symbol('local')]: 2, [Symbol.for('registered')]: 3 }));

assert.eq(Reflect.ownKeys(symbols), [ '0', 'length' ], 'properties with a symbol as their key are not copied');
