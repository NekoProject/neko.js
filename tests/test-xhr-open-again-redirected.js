// open() also ends a request that has been redirected, here to another origin.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const answer = path => `HTTP/1.1 200 OK\r\nX-Path: ${path}\r\nContent-Length: ${path.length}\r\n\r\n${path}`;
const targetRequest = Promise.withResolvers();
const targetGone = Promise.withResolvers();

const target = await createScriptedH1Server(async conn => {
    await conn.head();
    targetRequest.resolve(conn);
    await conn.head();
    targetGone.resolve();
});

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head());) {
        const path = head.split(' ')[1];

        if (path === '/old') {
            conn.write(`HTTP/1.1 302 Found\r\nLocation: ${target.url}target\r\nContent-Length: 0\r\n\r\n`);
        } else {
            // Both are answered, the old request first.
            (await targetRequest.promise).write(answer('/target'));
            conn.write(answer(path));
        }
    }
});

const { signal, done } = deadline(10000);
const failed = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

const events = [];
const xhr = new XMLHttpRequest();

for (const type of [ 'load', 'error', 'timeout', 'abort', 'loadend' ]) {
    xhr.addEventListener(type, () => events.push(type));
}

try {
    const loaded = new Promise(resolve => xhr.addEventListener('loadend', resolve));

    xhr.open('GET', `${server.url}old`);
    xhr.send();
    await Promise.race([ targetRequest.promise, failed ]);
    xhr.open('GET', `${server.url}new`);
    xhr.send();
    await Promise.race([ loaded, failed ]);
    await Promise.race([ targetGone.promise, failed ]);

    assert.eq(events, [ 'load', 'loadend' ], 'events');
    assert.eq(xhr.responseText, '/new', 'responseText');
    assert.eq(xhr.getResponseHeader('X-Path'), '/new', 'X-Path');
    assert.eq(xhr.responseURL, `${server.url}new`, 'responseURL');
} finally {
    done();
    server.close();
    target.close();
}
