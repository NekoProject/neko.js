// A QUIC connection ends without a word once nothing was heard on it for the
// idle timeout, 30 s, which an event stream can easily be quiet for. While a
// request is open on the connection the client asks the server for a sign of
// life every 10 s (RFC 9000 §10.1.2). Without one it sends nothing.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const { signal, done } = deadline(28000);

let stream;
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => new Response(new ReadableStream({
    start(controller) {
        stream = controller;
        controller.enqueue(new TextEncoder().encode(httpVersion));
    },
})));

const reader = (await h3.fetch('/', { signal })).body.getReader();
const version = new TextDecoder().decode((await reader.read()).value);

assert.eq(version, '3', 'served over HTTP/3');

// What follows the handshake, such as the search for the path's MTU, is over
// well before the first PING.
await sleep(5000);

const before = h3.relay.toServer;

await sleep(8000);
assert.ok(h3.relay.toServer > before, 'a PING went out while the request was quiet');

stream.close();
assert.ok((await reader.read()).done, 'the stream is still open and ends as usual');

done();
await h3.close();
