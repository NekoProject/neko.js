// An XMLHttpRequest over HTTP/3 times out, and only then the server answers it, with a redirect.
// Prints the events.

import { serveH3ThroughRelay } from './h3-through-relay.js';
import { bytes, varint, vec } from './quic-crypto.js';

const CONTROL = bytes(0x00, 0x04, 0 /* no settings */);
const REDIRECT = bytes(0, 0, 0xff, 0x03 /* :status 302 */, 0x5c /* location */, vec(1, '/end'));

const xhr = new XMLHttpRequest();
const timedOut = Promise.withResolvers();
const answered = Promise.withResolvers();
const events = [];

const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    // It never acknowledges the request, so the client keeps the stream for that.
    closeFirst: async (id, write) => {
        xhr.timeout = 1;
        await timedOut.promise;
        await write([ 3, CONTROL ], [ id, bytes(1, varint(REDIRECT.length), REDIRECT), true ]);
        answered.resolve();
    },
});

xhr.onload = xhr.onerror = xhr.ontimeout = e => {
    events.push(e.type);
    timedOut.resolve();
};
xhr.open('GET', `${h3.base}/start`);
xhr.send();
await answered.promise;
await new Promise(r => setTimeout(r, 200));
console.log(events.join(' '));
await h3.close();
