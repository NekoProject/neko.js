/** A TCP server on 127.0.0.1 that takes every connection and says nothing. */
export async function startSilentServer() {
    const server = await neko.listen('tcp', '127.0.0.1', 0);
    const { readable, localPort: port } = await server.opened;
    const sockets = [];

    (async () => {
        for await (const socket of readable) {
            sockets.push(socket);
        }
    })().catch(() => {});

    return { port, close: () => [ server, ...sockets ].forEach(s => s.close()) };
}
