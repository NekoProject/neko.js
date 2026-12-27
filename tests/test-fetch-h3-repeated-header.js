import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes, vec } from './helpers/quic-crypto.js';

// As test-fetch-repeated-header.js, over HTTP/3.

const CONTROL = bytes(0x00, 0x04, 0 /* no settings */);
const field = (name, value) => bytes(0x20 | name.length /* a literal with a literal name */, name, vec(1, value));
const HEADERS = bytes(0, 0, 0xd9 /* :status 200 */, field('x-tag', 'one'), field('x-oth', 'other'), field('x-tag', 'two'));

const { signal, done } = deadline(10000);
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst: (id, write) => write([ 3, CONTROL ], [ 0, bytes(1, vec(1, HEADERS)), true ]),
});
const res = await h3.fetch('/', { signal });

assert.eq(res.headers.get('x-tag'), 'one, two');
assert.eq(res.headers.get('x-oth'), 'other');

done();
await h3.close();
