// An Origin header is for a browser to send: a server may refuse a handshake with
// one it doesn't know. As in Node, there is one only if the program sets it.

import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const heads = [];
const server = await createScriptedH1Server(async conn => {
    heads.push(await conn.head());
    conn.close();
});

for (const options of [ undefined, { headers: { Origin: 'https://example.com' } } ]) {
    const ws = new WebSocket(server.url.replace('http', 'ws'), options);

    await new Promise(resolve => ws.addEventListener('close', resolve));
}

const origins = heads.map(head => head.split('\r\n').filter(line => /^origin:/i.test(line)));

assert.eq(origins, [ [], [ 'Origin: https://example.com' ] ]);

server.close();
