// Servers on different addresses can have the same port. lws tells them apart by listenIp, but that string
// was already freed if the program had made it at run time. The next one often got the same memory, so lws
// took both for one address: the first server got the requests of the second, and its socket stayed open
// after close().
import assert from 'neko:assert';

const serve = (port, listenIp, name) => neko.serve({ port, listenIp, fetch: () => new Response(name) });
const ask = async (host, port) => (await fetch(`http://${host}:${port}/`)).text();

const first = serve(0, [ 127, 0, 0, 1 ].join('.'), 'first');
let second;

try {
    // As long as the other address, to get the same memory.
    second = serve(first.port, [ 0, 0, '', '0001' ].join(':'), 'second');
} catch {
    // This machine has no IPv6.
}

if (second) {
    const { port } = second;

    assert.eq(await ask('127.0.0.1', port), 'first');
    assert.eq(await ask('[::1]', port), 'second');

    await first.close();

    const error = await neko.connect('tcp', '127.0.0.1', port).then(socket => socket.close(), e => e);

    assert.eq(error?.code, 'ECONNREFUSED');
    assert.eq(await ask('[::1]', port), 'second');

    await second.close();
} else {
    await first.close();
}
