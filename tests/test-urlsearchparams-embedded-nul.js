import assert from 'neko:assert';

// A NUL is a character like any other in the names and values. It doesn't end them.

for (const [ message, init ] of [
    [ 'string', 'k\0x=a\0b' ],
    [ 'pairs', [ [ 'k\0x', 'a\0b' ] ] ],
    [ 'object', { 'k\0x': 'a\0b' } ],
    [ 'URLSearchParams', new URLSearchParams({ 'k\0x': 'a\0b' }) ],
]) {
    const params = new URLSearchParams(init);

    assert.eq(String(params), 'k%00x=a%00b', message);
    assert.deepEqual([ ...params ], [ [ 'k\0x', 'a\0b' ] ], message);
}

const params = new URLSearchParams();

params.append('k\0x', 'a\0b');
params.append('k\0x', 'a\0c');
params.append('k\0y', 'd');
assert.eq(String(params), 'k%00x=a%00b&k%00x=a%00c&k%00y=d', 'append()');

assert.eq(params.has('k'), false);
assert.eq(params.has('k\0x'), true);
assert.eq(params.has('k\0x', 'a'), false);
assert.eq(params.has('k\0x', 'a\0c'), true);
assert.eq(params.get('k'), null);
assert.eq(params.get('k\0y'), 'd');
assert.deepEqual(params.getAll('k'), []);
assert.deepEqual(params.getAll('k\0x'), [ 'a\0b', 'a\0c' ]);

params.delete('k');
params.delete('k\0x', 'a');
assert.eq(params.size, 3, 'delete() of a name or value up to the NUL');

params.delete('k\0x', 'a\0b');
assert.eq(String(params), 'k%00x=a%00c&k%00y=d', 'delete() with a value');

params.set('k\0x', 'e\0f');
assert.eq(String(params), 'k%00x=e%00f&k%00y=d', 'set()');

params.delete('k\0x');
assert.eq(String(params), 'k%00y=d', 'delete()');

const url = new URL('https://example.org/');

url.searchParams.append('k', 'a\0b');
assert.eq(url.href, 'https://example.org/?k=a%00b', 'searchParams of a URL');
