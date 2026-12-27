import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// When a request is aborted, the stream it takes its body from is told why, so that
// whoever makes the body can stop: before the request, on its way, or during the
// upload, when the stream is locked and the caller can't cancel it.

const { promise: never } = Promise.withResolvers();
let onUpload;

async function handler(req) {
    await req.body.getReader().read();
    onUpload();

    return never;
}

const servers = [
    neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: handler }),
    neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ 'h2' ] }, fetch: handler }),
];
const urls = [ `http://127.0.0.1:${servers[0].port}/`, `https://127.0.0.1:${servers[1].port}/` ];

// when: 'before' the request, 'at once' after it, or 'later', once the server has some of the body
async function abort(when, request, { interval, cancel } = {}) {
    const controller = new AbortController();
    const uploading = new Promise(resolve => {
        onUpload = resolve;
    });
    const reasons = [];
    let pulls = 0;

    const body = new ReadableStream({
        async pull(c) {
            if (++pulls > 1) {
                await (interval ? new Promise(resolve => setTimeout(resolve, interval)) : never);
            }

            c.enqueue(new Uint8Array(10));
        },
        cancel(reason) {
            reasons.push(reason);

            return cancel?.();
        },
    });

    if (when === 'before') {
        controller.abort('stop');
    }

    const promise = request({ method: 'POST', body, duplex: 'half', signal: controller.signal, allowInsecure: true });

    if (when === 'later') {
        await uploading;
    }

    controller.abort('stop');

    const pullsThen = pulls;

    assert.eq(await promise.then(() => 'a response', e => e), 'stop', 'fetch() rejects with the reason');
    await new Promise(resolve => setTimeout(resolve, 5 * (interval ?? 1)));
    assert.deepEqual(reasons, [ 'stop' ], 'the stream is cancelled once, with the reason');
    assert.ok(pulls <= pullsThen + 1, 'nothing more is asked of it');
}

try {
    for (const url of urls) {
        for (const when of [ 'before', 'at once', 'later' ]) {
            await abort(when, init => fetch(url, init));
            await abort(when, init => fetch(new Request(url, init), { allowInsecure: true }));
            await abort(when, init => fetch(url, init), { interval: 10 });
            await abort(when, init => fetch(url, init), {
                cancel() {
                    throw new Error('from cancel()');
                },
            });
        }
    }

    await abort('before', init => fetch('data:,x', init));

    // A file is closed then, and not only when it is collected.
    const file = await neko.open(path.join(import.meta.dirname, 'fixtures', 'ca.pem'), 'r');

    await fetch(urls[0], { method: 'POST', body: file.readable, duplex: 'half', signal: AbortSignal.abort() })
        .then(() => assert.fail('a response'), () => {});

    const deadline = Date.now() + 5000;

    while (await file.stat().then(() => true, () => false)) {
        assert.ok(Date.now() < deadline, 'the file is closed');
        await new Promise(resolve => setTimeout(resolve, 10));
    }
} finally {
    await Promise.all(servers.map(server => server.close()));
}
