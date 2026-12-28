import assert from 'neko:assert';

// Iterators keep a position and read what is there at that moment, as in Node.js.

function iterate(query, method, modify) {
    const url = new URL(`https://example.org/?${query}`);
    const seen = [];

    for (const item of url.searchParams[method]()) {
        seen.push(String(item));

        if (seen.length === 1) {
            modify(url.searchParams, url);
        }
    }

    return seen;
}

for (const [ message, query, modify, keys, values ] of [
    [ 'delete a later one', 'a=1&b=2', params => params.delete('b'), [ 'a' ], [ '1' ] ],
    [ 'delete the current one', 'a=1&b=2&c=3', params => params.delete('a'), [ 'a', 'c' ], [ '1', '3' ] ],
    [ 'append', 'a=1', params => params.append('b', '2'), [ 'a', 'b' ], [ '1', '2' ] ],
    [ 'set', 'a=1&b=2&b=3', params => params.set('b', '4'), [ 'a', 'b' ], [ '1', '4' ] ],
    [ 'sort', 'c=1&b=2&a=3', params => params.sort(), [ 'c', 'b', 'c' ], [ '1', '2', '1' ] ],
    [ 'search of the URL', 'a=1&b=2', (_, url) => (url.search = '?x=3&y=4&z=5'), [ 'a', 'y', 'z' ], [ '1', '4', '5' ] ],
    [ 'href of the URL', 'a=1&b=2', (_, url) => (url.href = 'https://example.org/'), [ 'a' ], [ '1' ] ],
]) {
    const entries = keys.map((key, i) => `${key},${values[i]}`);

    assert.deepEqual(iterate(query, 'keys', modify), keys, `${message}: keys()`);
    assert.deepEqual(iterate(query, 'values', modify), values, `${message}: values()`);
    assert.deepEqual(iterate(query, 'entries', modify), entries, `${message}: entries()`);
}

const params = new URLSearchParams('a=1&b=2');
const seen = [];

for (const [ key ] of params) {
    seen.push(key);
    params.delete('b');
}

assert.deepEqual(seen, [ 'a' ], 'the object itself');

const iterator = params.keys();

assert.eq(iterator.next().value, 'a');
assert.eq(iterator.next().done, true);
params.append('c', '3');
assert.eq(iterator.next().value, 'c', 'append() after the end');
