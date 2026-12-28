import assert from 'neko:assert';

// Only the first question mark separates the query. The next one belongs to the first name.

for (const [ search, serialized, entries ] of [
    [ '?a=b', 'a=b', [ [ 'a', 'b' ] ] ],
    [ '??a=b', '%3Fa=b', [ [ '?a', 'b' ] ] ],
    [ '???a=b', '%3F%3Fa=b', [ [ '??a', 'b' ] ] ],
    [ '??', '%3F=', [ [ '?', '' ] ] ],
    [ '?', '', [] ],
    [ '?&?a=b', '%3Fa=b', [ [ '?a', 'b' ] ] ],
]) {
    const check = (params, message) => {
        assert.eq(String(params), serialized, `${message} ${search}`);
        assert.deepEqual([ ...params ], entries, `${message} ${search}`);
    };

    check(new URLSearchParams(search), 'constructor');
    check(new URL(`https://example.org/${search}`).searchParams, 'searchParams');

    const url = new URL('https://example.org/?c=d');
    const { searchParams } = url;

    url.search = search;
    check(searchParams, 'after setting search');

    url.search = '';
    url.href = `https://example.org/${search}`;
    check(searchParams, 'after setting href');
}

const url = new URL('https://example.org/??a=b');

url.searchParams.append('c', 'd');
assert.eq(url.href, 'https://example.org/?%3Fa=b&c=d', 'a change to searchParams keeps the name');
