import assert from 'neko:assert';

// open() throws a SyntaxError for a URL that can't be parsed, a relative one among
// them, and leaves the request as it was.

const xhr = new XMLHttpRequest();

for (const url of [ '/a', '', 'http://a b/', 'http://a:99999/' ]) {
    let error;

    try {
        xhr.open('GET', url);
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof DOMException, `'${url}' throws a DOMException (${error})`);
    assert.eq(error.name, 'SyntaxError', `'${url}' is a SyntaxError`);
    assert.eq(xhr.readyState, XMLHttpRequest.UNSENT, `'${url}': still UNSENT`);
}
