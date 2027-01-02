// neko.serve over HTTP/3 with a UDP relay in front of it, so tests can see and
// hold back the packets of a QUIC connection.
//
// relay.toServer counts the packets of the client; relay.holdToClient = true
// drops what the server sends, relay.holdToServer = true what the client does.
// relay.ports has the UDP port of the client for each connection it made.
// relay.overTcp counts the requests that did not come over HTTP/3, but over HTTP/1.1.
// fetch(path, init) goes over HTTP/3, as any request to base does.
// closedByClient(signal) resolves once the client has closed its connections, 5 s
// after the last request. It silences the server, which would close them
// otherwise; the client gives up on a silent server only after 15 s or more.
//
// closeFirst: the first connection does not get to neko.serve, but is closed
// with its first request on the way, or left without an answer, or answered by
// a function, see closing-quic-server.js for the values, and for credit.
// closeCount: how many connections that is done to, not only the first.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };
import { closingQuicServer } from './closing-quic-server.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// The port is free once the client has closed its socket. Until then, Windows
// answers with EACCES.
async function inUse(port) {
    try {
        (await neko.listen('udp', '127.0.0.1', port)).close();

        return false;
    } catch (e) {
        if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') {
            throw e;
        }

        return true;
    }
}

export async function serveH3ThroughRelay(handler, { closeFirst, closeCount = 1, credit } = {}) {
    const relay = { toServer: 0, holdToClient: false, holdToServer: false, ports: [], overTcp: 0 };
    const front = await neko.listen('udp', '127.0.0.1', 0);
    const { readable, writable, localPort } = await front.opened;
    const server = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key }, http3: true, fetch: handler });
    // Says where HTTP/3 is, for its own origin: the server above would name its
    // own port. Only over HTTP/1.1 does "Connection: close" have the next request
    // make a new connection, which is when lws goes to HTTP/3.
    const origin = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, alpn: [ 'http/1.1' ] },
        fetch() {
            relay.overTcp++;

            return new Response('ok', { headers: { 'alt-svc': `h3=":${localPort}"; ma=86400` } });
        },
    });
    const toClient = writable.getWriter();
    const backs = new Map(); // a socket to the server for each address of the client
    let closed = false;

    async function connectBack(remoteAddress, remotePort) {
        const socket = await neko.connect('udp', '127.0.0.1', server.port);
        const streams = await socket.opened;

        (async () => {
            for await (const { data } of streams.readable) {
                if (!relay.holdToClient) {
                    toClient.write({ data, remoteAddress, remotePort }).catch(() => {});
                }
            }
        })().catch(() => {});

        return { socket, writer: streams.writable.getWriter() };
    }

    (async () => {
        for await (const { data, remoteAddress, remotePort } of readable) {
            if (!backs.has(remotePort)) {
                relay.ports.push(remotePort);
            }

            if (closeFirst && backs.size < closeCount && !backs.has(remotePort)) {
                const send = datagram => closed || toClient.write({ data: datagram, remoteAddress, remotePort });

                backs.set(remotePort, { writer: closingQuicServer(closeFirst, send, credit) });
            } else if (!backs.has(remotePort)) {
                backs.set(remotePort, connectBack(remoteAddress, remotePort));
            }

            const { writer } = await backs.get(remotePort);

            if (closed) {
                continue;
            }

            relay.toServer++;

            if (!relay.holdToServer) {
                writer.write({ data }).catch(() => {});
            }
        }
    })().catch(() => {});

    const base = `https://127.0.0.1:${origin.port}`;

    await (await fetch(base, { allowInsecure: true, headers: { Connection: 'close' } })).text();
    relay.overTcp = 0;

    return {
        relay,
        base,
        fetch: (path, init) => fetch(base + path, { ...init, allowInsecure: true }),
        async closedByClient(signal) {
            // the client is not to miss what acknowledges its last packets
            await sleep(500);
            relay.holdToClient = true;

            for (const port of relay.ports) {
                while (await inUse(port)) {
                    signal.throwIfAborted();
                    await sleep(100);
                }
            }
        },
        async close() {
            await Promise.all([ server.close(), origin.close() ]);

            // A datagram must not go to a closed socket. The client may still
            // send some, and closing-quic-server.js still answer.
            closed = true;
            await toClient.close().catch(() => {});
            front.close();

            for (const back of backs.values()) {
                const { socket, writer } = await back;

                if (socket) {
                    await writer.close().catch(() => {});
                    socket.close();
                }
            }
        },
    };
}
