import assert from 'neko:assert';

// open() uppercases the methods the standard lists.
// https://fetch.spec.whatwg.org/#concept-method-normalize

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        seen.push(`${req.method} ${await req.text()}`);

        return new Response(null);
    },
});

function send(method) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.open(method, `http://127.0.0.1:${server.port}/`);
    xhr.timeout = 5000;
    xhr.onload = () => resolve('load');
    xhr.onerror = () => resolve('error');
    xhr.ontimeout = () => resolve('timeout');
    xhr.send('data');

    return promise;
}

const expected = {
    get: 'GET ',
    head: 'HEAD ',
    delete: 'DELETE data',
    options: 'OPTIONS data',
    post: 'POST data',
    pUt: 'PUT data',
};

try {
    for (const [ method, received ] of Object.entries(expected)) {
        assert.eq(await send(method), 'load', `${method}: event`);
        assert.eq(seen.splice(0), [ received ], `${method}: request`);
    }
} finally {
    await server.close();
}
