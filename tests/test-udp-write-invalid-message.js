import assert from 'neko:assert';

const data = Uint8Array.of(1);

for (const [ options, message ] of [
    [ { localAddress: '127.0.0.1' }, { data } ],
    [ { localAddress: '127.0.0.1' }, { data, remoteAddress: '127.0.0.1' } ],
    [ { remoteAddress: '127.0.0.1', remotePort: 9 }, { data: 42 } ],
]) {
    const socket = new UDPSocket(options);
    const writer = (await socket.opened).writable.getWriter();
    const error = await writer.write(message).then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${JSON.stringify(message)} fails: ${error}`);
    assert.eq(await writer.closed.catch(e => e), error, 'closed rejects with the same error');

    socket.close();
}
