// A redirect that a busy program gets to only after the timeout is not followed any more.

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const kTimeout = 200;

const paths = [];

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        paths.push(path);

        if (path === '/end') {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
            continue;
        }

        // In a timer, because the loop then looks for the response before it looks at the
        // timeout, which has passed meanwhile.
        setTimeout(() => {
            const start = performance.now();

            conn.write('HTTP/1.1 307 Temporary Redirect\r\nLocation: /end\r\nContent-Length: 0\r\n\r\n');

            while (performance.now() - start < kTimeout) {
                // Busy
            }
        }, 50);
    }
});

try {
    const xhr = new XMLHttpRequest();
    const { promise, resolve } = Promise.withResolvers();
    const events = [];

    xhr.onload = xhr.onerror = xhr.ontimeout = e => events.push(e.type);
    xhr.onloadend = resolve;
    xhr.open('POST', `${server.url}start`);
    xhr.timeout = kTimeout;
    xhr.send('x');
    await withWatchdog(promise, 'the request');
    await new Promise(r => setTimeout(r, 100));

    assert.eq(events, [ 'timeout' ], 'events');
    assert.eq(paths, [ '/start' ], 'requests');
} finally {
    server.close();
}
