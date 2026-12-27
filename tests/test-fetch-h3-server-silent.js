// QUIC asks a silent server for a sign of life again and again, on a short path
// more than eight times in ten seconds. That it does not answer for so long ends
// neither the connection nor the request: only the idle timeout does, after 30 s.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const SILENT_MS = 12000;

const { signal, done } = deadline(28000);
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => req.method === 'GET'
    ? new Response(new ReadableStream({ start: c => c.enqueue(new TextEncoder().encode(httpVersion)) }))
    : req.text().then(body => new Response(body)));

// neko.serve closes a connection without requests after 5 s, so keep one open
const reader = (await h3.fetch('/', { signal })).body.getReader();

assert.eq(new TextDecoder().decode((await reader.read()).value), '3', 'served over HTTP/3');

h3.relay.holdToClient = h3.relay.holdToServer = true;

const answer = h3.fetch('/', { method: 'POST', body: 'hello', signal });

setTimeout(() => (h3.relay.holdToClient = h3.relay.holdToServer = false), SILENT_MS);

assert.eq(await (await answer).text(), 'hello');

await reader.cancel();
done();
await h3.close();
