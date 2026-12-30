// Requests made at the same time to an HTTPS server wait for the connection of the first one,
// as they can share it if the server speaks HTTP/2. If the server does not answer the TLS
// handshake, they are all given up after 10 seconds, not each after 10 seconds more.
//
// A request that the program makes when it hears of that is a new one, on another connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const { signal, done } = deadline(18000);
const { base, state, close } = await startHeldHandshakeServer();
const get = async path => (await fetch(base + path, { allowInsecure: true, signal })).text();
const start = performance.now();
const outcomes = await Promise.all([ 0, 1, 2, 3, 4 ].map(i => get(`/${i}`).catch(async e => {
    const took = performance.now() - start;

    return { error: String(e), inTime: took > 9_000 && took < 14_000, again: await get(`/again${i}`) };
})));

assert.eq(outcomes, [ 0, 1, 2, 3, 4 ].map(i => ({
    error: 'TypeError: Network request failed: Timed out waiting SSL',
    inTime: true,
    again: `ok /again${i}`,
})));
assert.ok(!state.paths.some(path => !path.startsWith('/again')), `the server saw ${state.paths}`);

done();
await close();
