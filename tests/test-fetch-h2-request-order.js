// Requests made at once go out on an HTTP/2 connection in the order of the calls, also
// those that wait for a stream. The last used to go first.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const REQUESTS = 50;

const ids = Array.from({ length: REQUESTS }, (_, i) => i);
const { signal, done } = deadline(20000);

for (const maxStreams of [ undefined, 8 ]) {
    const order = [];
    const server = await createScriptedH2Server({
        maxStreams,
        onRequest({ conn, sid, block }) {
            // The client sends paths without Huffman coding.
            order.push(Number(/\/\?(\d+);/.exec(new TextDecoder().decode(block))[1]));
            conn.send(status(sid, 200), data(sid, 'ok'));
        },
    });

    await Promise.all(ids.map(async i => (await fetch(`${server.url}?${i};`, { allowInsecure: true, signal })).text()));

    assert.eq(order, ids, `at most ${maxStreams} streams`);
    assert.eq(server.connections, 1);
    server.close();
}

done();
