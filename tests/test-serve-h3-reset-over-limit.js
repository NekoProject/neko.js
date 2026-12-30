import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3, resetStream, streamData } from './helpers/h3-client.js';

// A client that ends a stream says how much it sent on it. The server closes the connection if that is
// more than it let the client send, also if nothing else of the stream arrived (RFC 9000 §4.5).

const FLOW_CONTROL_ERROR = 3;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: () => new Response('answered'),
});

const outcome = before => requestOverH3(server.port, { request: { before } }).then(({ body }) => body, e => e.message);
const closed = `the server closed the connection with error ${FLOW_CONTROL_ERROR}`;

assert.eq(await outcome(({ perStream }) => [ resetStream(4, perStream) ]), 'answered');
assert.eq(await outcome(({ perStream }) => [ resetStream(4, perStream + 1) ]), closed, 'more than a stream may have');

// One byte of another stream, far behind what is missing before it, leaves 1000 for all the others. They
// are all but the control stream and the request, which have less than 500.
const almostAll = ({ data }) => streamData(4, data - 1001, new Uint8Array(1));

assert.eq(await outcome(limits => [ almostAll(limits), resetStream(8, 500) ]), 'answered');
assert.eq(await outcome(limits => [ almostAll(limits), resetStream(8, 1001) ]), closed, 'more than the connection has');
