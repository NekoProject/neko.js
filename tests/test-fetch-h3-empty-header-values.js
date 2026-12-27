import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes, varint, vec } from './helpers/quic-crypto.js';

// Empty headers over HTTP/3, where an empty line of a header that libwebsockets knows
// used to take the lines before it away.

const CONTROL = bytes(0x00, 0x04, 0 /* no settings */);
const field = (name, value) => bytes(0x20 | name.length /* a literal with a literal name */, name, vec(1, value));
const names = [ 'etag', 'vary', 'x-tag' ];
const answers = [ [ '' ], [ '', 'b' ], [ 'a', '' ], [ 'a', '', 'c' ] ];

const { signal, done } = deadline(10000);
let answered = 0;
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst: (id, write) => {
        const headers = bytes(0, 0, 0xd9 /* :status 200 */,
            ...answers[answered++].flatMap(value => names.map(name => field(name, value))));

        write(...id === 0 ? [ [ 3, CONTROL ] ] : [], [ id, bytes(1, varint(headers.length), headers), true ]);
    },
});

for (const values of answers) {
    const { headers } = await h3.fetch('/', { signal });

    for (const name of names) {
        assert.eq(headers.get(name), values.join(', '), `${name}: ${JSON.stringify(values)}`);
    }
}

done();
await h3.close();
