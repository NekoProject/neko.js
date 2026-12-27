// A program can keep the event loop busy for longer than a connection may take. The
// server accepted it long ago when the loop gets to look, so that is no timeout.

import assert from 'neko:assert';

const BUSY_MS = 11_000; // the limit for a connection is 10 s

// Not neko.serve: it does not wait that long for a request.
const worker = new Worker(URL.createObjectURL(new Blob([ `
    const server = await neko.listen('tcp', '127.0.0.1', 0);
    const { readable, localPort } = await server.opened;

    postMessage(localPort);

    for await (const socket of readable) {
        const streams = await socket.opened;

        await streams.readable.getReader().read();
        await streams.writable.getWriter().write(
            new TextEncoder().encode('HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\n\\r\\nok'));
    }
` ])));
const port = await new Promise((resolve, reject) => {
    worker.onmessage = e => resolve(e.data);
    worker.onerror = reject;
});

const response = fetch(`http://127.0.0.1:${port}/`);

// It connects now, but the loop has not looked at the socket yet.
await new Promise(resolve => setTimeout(resolve, 0));

const start = performance.now();

while (performance.now() - start < BUSY_MS);

assert.eq(await (await response).text(), 'ok');

worker.terminate();
