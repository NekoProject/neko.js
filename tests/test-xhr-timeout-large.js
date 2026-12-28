// The timeout of an XMLHttpRequest is an unsigned long: the largest one is 49 days, not -1.

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const kLargest = 0xffffffff;

const server = await createScriptedH1Server(async conn => {
    while (await conn.head() !== undefined) {
        conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\na');
        setTimeout(() => conn.write('b'), 200);
    }
});

function request(before, during) {
    const xhr = new XMLHttpRequest();
    const { promise, resolve } = Promise.withResolvers();

    xhr.onload = xhr.onerror = xhr.ontimeout = e => resolve(e.type);
    xhr.onprogress = () => {
        xhr.timeout = during;
    };
    xhr.open('GET', server.url);
    xhr.timeout = before;
    xhr.send();

    return withWatchdog(promise, `timeout ${before}, then ${during}`);
}

try {
    assert.eq(await request(kLargest, kLargest), 'load', 'set before send()');
    assert.eq(await request(0, kLargest), 'load', 'set during the request');
} finally {
    server.close();
}
