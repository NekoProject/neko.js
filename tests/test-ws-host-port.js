// The Host header of the handshake names the port, unless it is the default one,
// like that of any other request (RFC 9110 §7.2).

import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const { promise, resolve } = Promise.withResolvers();
const server = await createScriptedH1Server(async conn => {
    resolve(await conn.head());
    conn.close();
});

const ws = new WebSocket(server.url.replace('http', 'ws'));
const closed = new Promise(resolve => ws.addEventListener('close', resolve));
const head = (await promise).split('\r\n');

assert.eq(head.filter(line => /^host:/i.test(line)), [ `Host: ${new URL(server.url).host}` ]);

await closed;
server.close();
