import assert from 'neko:assert';

import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// As test-fetch-large-request-headers.js, over HTTP/2, where they go in as many
// frames as it takes: one has no more than 16384 bytes unless the server allows it.

let request, waiting;
const server = await createScriptedH2Server({
    onRequest(req) {
        const answer = () => req.conn.send(status(req.sid, 200), data(req.sid, 'ok'));

        if (new TextDecoder().decode(req.block).includes('x-wait')) {
            waiting = answer;
        } else {
            request = req;
            answer();
        }
    },
});
const options = { allowInsecure: true };

try {
    // the first request of a connection is handed over from another protocol
    for (const [ size, frames ] of [ [ 9000, 1 ], [ 20000, 2 ], [ 8000, 1 ], [ 300000, 19 ] ]) {
        const value = `${'~'.repeat(size - 3)}END`;
        const response = await fetch(server.url, { ...options, headers: { 'x-large': value, 'x-last': 'another' } });

        assert.eq(await response.text(), 'ok');

        const block = new TextDecoder().decode(request.block);

        assert.ok(block.includes(value), `the header of ${size} bytes`);
        assert.ok(block.includes('another'), 'the header behind it');
        assert.eq(request.frames, frames, `${size} bytes: frames`);
    }

    // What each header takes besides its name and value counts too.
    const small = Array.from({ length: 5000 }, (_, i) => [ `x${i}`, `${i}` ]);

    assert.eq(await (await fetch(server.url, { ...options, headers: small })).text(), 'ok');

    const block = new TextDecoder().decode(request.block);

    assert.ok(small.every(([ name ]) => block.includes(name)), '5000 small headers');

    // It does not disturb the other requests on the connection.
    const other = fetch(server.url, { ...options, headers: { 'x-wait': '1' } });
    const posted = await fetch(server.url, {
        ...options, method: 'POST', body: new Uint8Array(100000), headers: { 'x-large': 'a'.repeat(20000) },
    });

    assert.eq(await posted.text(), 'ok');
    assert.eq(request.bodyLen, 100000, 'the body behind the headers');
    waiting();
    assert.eq(await (await other).text(), 'ok');
    assert.eq(server.connections, 1);
} finally {
    server.close();
}
