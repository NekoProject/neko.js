// Any number of 1xx responses can come before the real one (RFC 9110 §15.2),
// also while the request body is still going out.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const SIZE = 4 * 1024 * 1024;
const INTERIM = 20;

const server = await createScriptedH1Server(async conn => {
    const head = await conn.head();

    await conn.write('HTTP/1.1 100 Continue\r\n\r\n');

    for (let i = 0; i < INTERIM; i++) {
        await conn.write('HTTP/1.1 103 Early Hints\r\nLink: </style.css>; rel=preload\r\n\r\n');
    }

    const got = await conn.body(Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0));

    await conn.write(`HTTP/1.1 201 Created\r\nConnection: close\r\nContent-Length: ${String(got).length}\r\n\r\n${got}`);
});

const { signal, done } = deadline(10000);
const get = await fetch(server.url, { signal });

assert.eq(get.status, 201, 'GET: the real status');
assert.eq(get.headers.get('link'), null, 'GET: no header of a 1xx');
assert.eq(await get.text(), '0', 'GET: the body');

const post = await fetch(server.url, { signal, method: 'POST', body: new Uint8Array(SIZE) });

assert.eq(post.status, 201, 'POST: the real status');
assert.eq(await post.text(), String(SIZE), 'POST: the whole body went out');

done();
server.close();
