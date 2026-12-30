// Requests to an HTTPS server wait for the connection of the first one, as they can share it if
// the server speaks HTTP/2. If the server does not answer the TLS handshake there, requests
// that came later are not given up with the first one: they have not had their 10 seconds yet,
// and share another connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const { signal, done } = deadline(18000);
const { base, state, close } = await startHeldHandshakeServer([ 'h2' ]);
const get = async path => (await fetch(base + path, { allowInsecure: true, signal })).text();
const first = get('/first').catch(String);

await new Promise(r => setTimeout(r, 4000));

const later = [ '/1', '/2', '/3' ];

assert.eq(await Promise.all(later.map(get)), later.map(path => `ok ${path}`));
assert.eq(await first, 'TypeError: Network request failed: Timed out waiting SSL');
assert.eq(state.connections, 2, 'connections');

done();
await close();
