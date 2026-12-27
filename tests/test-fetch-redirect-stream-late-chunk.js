import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A server may answer 303 before it has the whole body. A chunk the stream
// produces after that belongs to the first request, and must not be sent as the
// body of the GET that follows.
//
// It would be if it arrived before the GET's headers are written, so the
// redirect goes through a proxy that holds the TLS handshake back until then.
// The first request is over h2 because there the early answer doesn't end the
// connection. The GET is over h1, where its headers tell whether it has a body:
// neko.serve doesn't show the body of a GET.

const following = Promise.withResolvers();
const lateRead = Promise.withResolvers();
let seen;
const target = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'http/1.1' ] },
    fetch: req => {
        seen = [ req.method, req.headers.get('content-length'), req.headers.get('transfer-encoding') ];

        return new Response('ok');
    },
});
const start = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response(null, {
        status: 303,
        headers: { location: `https://127.0.0.1:${localPort}/` },
    }),
});
const proxy = await neko.listen('tcp', '127.0.0.1', 0);
const { readable: connections, localPort } = await proxy.opened;

async function proxyOnce() {
    const { value: client } = await connections.getReader().read();

    following.resolve();
    await lateRead.promise;

    const upstream = await neko.connect('tcp', '127.0.0.1', target.port);
    const a = await client.opened;
    const b = await upstream.opened;

    // Either side may just drop its connection at the end.
    a.readable.pipeTo(b.writable).catch(() => {});
    b.readable.pipeTo(a.writable).catch(() => {});
}

const chunks = [ 'first', 'late' ];
const body = new ReadableStream({
    async pull(controller) {
        const chunk = chunks.shift();

        if (!chunk) {
            controller.close();

            return;
        }

        if (chunk === 'late') {
            await following.promise;
            setTimeout(lateRead.resolve, 100);
        }

        controller.enqueue(new TextEncoder().encode(chunk));
    },
}, { highWaterMark: 0 });

try {
    const [ r ] = await Promise.all([
        fetch(`https://127.0.0.1:${start.port}/`, {
            method: 'POST',
            body,
            duplex: 'half',
            allowInsecure: true,
            signal: AbortSignal.timeout(10000),
        }),
        proxyOnce(),
    ]);

    assert.eq(await r.text(), 'ok', 'redirect followed');
    assert.eq(seen, [ 'GET', null, null ], 'GET without a body');
} finally {
    proxy.close();
    await start.close();
    await target.close();
}
