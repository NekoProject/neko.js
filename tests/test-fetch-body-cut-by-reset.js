// A reset ends a body only if nothing else says where it ends. One that is shorter
// than its Content-Length, or without its last chunk, has not arrived.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const { signal, done } = deadline(10000);
const answers = {
    'Content-Length': 'HTTP/1.1 413 Too Large\r\nConnection: close\r\nContent-Length: 10\r\n\r\ntoo large',
    'chunks': 'HTTP/1.1 413 Too Large\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n9\r\ntoo large\r\n',
};
let answer;
const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write(answer);
    conn.close();
});
const body = new Uint8Array(8 * 1024 * 1024);

for (const name of Object.keys(answers)) {
    answer = answers[name];

    const r = await fetch(server.url, { signal, method: 'PUT', body });

    assert.eq(r.status, 413, `${name}: status`);

    const error = await r.text().then(() => undefined, e => e);

    assert.ok(error instanceof TypeError, `${name}: the body fails, got ${error}`);
}

done();
server.close();
