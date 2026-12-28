import assert from 'neko:assert';

// With a responseType of 'blob', the response of a completed request is a Blob.

const bytes = new Uint8Array(256 * 1024).map((_, i) => i * 7);

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(request) {
        switch (new URL(request.url).pathname) {
            case '/text': return new Response('abc', { headers: { 'Content-Type': 'text/plain' } });
            case '/bytes': return new Response(bytes, { headers: { 'Content-Type': 'image/png' } });
            case '/empty': return new Response('', { headers: { 'Content-Type': 'text/css' } });
            case '/204': return new Response(null, { status: 204 });
            default: return new Response('missing', { status: 404, headers: { 'Content-Type': 'text/html' } });
        }
    }
});

function send(xhr, url) {
    const { promise, resolve } = Promise.withResolvers();

    xhr.onloadend = resolve;
    xhr.open('GET', url);
    xhr.send();

    return promise;
}

const base = `http://127.0.0.1:${server.port}`;
const xhr = new XMLHttpRequest();
const early = [];

xhr.responseType = 'blob';
assert.eq(xhr.response, null, 'null before open()');

xhr.onreadystatechange = xhr.onprogress = () => {
    if (xhr.readyState !== xhr.DONE) {
        early.push(xhr.response);
    }
};

try {
    await send(xhr, `${base}/text`);

    const first = xhr.response;

    assert.ok(first instanceof Blob, 'a Blob');
    assert.eq(first.size, 3, 'size');
    assert.eq(first.type, 'text/plain', 'type');
    assert.eq(await first.text(), 'abc', 'content');
    assert.ok(xhr.response === first, 'the same Blob every time');

    await send(xhr, `${base}/bytes`);

    assert.ok(xhr.response !== first, 'another Blob for the next request');
    assert.eq(xhr.response.type, 'image/png', 'type of the next request');
    assert.deepEqual(await xhr.response.bytes(), bytes, 'bytes');
    assert.eq(await first.text(), 'abc', 'the first Blob is unchanged');

    await send(xhr, `${base}/empty`);

    assert.ok(xhr.response instanceof Blob, 'a Blob for an empty body');
    assert.eq(xhr.response.size, 0, 'size of an empty body');
    assert.eq(xhr.response.type, 'text/css', 'type of an empty body');

    await send(xhr, `${base}/204`);

    assert.eq(xhr.status, 204, 'status without a body');
    assert.eq(xhr.response.size, 0, 'size without a body');

    await send(xhr, `${base}/404`);

    assert.eq(xhr.status, 404, 'status of an error response');
    assert.eq(await xhr.response.text(), 'missing', 'content of an error response');

    assert.ok(early.length > 0, 'response was read before DONE');
    assert.ok(early.every(response => response === null), 'null before DONE');
} finally {
    await server.close();
}
