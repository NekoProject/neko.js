// The Host header of the handshake leaves the default port out. The server is
// behind a proxy here, since a test can't listen on port 80.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const heads = [];
const proxy = await createScriptedH1Server(async conn => {
    heads.push(await conn.head());
    await conn.write('HTTP/1.1 200 Connection established\r\n\r\n');
    heads.push(await conn.head());
    conn.close();
});

const { stderr } = await runProgram([ neko.exePath, 'eval', "new WebSocket('ws://example.test:80/')" ], {
    env: { http_proxy: proxy.url, no_proxy: '' },
});

assert.ok(heads[0]?.startsWith('CONNECT example.test:80 '), `it goes to port 80: ${heads[0]} ${stderr}`);
assert.eq(heads[1].split('\r\n').filter(line => /^host:/i.test(line)), [ 'Host: example.test' ]);

proxy.close();
