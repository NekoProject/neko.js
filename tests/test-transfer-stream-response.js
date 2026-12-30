import assert from 'neko:assert';
import path from 'neko:path';

// The body of a Response and the stream of a Blob can be sent to a Worker.

const text = 'some text\n'.repeat(20000);
const server = neko.serve({ port: 0, fetch: () => new Response(text) });
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'transfer-stream-worker.js'));

function readInWorker(readable) {
    return new Promise(resolve => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.postMessage({ readable }, [ readable ]);
    });
}

try {
    const response = await fetch(`http://127.0.0.1:${server.port}/`);

    assert.eq(await readInWorker(response.body), text);
    assert.ok(response.bodyUsed, 'the body is used');

    assert.eq(await readInWorker(new Blob([ text ]).stream()), text);
} finally {
    worker.terminate();
    await server.close();
}
