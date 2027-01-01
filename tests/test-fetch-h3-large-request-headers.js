import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes } from './helpers/quic-crypto.js';

// As test-fetch-large-request-headers.js, over HTTP/3.

let request;
const { signal, done } = deadline(10000);
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst(id, write, data) {
        request = new TextDecoder().decode(data);
        write([ 3, bytes(0x00, 0x04, 0 /* no settings */) ], [ id, bytes(1, 3, 0, 0, 0xd9 /* :status 200 */), true ]);
    },
});
const value = `${'~'.repeat(299997)}END`;

const response = await h3.fetch('/', { signal, headers: { 'x-large': value, 'x-last': 'another' } });

assert.eq(response.status, 200);
assert.ok(request.includes(value), 'the header of 300000 bytes');
assert.ok(request.includes('another'), 'the header behind it');

done();
await h3.close();
