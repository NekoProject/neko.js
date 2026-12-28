import assert from 'neko:assert';

// With a responseType of 'json', the response is null until the request is
// DONE, also if what has arrived so far is JSON by itself.

const { promise: read, resolve: onRead } = Promise.withResolvers();

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(new ReadableStream({
        async start(controller) {
            controller.enqueue(new TextEncoder().encode('12'));
            await read;
            controller.enqueue(new TextEncoder().encode('34'));
            controller.close();
        },
    })),
});

const { promise, resolve } = Promise.withResolvers();
const xhr = new XMLHttpRequest();
const seen = [];

xhr.responseType = 'json';
assert.eq(xhr.response, null, 'before open()');

xhr.onreadystatechange = () => seen.push([ xhr.readyState, xhr.response ]);
xhr.onprogress = () => {
    assert.eq(xhr.response, null, 'progress');
    onRead();
};
xhr.onloadend = resolve;

try {
    xhr.open('GET', `http://127.0.0.1:${server.port}/`);
    xhr.send();
    await promise;

    assert.deepEqual(seen, [
        [ xhr.OPENED, null ],
        [ xhr.HEADERS_RECEIVED, null ],
        [ xhr.LOADING, null ],
        [ xhr.DONE, 1234 ],
    ]);
} finally {
    await server.close();
}
