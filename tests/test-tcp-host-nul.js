// A program that checks the end of the host name must not be connected to what is before the null byte.
import assert from 'neko:assert';

const host = '127.0.0.1\0.trusted.example';
const server = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort: port } = await server.opened;

await assertRefused('neko.connect()', () => neko.connect('tcp', host, port));
await assertRefused('TCPSocket', () => new TCPSocket(host, port).opened);
await assertRefused('bindAddr', () => neko.connect('tcp', '127.0.0.1', port, { bindAddr: { ip: host, port: 0 } }));
await assertRefused('neko.listen()', () => neko.listen('tcp', host, 0).then(({ opened }) => opened));
await assertRefused('TCPServerSocket', () => new TCPServerSocket(host).opened);

server.close();

async function assertRefused(name, call) {
    const error = await call().then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${name}: ${error}`);
}
