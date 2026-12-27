import assert from 'neko:assert';

// XMLHttpRequest fails if the body is not what its Content-Encoding says.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response('not compressed', { headers: { 'content-encoding': 'gzip' } }),
});

try {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();
    const events = [];

    for (const type of [ 'load', 'error', 'loadend' ]) {
        xhr.addEventListener(type, () => events.push(type));
    }

    xhr.open('GET', `http://127.0.0.1:${server.port}/`);
    xhr.addEventListener('loadend', resolve);
    xhr.send();
    await promise;

    assert.deepEqual(events, [ 'error', 'loadend' ]);
} finally {
    await server.close();
}
