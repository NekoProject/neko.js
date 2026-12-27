// Once a server's side of the handshake is done it may process requests as they
// come. If it then closes the connection with no GOAWAY to say which ones it
// took, there is no knowing, so a POST must not go again.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);

let requests = 0;
const h3 = await serveH3ThroughRelay(() => {
    requests++;

    return new Response('ok');
}, { closeFirst: '1-rtt' });

let error;

try {
    await h3.fetch('/', { method: 'POST', body: 'x'.repeat(5000), signal });
} catch (e) {
    error = e;
}

assert.ok(error instanceof TypeError, `rejected with a TypeError (${error})`);
assert.ok(error.message.includes('peer closed quic, error 1'), error.message);
assert.eq(requests, 0, 'and was not sent again');

done();
await h3.close();
