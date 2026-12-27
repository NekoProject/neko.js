import assert from 'neko:assert';

// send() fires loadstart before it returns, whatever the body.

const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response(null) });

const bodies = {
    none: undefined,
    string: 'data',
    ArrayBuffer: new ArrayBuffer(4),
    Blob: new Blob([ 'data' ]),
    FormData: new FormData(),
};

try {
    for (const [ name, body ] of Object.entries(bodies)) {
        const { promise, resolve } = Promise.withResolvers();
        const events = [];
        const xhr = new XMLHttpRequest();

        xhr.open('POST', `http://127.0.0.1:${server.port}/`);

        for (const type of [ 'loadstart', 'load', 'error', 'loadend' ]) {
            xhr.addEventListener(type, () => events.push(type));
        }

        xhr.onloadend = resolve;
        xhr.send(body);
        events.push('send() returned');
        await promise;
        assert.eq(events, [ 'loadstart', 'send() returned', 'load', 'loadend' ], name);
    }
} finally {
    await server.close();
}
