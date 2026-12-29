// Two sockets that are connected to each other, for the tests of what every transport
// does the same way. `send(size)` sends that many bytes to `socket`.
import certPem from '../fixtures/server-cert.pem' with { type: 'text' };
import keyPem from '../fixtures/server-key.pem' with { type: 'text' };

export const transports = [ 'tcp', 'tls', 'pipe', 'udp' ];

let pipes = 0;

function pipeName() {
    const name = `neko-socket-pair-${neko.pid}-${pipes++}`;

    return navigator.userAgentData.platform === 'Windows' ? `\\\\?\\pipe\\${name}` : `${neko.tmpDir}/${name}.sock`;
}

export async function openSocketPair(transport) {
    const host = transport === 'pipe' ? pipeName() : '127.0.0.1';
    const server = await neko.listen(transport, host, 0, { cert: certPem, key: keyPem });
    const listening = await server.opened;
    const socket = await neko.connect(transport, host, listening.localPort, { verifyPeer: false });
    const opened = await socket.opened;

    if (transport === 'udp') {
        const writer = listening.writable.getWriter();
        const address = { remoteAddress: opened.localAddress, remotePort: opened.localPort };

        return {
            socket,
            ...opened,
            send: size => writer.write({ data: new Uint8Array(size), ...address }),
            close() {
                socket.close();
                server.close();
            },
        };
    }

    const { value: peer } = await listening.readable.getReader().read();
    const writer = (await peer.opened).writable.getWriter();

    return {
        socket,
        ...opened,
        send: size => writer.write(new Uint8Array(size)),
        close() {
            socket.close();
            peer.close();
            server.close();
        },
    };
}

// How a promise ends: its value, or the name of the error. A promise that is still
// pending after some seconds is 'pending', so that a hang fails the test.
export async function outcome(promise) {
    let timer;
    const late = new Promise(resolve => {
        timer = setTimeout(resolve, 5000, 'pending');
    });

    try {
        return await Promise.race([ promise, late ]);
    } catch (e) {
        return e.name;
    } finally {
        clearTimeout(timer);
    }
}
