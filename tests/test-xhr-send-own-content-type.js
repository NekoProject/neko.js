import assert from 'neko:assert';

// A Content-Type the caller set is the only one that is sent, whatever the body.

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        seen.push(req.headers.get('content-type'));

        return new Response(null);
    },
});
const url = `http://127.0.0.1:${server.port}/`;

function send(xhr, body) {
    const { promise, resolve } = Promise.withResolvers();

    xhr.onloadend = resolve;
    xhr.send(body);

    return promise;
}

const bodies = [
    'data',
    new ArrayBuffer(4),
    new Uint8Array(4),
    new Blob([ 'data' ], { type: 'x/y' }),
    new URLSearchParams('a=b'),
    new FormData(),
];

try {
    const xhr = new XMLHttpRequest();

    for (const body of bodies) {
        xhr.open('POST', url);
        xhr.setRequestHeader('content-TYPE', 'image/png');
        await send(xhr, body);
        assert.eq(seen.splice(0), [ 'image/png' ], body.constructor.name);
    }

    xhr.open('POST', url);
    await send(xhr, 'data');
    assert.eq(seen.splice(0), [ 'text/plain;charset=UTF-8' ], 'open() forgets the one set before');
} finally {
    await server.close();
}
