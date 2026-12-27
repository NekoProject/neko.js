import assert from 'neko:assert';

// There is no base URL, so a relative one is invalid as well. Node has the same message.

for (const url of [ '/a', '', 'http://', 'http://a b/', 'http://[::1/', 'http://x:99999/' ]) {
    let error;

    try {
        new Request(url);
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof TypeError, `new Request(${JSON.stringify(url)}) throws a TypeError (${error})`);
    assert.eq(error.message, `Failed to parse URL from ${url}`);

    const reason = await fetch(url).then(() => null, e => e);

    assert.ok(reason instanceof TypeError, `fetch(${JSON.stringify(url)}) rejects with a TypeError (${reason})`);
}
