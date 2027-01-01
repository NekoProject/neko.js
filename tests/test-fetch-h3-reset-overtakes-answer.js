// A server can reset an HTTP/3 request it has started to answer, and the network can deliver the
// reset first. What comes of the answer afterwards is ignored. It used to end the connection if
// the server had not acknowledged the request yet, and the other requests on it failed 3 s later.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes, varint } from './helpers/quic-crypto.js';

const REQUESTS = 4;
const CONTROL = [ 3, bytes(0x00, 0x04, 0 /* no settings */) ];
const ANSWER = bytes(1, 3, 0, 0, 0xd9 /* :status 200 */, 0, 2, 0x6f, 0x6b /* ok */);
// This one also has entry 0 of QPACK's dynamic table, so it can only be read once that is there (RFC 9204).
const BLOCKED = bytes(1, 4, 2 /* needs 1 entry */, 0, 0xd9, 0x80, 0, 2, 0x6f, 0x6b);
const ENCODER = [ 7, bytes(0x02, 0x3f, 0xe1, 0x1f /* 4096 bytes */, 0x43, 0x78, 0x2d, 0x61, 1, 0x62 /* x-a: b */) ];
const resetStream = (id, finalSize) => bytes(0x04, varint(id), varint(0x0102 /* H3_INTERNAL_ERROR */), varint(finalSize));

async function run(name, answerAndReset) {
    const { signal, done } = deadline(10000);
    const ids = [];
    const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
        closeFirst: async (id, write) => {
            write.acknowledges = false;

            if (ids.push(id) < REQUESTS) {
                return;
            }

            await answerAndReset(ids[0], write);
            await write(...ids.slice(1).map(other => [ other, ANSWER, true ]));
            write.acknowledges = true;
        },
    });
    const results = await Promise.all(Array.from({ length: REQUESTS }, (_, i) =>
        h3.fetch(`/${i}`, { signal }).then(r => r.text()).catch(e => e.message)));

    assert.eq(results, [ 'Network request failed: connection closed (peer reset stream, error 258)', 'ok', 'ok', 'ok' ], name);
    assert.eq(h3.relay.ports.length, 1, `${name}: connections`);
    done();
    await h3.close();
}

await run('answer after the reset', async (id, write) => {
    await write(CONTROL, resetStream(id, ANSWER.length));
    await write([ id, ANSWER, false ]);
});

await run('answer before the reset, what it needs after it', async (id, write) => {
    await write(CONTROL, [ id, BLOCKED, false ]);
    await write(resetStream(id, BLOCKED.length));
    await write(ENCODER);
});
