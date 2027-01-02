// A server that closes HTTP/3 connections in their handshake processed none of the requests on
// them. Those for which there is no stream yet share another connection, also if that is closed
// in the same way, and do not each make their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const REQUESTS = 300; // closing-quic-server.js allows 100 at a time

const { signal, done } = deadline(15000);
let requests = 0;
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => {
    requests++;

    return new Response(httpVersion);
}, { closeFirst: 'handshake', closeCount: 2 });
const answers = await Promise.all(Array.from({ length: REQUESTS },
    () => h3.fetch('/', { signal }).then(r => r.text(), e => e.message)));

assert.eq(answers, Array(REQUESTS).fill('3'));
assert.eq(requests, REQUESTS, 'each came once');
assert.eq(h3.relay.ports.length, 3, 'connections');

done();
await h3.close();
