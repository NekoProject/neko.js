import assert from 'neko:assert';

// Response.redirect() makes a 302 unless told otherwise, with the serialized URL as
// its Location. There is no base URL here for a relative one, as in Node.

const url = 'http://127.0.0.1/new';

for (const [ args, status ] of [ [ [], 302 ], [ [ undefined ], 302 ], [ [ 301 ], 301 ], [ [ 303 ], 303 ], [ [ 307 ], 307 ],
    [ [ 308 ], 308 ], [ [ '302' ], 302 ] ]) {
    const response = Response.redirect(url, ...args);

    assert.eq(response.status, status, `${args}: status`);
    assert.eq(response.headers.get('location'), url, `${args}: Location`);
    assert.eq(response.body, null, `${args}: body`);
}

assert.eq(Response.redirect(new URL(url)).headers.get('location'), url, 'a URL object');
assert.eq(Response.redirect('HTTP://Example.com/a b').headers.get('location'), 'http://example.com/a%20b', 'serialized');

for (const status of [ 200, 304, 0, 999, null, 'x' ]) {
    assert.throws(() => Response.redirect(url, status), RangeError, `status ${status}`);
}

for (const invalid of [ '/new', '', 'http://', undefined ]) {
    assert.throws(() => Response.redirect(invalid), TypeError, `URL ${invalid}`);
}
