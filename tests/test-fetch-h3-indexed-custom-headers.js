// A server puts custom headers into QPACK's dynamic table and sends the number
// of their entry (RFC 9204 §3.2), alone or with a new value. They have to come
// out of there with their names. neko.serve does not use the table.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes, vec } from './helpers/quic-crypto.js';

const CONTROL = bytes(0x00, 0x04, 0 /* no settings */);
const ENCODER = bytes(0x02, 0x3f, 63 /* a table of 94 bytes, for just these two */,
    0x46, 'x-same', vec(1, 'one'), 0x47, 'x-other', vec(1, 'v0'));

// both need the two entries, and :status 200 is in the static table
const FIRST = [ 3, 0, 0xd9, 0x81 /* x-same: one */, 0x80 /* x-other: v0 */ ];
const SECOND = [ 3, 0, 0xd9, 0x81, 0x40 /* x-other */, ...vec(1, 'v1') ];

const { signal, done } = deadline(10000);
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst: (id, write) => id === 0 ?
        write([ 3, CONTROL ], [ 7, ENCODER ], [ 0, bytes(1, vec(1, FIRST)), true ]) :
        write([ id, bytes(1, vec(1, SECOND)), true ]),
});

for (const other of [ 'v0', 'v1' ]) {
    const res = await h3.fetch('/', { signal });

    assert.eq(await res.text(), '');
    assert.eq(res.headers.get('x-same'), 'one');
    assert.eq(res.headers.get('x-other'), other);
}

assert.eq(h3.relay.ports.length, 1, 'both over one connection');

done();
await h3.close();
