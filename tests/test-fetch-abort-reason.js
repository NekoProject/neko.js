// An aborted fetch() rejects with signal.reason itself, whichever phase the
// abort lands in, so that a caller can tell a timeout from a cancellation.
import assert from 'tjs:assert';

const encoder = new TextEncoder();
const never = new Promise(() => {});

const server = tjs.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        if (new URL(req.url).pathname === '/headers') {
            return never;
        }

        return new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(encoder.encode('a'));
            },
        }));
    },
});

const headersUrl = `http://127.0.0.1:${server.port}/headers`;
const bodyUrl = `http://127.0.0.1:${server.port}/body`;

async function rejection(promise, label) {
    try {
        await promise;
    } catch (e) {
        return e;
    }

    assert.fail(`${label}: should reject`);
}

// Already aborted.
{
    const signal = AbortSignal.abort(new Error('mine'));

    assert.is(await rejection(fetch(headersUrl, { signal }), 'already aborted'), signal.reason, 'already aborted');
}

// Aborted in the same tick, before the connection is opened. The request body
// stream is cancelled with the reason too.
{
    const ac = new AbortController();
    const reason = new Error('mine');
    const { promise: cancelled, resolve: onCancel } = Promise.withResolvers();
    const body = new ReadableStream({ cancel: onCancel });
    const p = fetch(headersUrl, { method: 'POST', body, duplex: 'half', signal: ac.signal });

    ac.abort(reason);
    assert.is(await rejection(p, 'same tick'), reason, 'same tick');
    assert.is(await cancelled, reason, 'same tick: request body cancelled with the reason');
}

// Aborted while waiting for the response headers.
{
    const signal = AbortSignal.timeout(200);
    const error = await rejection(fetch(headersUrl, { signal }), 'headers, timeout');

    assert.is(error, signal.reason, 'headers, timeout');
    assert.eq(error.name, 'TimeoutError', 'headers, timeout: TimeoutError');
}

{
    const ac = new AbortController();
    const reason = new Error('mine');

    setTimeout(() => ac.abort(reason), 200);
    assert.is(await rejection(fetch(headersUrl, { signal: ac.signal }), 'headers, abort(reason)'), reason,
        'headers, abort(reason)');
}

// The reason can be any value, not only an Error.
{
    const ac = new AbortController();

    setTimeout(() => ac.abort(null), 200);
    assert.is(await rejection(fetch(headersUrl, { signal: ac.signal }), 'headers, abort(null)'), null,
        'headers, abort(null)');
}

// Aborted while reading the response body.
{
    const ac = new AbortController();
    const reason = new Error('mine');
    const response = await fetch(bodyUrl, { signal: ac.signal });
    const text = rejection(response.text(), 'body');

    setTimeout(() => ac.abort(reason), 200);
    assert.is(await text, reason, 'body');
}

await server.close();
