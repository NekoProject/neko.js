// A redirect that has arrived before abort() or open() is called, but that the program has not
// got to yet, is not followed any more. Nor is a 401 answered with the user name of the URL.

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const requests = [];
let answered;

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        requests.push(path);
        await conn.body(1);

        // In a timer, because the loop then looks for the response before it ends the request.
        setTimeout(() => {
            conn.write(path === '/redirect'
                ? 'HTTP/1.1 307 Temporary Redirect\r\nLocation: /end\r\nContent-Length: 0\r\n\r\n'
                : 'HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n');
            answered();
        }, 0);
    }
});

try {
    for (const path of [ '/redirect', '/secret' ]) {
        for (const how of [ 'abort', 'open' ]) {
            const xhr = new XMLHttpRequest();
            const url = server.url.replace('//', '//user:pass@') + path.slice(1);
            const events = [];
            const answer = new Promise(resolve => {
                answered = () => {
                    how === 'abort' ? xhr.abort() : xhr.open('GET', url);
                    resolve();
                };
            });

            xhr.onabort = xhr.onload = xhr.onerror = e => events.push(e.type);
            requests.length = 0;
            xhr.open('POST', url);
            xhr.send('x');
            await withWatchdog(answer, 'the request');
            await new Promise(r => setTimeout(r, 100));

            assert.eq(requests, [ path ], `requests after ${how}()`);
            assert.eq(events, how === 'abort' ? [ 'abort' ] : [], `events after ${how}()`);
        }
    }
} finally {
    server.close();
}
