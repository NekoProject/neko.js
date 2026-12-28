import assert from 'neko:assert';

const server = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort } = await server.opened;

async function connectError(transport, options) {
    try {
        const socket = await neko.connect(transport, '127.0.0.1', localPort, options);

        socket.close();
    } catch (error) {
        return error;
    }
}

for (const transport of [ 'tcp', 'tls' ]) {
    // 192.0.2.0/24 is reserved for documentation, so no interface has this address.
    const foreign = { ip: '192.0.2.1', port: 0 };
    const notLocal = await connectError(transport, { bindAddr: foreign });

    assert.eq(notLocal?.code, 'EADDRNOTAVAIL', `${transport}: an address of another machine`);

    const inUse = await connectError(transport, { bindAddr: { ip: '127.0.0.1', port: localPort } });

    assert.eq(inUse?.code, 'EADDRINUSE', `${transport}: a port that is in use`);

    const aborted = await connectError(transport, { bindAddr: foreign, signal: AbortSignal.abort() });

    assert.eq(aborted?.name, 'AbortError', `${transport}: an aborted signal comes first`);
}

server.close();
