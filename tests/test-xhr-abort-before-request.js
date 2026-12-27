import assert from 'neko:assert';

// abort() between send() and the request going out: from a loadstart listener,
// or while a Blob is read. It ends with abort and loadend and nothing is sent.

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        seen.push(await req.text());

        return new Response(null);
    },
});
const url = `http://127.0.0.1:${server.port}/`;

function open(events) {
    const xhr = new XMLHttpRequest();

    xhr.open('POST', url);

    for (const type of [ 'loadstart', 'load', 'error', 'abort', 'loadend' ]) {
        xhr.addEventListener(type, () => events.push(type));
    }

    return xhr;
}

try {
    for (const body of [ 'aborted', new Blob([ 'aborted' ]) ]) {
        const events = [];
        const xhr = open(events);

        xhr.onloadstart = () => xhr.abort();
        xhr.send(body);
        assert.eq(events, [ 'loadstart', 'abort', 'loadend' ], `${body.constructor.name}: from loadstart`);
        assert.eq(xhr.readyState, xhr.UNSENT, 'readyState');
    }

    const events = [];
    const xhr = open(events);

    // The next request is not taken for the one that was aborted.
    const { promise, resolve } = Promise.withResolvers();

    xhr.onabort = () => {
        xhr.onabort = null;
        xhr.open('POST', url);
        xhr.send('next');
        xhr.onload = resolve;
    };
    xhr.send(new Blob([ 'aborted' ]));
    xhr.abort();
    await promise;
    assert.eq(events, [ 'loadstart', 'abort', 'loadstart', 'loadend', 'load' ], 'aborted, and used again');
    assert.eq(seen, [ 'next' ], 'only the last request was sent');
} finally {
    await server.close();
}
