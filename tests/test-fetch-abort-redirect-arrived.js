// A redirect that has arrived before the request is aborted, but that the program has not got
// to yet, is not followed any more.

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const paths = [];
const ac = new AbortController();

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        paths.push(path);

        if (path === '/end') {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
            continue;
        }

        await conn.body(1);

        // In a timer, because the loop then looks for the response before it ends the request.
        setTimeout(() => {
            conn.write('HTTP/1.1 307 Temporary Redirect\r\nLocation: /end\r\nContent-Length: 0\r\n\r\n');
            ac.abort();
        }, 0);
    }
});

try {
    const request = fetch(`${server.url}start`, { method: 'POST', body: 'x', signal: ac.signal });
    const result = await withWatchdog(request.then(r => r.status, e => e.name), 'the request');

    assert.eq(result, 'AbortError');
    await new Promise(r => setTimeout(r, 100));
    assert.eq(paths, [ '/start' ], 'requests');
} finally {
    server.close();
}
