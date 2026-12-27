import assert from 'neko:assert';

// open() throws a SyntaxError for a method that is not a token, which could
// otherwise write headers of its own, and a SecurityError for one the standard
// forbids. What open() was called with before stays.
// https://xhr.spec.whatwg.org/#the-open()-method

function openError(xhr, method) {
    try {
        xhr.open(method, 'http://127.0.0.1:1/');
    } catch (e) {
        assert.ok(e instanceof DOMException, `${JSON.stringify(method)}: DOMException (${e})`);

        return e.name;
    }
}

for (const method of [ '', ' ', 'a b', 'GET ', 'GET\n', 'GET / HTTP/1.1\r\nInjected: yes\r\nX:', 'G\0T', 'a/b', 'é' ]) {
    assert.eq(openError(new XMLHttpRequest(), method), 'SyntaxError', JSON.stringify(method));
}

for (const method of [ 'CONNECT', 'connect', 'TRACE', 'Trace', 'TRACK', 'track' ]) {
    assert.eq(openError(new XMLHttpRequest(), method), 'SecurityError', method);
}

const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: req => new Response(req.method) });

try {
    const xhr = new XMLHttpRequest();

    assert.eq(openError(xhr, 'a b'), 'SyntaxError', 'before open()');
    assert.eq(xhr.readyState, xhr.UNSENT, 'still not open');

    xhr.open('PUT', `http://127.0.0.1:${server.port}/`);
    assert.eq(openError(xhr, 'a b'), 'SyntaxError', 'after open()');
    assert.eq(xhr.readyState, xhr.OPENED, 'still open');

    const { promise, resolve } = Promise.withResolvers();

    xhr.onloadend = resolve;
    xhr.send();
    await promise;
    assert.eq(xhr.responseText, 'PUT', 'the request of the valid open()');
} finally {
    await server.close();
}
