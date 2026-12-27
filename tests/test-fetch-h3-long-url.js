import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes } from './helpers/quic-crypto.js';

// A long URL goes whole over HTTP/3 too, also one that is longer than the 8 KB which
// libwebsockets has for the rest of a request's headers.

let request;
const { signal, done } = deadline(10000);
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst(id, write, data) {
        request = new TextDecoder().decode(data);
        write([ 3, bytes(0x00, 0x04, 0 /* no settings */) ], [ id, bytes(1, 3, 0, 0, 0xd9 /* :status 200 */), true ]);
    },
});
const path = `/x?q=${'~'.repeat(8992)}END`;

const response = await h3.fetch(path, { signal });

assert.eq(response.status, 200);
assert.ok(request.includes(path), 'the path of 9000 characters');

done();
await h3.close();
