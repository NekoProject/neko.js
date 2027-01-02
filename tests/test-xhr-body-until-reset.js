// A reset ends the body of a response with neither Content-Length nor chunks, also
// for XMLHttpRequest.

import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write('HTTP/1.1 413 Too Large\r\nConnection: close\r\n\r\ntoo large');
    conn.close();
});

const xhr = new XMLHttpRequest();
const ended = new Promise(resolve => {
    for (const type of [ 'load', 'error', 'timeout' ]) {
        xhr.addEventListener(type, () => resolve(type));
    }
});

xhr.timeout = 10000;
xhr.open('PUT', server.url);
xhr.send(new Uint8Array(8 * 1024 * 1024));

assert.eq(await ended, 'load');
assert.eq(xhr.status, 413);
assert.eq(xhr.responseText, 'too large');

server.close();
