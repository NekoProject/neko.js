import assert from 'neko:assert';

// A Request can't be made from one whose body was used, unless it gets a body of
// its own. fetch() makes one, too, so it sends no request with an empty body.

const url = 'http://127.0.0.1/';
const init = { method: 'POST', body: 'old' };

async function used(url) {
    const request = new Request(url, init);
    const reader = request.body.getReader();

    await reader.read();
    reader.releaseLock();

    return request;
}

const request = await used(url);

assert.throws(() => new Request(request), TypeError, 'from a used Request');
assert.eq(await new Request(request, { body: 'new' }).text(), 'new', 'with a body of its own');

let requests = 0;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => {
        requests++;

        return new Response('ok');
    },
});

try {
    const error = await fetch(await used(`http://127.0.0.1:${server.port}/`)).catch(e => e);

    assert.ok(error instanceof TypeError, `fetch() gives ${error}`);
    assert.eq(requests, 0, 'nothing was sent');
} finally {
    await server.close();
}

// One that could not be made leaves the other as it was.
const source = new Request(url, init);

assert.throws(() => new Request(source, { method: 'GET' }), TypeError, 'GET with a body');
assert.eq(source.bodyUsed, false, 'not used');
assert.eq(await source.text(), 'old', 'still there');
