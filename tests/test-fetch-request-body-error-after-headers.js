// When the request body stream fails after the response headers arrived, reading
// the response body fails with the reason.
import assert from 'neko:assert';

const encoder = new TextEncoder();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode('early'));
        },
    })),
});

// Sends one chunk, then does `next` once the response headers are in.
async function readResponse(next) {
    const headers = Promise.withResolvers();
    let first = true;
    const body = new ReadableStream({
        async pull(controller) {
            if (first) {
                first = false;
                controller.enqueue(encoder.encode('x'));

                return;
            }

            await headers.promise;
            next(controller);
        },
    });
    const response = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', duplex: 'half', body });

    headers.resolve();

    try {
        await response.text();
    } catch (e) {
        return e;
    }

    assert.fail('reading the response body should fail');
}

try {
    const cause = new Error('body broke');
    const failed = await readResponse(() => {
        throw cause;
    });

    assert.ok(failed instanceof TypeError, 'failed stream: TypeError');
    assert.is(failed.cause, cause, 'failed stream: cause');

    const badChunk = await readResponse(controller => controller.enqueue('not bytes'));

    assert.ok(badChunk instanceof TypeError, 'bad chunk: TypeError');
    assert.ok(badChunk.message.includes('Uint8Array'), 'bad chunk: says why');
} finally {
    await server.close();
}
