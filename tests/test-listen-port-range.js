// Local ports used to be cut to 16 bits, so a socket got another port than the one asked for.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const host = '127.0.0.1';

async function assertOutOfRange(promise, description) {
    const error = await promise.then(() => null, e => e);

    assert.eq(String(error), 'TypeError: port must be an integer between 0 and 65535', description);
}

for (const transport of [ 'tcp', 'tls', 'udp' ]) {
    const server = await neko.listen(transport, host, 0, { cert, key });
    const { localPort } = await server.opened;

    for (const port of [ 65536, -1, 1024.5, NaN, '65536', 'x' ]) {
        await assertOutOfRange(neko.listen(transport, host, port, { cert, key }), `listen, ${transport}, ${port}`);
        await assertOutOfRange(neko.connect(transport, host, localPort, { bindAddr: { ip: host, port } }),
            `bindAddr, ${transport}, ${port}`);
    }

    server.close();

    for (const port of [ undefined, null, '0' ]) {
        const anyPort = await neko.listen(transport, host, port, { cert, key });

        assert.ok((await anyPort.opened).localPort > 0, `listen, ${transport}, ${port}`);
        anyPort.close();
    }
}
