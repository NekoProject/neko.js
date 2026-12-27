import assert from 'neko:assert';

// A module URL that can't be parsed is a TypeError, before any request.

for (const url of [ 'http://a b/x.js', 'https://a:99999/x.js' ]) {
    let error;

    try {
        await import(url);
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof TypeError, `${url}: TypeError (${error})`);
}
