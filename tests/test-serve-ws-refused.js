import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// A client that asks for a WebSocket gets the response of the handler if that does not call
// server.upgrade(), as for any other request. So does one of a server without WebSockets, as from Node
// without an 'upgrade' listener.

const { signal, done } = deadline(5000);
const upgrade = path => [
    `GET ${path} HTTP/1.1`, 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', '',
].join('\r\n');
const handlers = {
    '/sync': () => new Response('log in', { status: 401 }),
    '/async': async () => {
        await new Promise(resolve => setTimeout(resolve, 10));

        return new Response('log in', { status: 401 });
    },
    '/streaming': () => new Response(new Blob([ 'log in' ]).stream(), { status: 401 }),
    '/late': async (req, server) => {
        await new Promise(resolve => setTimeout(resolve, 0));

        return new Response(`too late: ${server.upgrade(req)}`, { status: 401 });
    },
};
const bodies = {
    '/sync': 'log in',
    '/async': 'log in',
    '/streaming': '6\r\nlog in\r\n0\r\n\r\n',
    '/late': 'too late: false',
};

for (const websocket of [ {}, undefined ]) {
    let calls = 0;

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        websocket,
        fetch(req, { server }) {
            calls++;

            return handlers[new URL(req.url).pathname]?.(req, server) ?? new Response('next');
        },
    });

    for (const [ path, body ] of Object.entries(bodies)) {
        calls = 0;

        const next = 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
        const answers = await rawHttp1(server.port, upgrade(path) + next, signal);

        assert.ok(answers.startsWith('HTTP/1.1 401 '), `${path}: ${answers}`);
        assert.ok(answers.includes(`\r\n\r\n${body}HTTP/1.1 200 `), `${path}: ${answers}`);
        assert.ok(answers.endsWith('next'), `${path}: the connection goes on`);
        assert.eq(calls, 2, `${path}: one call for each request`);
    }
}

done();
