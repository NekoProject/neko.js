import assert from 'neko:assert';

// send() without a request to send throws an InvalidStateError at once.

for (const body of [ undefined, 'data', new Blob([ 'data' ]) ]) {
    let error;

    try {
        new XMLHttpRequest().send(body);
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof DOMException, `DOMException (${error})`);
    assert.eq(error.name, 'InvalidStateError', 'name');
}
