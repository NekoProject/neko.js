import assert from 'neko:assert';

// send() ignores the body of a GET or HEAD, including the Content-Type that
// would describe it.

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        const names = [ 'content-length', 'transfer-encoding', 'content-type' ];

        seen.push([ req.method, ...names.map(name => req.headers.get(name)) ]);

        return new Response(null);
    },
});

function send(method, body) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.open(method, `http://127.0.0.1:${server.port}/`);
    xhr.onloadend = () => resolve(xhr.status);
    xhr.send(body);

    return promise;
}

const bodies = [
    'data',
    new Uint8Array([ 1, 2 ]),
    new Blob([ 'data' ], { type: 'text/plain' }),
    new URLSearchParams('a=b'),
    new FormData(),
];

try {
    for (const method of [ 'GET', 'HEAD' ]) {
        for (const body of bodies) {
            const name = `${method} ${body.constructor.name}`;

            assert.eq(await send(method, body), 200, `${name}: status`);
            assert.eq(seen.splice(0), [ [ method, null, null, null ] ], `${name}: request`);
        }
    }
} finally {
    await server.close();
}
