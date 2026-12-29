// The second server used to start, but never got a request: the first one answered them all.
import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const inUse = { code: 'EADDRINUSE', message: 'EADDRINUSE: address already in use' };
const tls = { cert, key };
const serve = (port, options) => neko.serve({ port, listenIp: '127.0.0.1', fetch: () => new Response('ok'), ...options });

for (const options of [ {}, { tls }, { tls, http3: true } ]) {
    await using server = serve(0, options);

    for (const other of [ {}, { tls }, { tls, http3: true } ]) {
        assert.throws(() => serve(server.port, other), inUse);
    }

    const scheme = options.tls ? 'https' : 'http';
    const response = await fetch(`${scheme}://127.0.0.1:${server.port}/`, { allowInsecure: true });

    assert.eq(await response.text(), 'ok', 'the first server goes on');
}

// Without a request: Windows keeps the port for a while if there was a connection.
const first = serve(0);

await first.close();

const second = serve(first.port);

assert.eq(second.port, first.port, 'a closed server leaves its port to others');

await second.close();
