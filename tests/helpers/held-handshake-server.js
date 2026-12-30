// neko.serve over TLS, HTTP/1.1 only unless `alpn` says otherwise, answering each
// request with "ok <path>", behind a TCP relay that holds back what the server
// sends on the first connection until release(). Requests made meanwhile wait on
// that connection, since the server may turn out to speak HTTP/2, which they
// could share. Each answer also waits for beforeReply(), if given.
//
// `connections` counts the connections of the client, `paths` lists what the
// server was asked for, and `handshaking` settles once there is something held.
import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

export async function startHeldHandshakeServer(alpn = [ 'http/1.1' ], beforeReply) {
    const { promise: handshaking, resolve: onHeld } = Promise.withResolvers();
    const { promise: released, resolve: release } = Promise.withResolvers();
    const state = { connections: 0, paths: [], handshaking, release };
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, alpn },
        fetch: async req => {
            const { pathname } = new URL(req.url);

            state.paths.push(pathname);
            await beforeReply?.();

            return new Response(`ok ${pathname}`);
        },
    });
    const front = await neko.listen('tcp', '127.0.0.1', 0);
    const { readable, localPort } = await front.opened;

    async function relay(socket, hold) {
        const client = await socket.opened;
        const upstream = await neko.connect('tcp', '127.0.0.1', server.port);
        const back = await upstream.opened;
        const toClient = client.writable.getWriter();

        client.readable.pipeTo(back.writable).catch(() => {});

        for await (const data of back.readable) {
            if (hold) {
                onHeld();
                await released;
            }

            await toClient.write(data);
        }

        await toClient.close();
    }

    (async () => {
        for await (const socket of readable) {
            relay(socket, state.connections++ === 0).catch(() => {});
        }
    })().catch(() => {});

    return {
        base: `https://127.0.0.1:${localPort}`,
        state,
        close: async () => {
            release();
            await front.close();
            await server.close();
        },
    };
}
