// A timeout that every progress event sets again must fire during a download that is so fast
// that there is always more to read.

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const chunk = 'x'.repeat(65536);
let ended = false;

const server = await createScriptedH1Server(async conn => {
    await conn.head();
    conn.write('HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n');

    while (!ended) {
        await conn.write(chunk);
    }
});

try {
    const xhr = new XMLHttpRequest();
    const { promise, resolve } = Promise.withResolvers();

    xhr.onload = xhr.onerror = xhr.ontimeout = e => {
        ended = true;
        resolve(e.type);
    };
    xhr.onprogress = () => {
        xhr.timeout = 80;
    };
    xhr.open('GET', server.url);
    xhr.send();

    assert.eq(await withWatchdog(promise, 'download'), 'timeout', 'how the download ended');
} finally {
    ended = true;
    server.close();
}
