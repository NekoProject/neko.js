// The first of several requests to an HTTP/2 server, an XMLHttpRequest, times out during the
// TLS handshake that the others wait for. Prints how each one ended, and how many connections
// they made.

import { startHeldHandshakeServer } from './held-handshake-server.js';

const { base, state, close } = await startHeldHandshakeServer([ 'h2' ]);
const { promise: first, resolve } = Promise.withResolvers();
const xhr = new XMLHttpRequest();

xhr.onload = xhr.onerror = xhr.ontimeout = e => resolve(e.type);
xhr.open('GET', `${base}/first`);
xhr.send();

const others = Array.from({ length: 5 }, async (_, i) => (await fetch(`${base}/${i}`)).text());

await state.handshaking;
xhr.timeout = 1;

console.log(await first);
console.log((await Promise.all(others)).join());
console.log(state.connections, 'connections');
await close();
