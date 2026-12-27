import assert from 'neko:assert';

// EventSource connects to the host behind the '@', without the user name, like Node.

let authorization;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        authorization = req.headers.get('authorization');

        return new Response('data: hello\n\n', { headers: { 'content-type': 'text/event-stream' } });
    },
});
const url = `http://user:password@127.0.0.1:${server.port}/`;
const source = new EventSource(url);

try {
    const { promise, resolve, reject } = Promise.withResolvers();

    source.onmessage = resolve;
    source.onerror = () => reject(new Error('the connection failed'));

    assert.eq((await promise).data, 'hello');
    assert.eq(source.url, url, 'the URL is the one given');
    assert.eq(authorization, null);
} finally {
    source.close();
    await server.close();
}
