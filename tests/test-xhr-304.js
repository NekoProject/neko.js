import assert from 'neko:assert';

// XMLHttpRequest reports a 304 with a load event, like any other status.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(null, { status: 304, headers: { etag: '"1"' } }),
});

const { promise, resolve } = Promise.withResolvers();
const xhr = new XMLHttpRequest();

xhr.open('GET', `http://127.0.0.1:${server.port}/`);
xhr.setRequestHeader('If-None-Match', '"1"');
xhr.onload = () => resolve('load');
xhr.onerror = () => resolve('error');
xhr.send();

assert.eq(await promise, 'load', 'event');
assert.eq(xhr.status, 304, 'status');
assert.eq(xhr.statusText, 'Not Modified', 'statusText');
assert.eq(xhr.getResponseHeader('etag'), '"1"', 'headers');

await server.close();
