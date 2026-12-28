// The port used to be cut to 16 bits, so the server listened on another one. With -1 it did not listen at all.

import assert from 'neko:assert';

const outOfRange = { name: 'TypeError', message: 'port must be an integer between 0 and 65535' };
const options = { listenIp: '127.0.0.1', fetch: () => new Response('ok') };

for (const port of [ 65536, 65536 + 8080, -1, 1024.5, NaN, '65536', 'x' ]) {
    assert.throws(() => neko.serve({ ...options, port }), outOfRange, String(port));
}

for (const port of [ undefined, null, 0, '0' ]) {
    await using server = neko.serve({ ...options, port });

    assert.ok(server.port > 0, String(port));
    assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/`)).text(), 'ok', String(port));
}
