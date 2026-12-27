import assert from 'neko:assert';

// request.url is what the URL class makes of the URL, as in Node.

for (const [ url, serialized ] of [
    [ 'http://example.com', 'http://example.com/' ],
    [ 'HTTP://EXAMPLE.com:80/a/../b c', 'http://example.com/b%20c' ],
    [ ' http://example.com/a\r\nb\t', 'http://example.com/ab' ],
    [ 'http://example.com\\a#b', 'http://example.com/a#b' ],
]) {
    const request = new Request(url);

    assert.eq(request.url, serialized, JSON.stringify(url));
    assert.eq(new Request(request).url, serialized, `${JSON.stringify(url)}: from another Request`);
    assert.eq(request.clone().url, serialized, `${JSON.stringify(url)}: clone()`);
}

for (const url of [ '/a', 'http://a b/', 'http://[::1/' ]) {
    for (const input of [ url, () => new Request(url) ]) {
        let error;

        try {
            await fetch(typeof input === 'function' ? input() : input);
        } catch (e) {
            error = e;
        }

        assert.ok(error instanceof TypeError, `${url}: fetch fails with a TypeError (${error})`);
    }
}
