import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A line break in the URL can't add headers to the request.

const { promise, resolve } = Promise.withResolvers();
const server = await createScriptedH1Server(async conn => {
    resolve(await conn.head());
    conn.close();
});
const source = new EventSource(`${server.url}a HTTP/1.1\r\nInjected: yes\r\nX: `);

try {
    const head = (await promise).split('\r\n');

    assert.eq(head[0], 'GET /a%20HTTP/1.1Injected:%20yesX: HTTP/1.1', 'request line');
    assert.ok(!head.some(line => line.startsWith('Injected')), 'no other header');
} finally {
    source.close();
    server.close();
}
