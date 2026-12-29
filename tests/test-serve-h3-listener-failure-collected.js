// A server that couldn't start doesn't keep its handler. It did when it was the first use of the network in the
// program, because lws didn't tell that the vhost for HTTP/3 was gone.
import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const socket = await neko.listen('udp', '127.0.0.1', 0);
const { localPort: port } = await socket.opened;

function failToServe() {
    const handler = () => new Response();

    assert.throws(() => neko.serve({ port, listenIp: '127.0.0.1', tls: { cert, key }, http3: true, fetch: handler }));

    return new WeakRef(handler);
}

const handler = failToServe();

for (let i = 0; i < 100 && handler.deref(); i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    neko.engine.gc.run();
}

assert.eq(handler.deref(), undefined);

socket.close();
