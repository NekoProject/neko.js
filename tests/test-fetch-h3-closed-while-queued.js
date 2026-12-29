// Requests for which the server allows no stream yet wait on its HTTP/3 connection. If the
// server ends that with an error, the ones it may have got fail. Those that waited were
// never sent: they share another connection, and do not each make their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const STREAMS = 100; // what closing-quic-server.js allows
const WAITING = 50;

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion), { closeFirst: '1-rtt' });
const answers = await Promise.all(Array.from({ length: STREAMS + WAITING },
    () => h3.fetch('/', { signal }).then(r => r.text(), e => e.name)));

assert.eq(answers, [ ...Array(STREAMS).fill('TypeError'), ...Array(WAITING).fill('3') ]);
assert.eq(h3.relay.ports.length, 2, 'connections');

done();
await h3.close();
