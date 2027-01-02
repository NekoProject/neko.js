// A server that closes with part of the request unread resets the connection. If
// its answer has neither Content-Length nor chunks, the body ends there.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const { signal, done } = deadline(10000);
const heads = [
    'HTTP/1.1 413 Too Large\r\nConnection: close\r\n\r\n',
    'HTTP/1.1 413 Too Large\r\n\r\n',
    'HTTP/1.0 413 Too Large\r\n\r\n',
];
const texts = [ '', 'too large' ];

// More than one read takes. Other systems may drop what was still to be read at a reset.
if (navigator.userAgentData.platform === 'Linux') {
    texts.push('x'.repeat(20000));
}

let answer;
const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write(answer);
    conn.close();
});
const body = new Uint8Array(8 * 1024 * 1024);

for (const head of heads) {
    for (const text of texts) {
        answer = head + text;

        const name = `${head.split('\r\n').slice(0, 2).join(', ')}, ${text.length} bytes`;
        const r = await fetch(server.url, { signal, method: 'PUT', body });

        assert.eq(r.status, 413, `${name}: status`);
        assert.eq(await r.text(), text, `${name}: body`);
    }
}

done();
server.close();
