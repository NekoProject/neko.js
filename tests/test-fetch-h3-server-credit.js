// An HTTP/3 server says how much the client may send on a stream and on the connection, and it ends the
// connection if more comes (RFC 9000 §4.1), with every request on it. fetch() waits for more credit, also with
// the headers of a request, which are large if its URL is long.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes } from './helpers/quic-crypto.js';

const LONG = '~'.repeat(6000);

async function check(credit) {
    const { signal, done } = deadline(10000);
    const requests = [];
    const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
        credit,
        closeFirst(id, write, data) {
            requests.push(new TextDecoder().decode(data));
            write([ 3, bytes(0x00, 0x04, 0 /* no settings */) ], [ id, bytes(1, 3, 0, 0, 0xd9 /* :status 200 */), true ]);
        },
    });
    const statuses = await Promise.all([
        ...[ 1, 2, 3 ].map(i => h3.fetch(`/${i}?${LONG}END`, { signal })),
        h3.fetch('/upload', { signal, method: 'POST', body: LONG }),
        h3.fetch('/small', { signal }),
    ].map(p => p.then(r => r.status, e => e.message)));
    const name = JSON.stringify(credit);

    assert.eq(statuses, [ 200, 200, 200, 200, 200 ], name);
    assert.eq(h3.relay.ports.length, 1, `${name}: connections`);
    [ 1, 2, 3 ].forEach(i => assert.ok(requests.some(r => r.includes(`/${i}?${LONG}END`)), `${name}: long URL ${i}`));
    assert.ok(requests.some(r => r.includes('/upload') && r.replace(/[^~]/g, '').length === LONG.length), `${name}: upload`);
    done();
    await h3.close();
}

await check({ stream: [ 0, 2000 ] });
await check({ stream: [ 1000, 1000 ] });
await check({ connection: [ 2000, 3000 ] });
await check({ stream: [ 1000, 1500 ], connection: [ 2000, 2000 ] });
