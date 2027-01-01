// An HTTP/3 client says how much the server may send on a stream and on the connection, and it ends the
// connection if more comes (RFC 9000 §4.1). The server waits for more credit, also with the headers of an answer.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

const H3_INTERNAL_ERROR = 0x0102;
const answers = {
    '/small': () => new Response('ok'),
    '/empty': () => new Response(null, { status: 204 }),
    '/headers': () => new Response('ok', { headers: { 'x-large': 'a'.repeat(5000) } }),
    '/stream': () => new Response(new Blob([ 'b'.repeat(5000) ]).stream()),
    '/fails': () => new Response(new ReadableStream({ pull: c => c.error(new Error('on purpose')) }),
        { headers: { 'x-large': 'a'.repeat(5000) } }),
};
const expected = { '/small': 'ok', '/empty': '', '/headers': 'ok', '/stream': 'b'.repeat(5000) };

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => answers[new URL(req.url).pathname](),
});

const check = async (path, credit) => {
    const { head, body } = await requestOverH3(server.port, { request: { path }, credit });

    assert.eq(body, expected[path], `the body of ${path}, ${JSON.stringify(credit)}`);
    assert.eq(head.includes('a'.repeat(5000)), path === '/headers', `the headers of ${path}, ${JSON.stringify(credit)}`);
};

await Promise.all(Object.keys(expected).flatMap(path => [
    check(path, { stream: [ 0, 1000 ] }),
    check(path, { stream: [ 10, 700 ] }),
    check(path, { connection: [ 0, 1000 ] }),
    check(path, { connection: [ 100, 700 ], stream: [ 50, 300 ] }),
]));

// What is left may be too little for any of the body, so the server has to say that it waits. Which limits do
// that depends on the size of the headers.
await Promise.all(Array.from({ length: 10 }, (_, i) => check('/stream', { connection: [ 20 + i, 700 ] })));

// libwebsockets refuses these itself.
for (const [ request, text ] of [
    [ { method: 'CONNECT' }, '405' ],
    [ { headers: [ [ 'x-long', 'l'.repeat(17000) ] ] }, '431' ],
]) {
    for (const credit of [ { stream: [ 0, 1000 ] }, { connection: [ 0, 1000 ] } ]) {
        const { body } = await requestOverH3(server.port, { request, credit });

        assert.ok(body.includes(text), `${text}, ${JSON.stringify(credit)}: ${body}`);
    }
}

// The server has stream 0 before the client opens it, which this one never does.
assert.eq((await requestOverH3(server.port, { request: { path: '/small', stream: 4 }, credit: { stream: [ 0, 1000 ] } })).body, 'ok');

// More credit for a stream can overtake the request that opens it.
assert.eq((await requestOverH3(server.port, {
    request: { path: '/headers', stream: 4 },
    credit: { stream: [ 10, 0 ], ahead: 10000 },
})).body, 'ok');

// What a reset says that was sent counts too, so not what waited for credit.
const { reset } = await requestOverH3(server.port, { request: { path: '/fails' }, credit: { stream: [ 10, 0 ] } });

assert.eq(reset, H3_INTERNAL_ERROR);
