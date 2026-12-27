import assert from 'neko:assert';

// An empty value is a value: it is kept when others are added to the same header.

const h = new Headers();

h.append('a', '');
assert.eq(h.get('a'), '', 'one empty value');
h.append('a', 'b');
assert.eq(h.get('a'), ', b', 'empty, b');
h.append('A', '  ');
assert.eq(h.get('a'), ', b, ', 'empty, b, empty');

assert.eq(new Headers([ [ 'a', '' ], [ 'a', '' ] ]).get('a'), ', ', 'two empty values');
assert.eq([ ...new Headers({ a: '' }) ], [ [ 'a', '' ] ], 'iterated');

// A clone has the same value, down to the last space.
const response = new Response(null);
const request = new Request('http://127.0.0.1/');

for (const object of [ response, request ]) {
    object.headers.append('a', 'b');
    object.headers.append('a', '');
    object.headers.append('set-cookie', 'c=1');

    const clone = object.clone();

    assert.eq(clone.headers.get('a'), 'b, ', `${object.constructor.name}: the clone`);

    clone.headers.append('a', 'c');
    clone.headers.append('set-cookie', 'd=1');
    assert.eq(object.headers.get('a'), 'b, ', `${object.constructor.name}: the original`);
    assert.eq(object.headers.getSetCookie(), [ 'c=1' ], `${object.constructor.name}: its cookies`);
}
