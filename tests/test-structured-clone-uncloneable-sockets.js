import certPem from './fixtures/server-cert.pem' with { type: 'text' };
import keyPem from './fixtures/server-key.pem' with { type: 'text' };
import { assertUncloneable } from './helpers/uncloneable.js';

const pipe = navigator.userAgentData.platform === 'Windows'
    ? `\\\\?\\pipe\\neko-uncloneable-${neko.pid}`
    : `${neko.tmpDir}/neko-uncloneable-${neko.pid}.sock`;
const sockets = {
    TCPServerSocket: new TCPServerSocket('127.0.0.1'),
    TLSServerSocket: new TLSServerSocket('127.0.0.1', { cert: certPem, key: keyPem }),
    PipeServerSocket: new PipeServerSocket(pipe),
    UDPSocket: new UDPSocket({ localAddress: '127.0.0.1' }),
};

for (const [ name, socket ] of Object.entries(sockets)) {
    assertUncloneable(socket, name);
}

const { multicastController } = await sockets.UDPSocket.opened;
const { localPort, readable } = await sockets.TCPServerSocket.opened;
const { localPort: tlsPort } = await sockets.TLSServerSocket.opened;

await sockets.PipeServerSocket.opened;
assertUncloneable(multicastController, 'MulticastController');

const clients = {
    TCPSocket: new TCPSocket('127.0.0.1', localPort),
    TLSSocket: new TLSSocket('127.0.0.1', tlsPort, { verifyPeer: false }),
    PipeSocket: new PipeSocket(pipe),
};

for (const [ name, socket ] of Object.entries(clients)) {
    assertUncloneable(socket, name);
    await socket.opened;
}

const { value: accepted } = await readable.getReader().read();

assertUncloneable(accepted, 'TCPSocket');

for (const socket of [ accepted, ...Object.values(clients), ...Object.values(sockets) ]) {
    await socket.close();
}
