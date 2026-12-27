import assert from 'neko:assert';

import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// A long URL goes whole over HTTP/2 too, in as many frames as it takes: one has
// no more than 16384 bytes unless the server allows it.

let request;
const server = await createScriptedH2Server({
    onRequest(req) {
        request = req;
        req.conn.send(status(req.sid, 200), data(req.sid, 'ok'));
    },
});

try {
    // the first request of a connection is handed over from another protocol
    for (const [ length, frames ] of [ [ 20000, 2 ], [ 5000, 1 ], [ 9000, 1 ], [ 50000, 4 ], [ 100, 1 ] ]) {
        const path = `x?q=${'~'.repeat(length - 8)}END`;
        const response = await fetch(server.url + path, { allowInsecure: true, headers: { 'x-after': 'the path' } });

        assert.eq(await response.text(), 'ok');

        const block = new TextDecoder().decode(request.block);

        assert.ok(block.includes(`/${path}`), `the path of ${length} characters`);
        assert.ok(block.includes('the path'), 'another header');
        assert.eq(request.frames, frames, `${length} characters: frames`);
    }

    const posted = await fetch(`${server.url}?${'a'.repeat(20000)}`, {
        allowInsecure: true, method: 'POST', body: new Uint8Array(100000),
    });

    assert.eq(await posted.text(), 'ok');
    assert.eq(request.bodyLen, 100000, 'the body behind it');
    assert.eq(server.connections, 1);
} finally {
    server.close();
}
