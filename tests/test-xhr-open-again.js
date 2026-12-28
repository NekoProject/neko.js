// open() ends the request before it: that one fires no more events, and the
// response is the next request's alone.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const answer = path => `HTTP/1.1 200 OK\r\nX-Path: ${path}\r\nContent-Length: ${path.length}\r\n\r\n${path}`;
const oldRequest = Promise.withResolvers();
const unanswered = Promise.withResolvers();
const closed = { '/old': Promise.withResolvers(), '/unanswered': Promise.withResolvers() };

const server = await createScriptedH1Server(async conn => {
    let path;

    for (let head; (head = await conn.head());) {
        path = head.split(' ')[1];

        if (path === '/old') {
            oldRequest.resolve(conn);
        } else if (path === '/unanswered') {
            unanswered.resolve();
        } else {
            // Both are answered, the old request first.
            (await oldRequest.promise).write(answer('/old'));
            conn.write(answer(path));
        }
    }

    closed[path]?.resolve();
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
    await Promise.race([ oldRequest.promise, failed ]);
    xhr.open('GET', `${server.url}new`);
    xhr.send();
    await Promise.race([ loaded, failed ]);

    // The connection of the old request is closed, so nothing can come from it later.
    await Promise.race([ closed['/old'].promise, failed ]);

    assert.eq(events, [ 'load', 'loadend' ], 'events');
    assert.eq(xhr.responseText, '/new', 'responseText');
    assert.eq(xhr.getResponseHeader('X-Path'), '/new', 'X-Path');
    assert.eq(xhr.responseURL, `${server.url}new`, 'responseURL');

    // It does not wait for a response either: here only the client can close the connection.
    xhr.open('GET', `${server.url}unanswered`);
    xhr.send();
    await Promise.race([ unanswered.promise, failed ]);
    xhr.open('GET', `${server.url}new`);
    await Promise.race([ closed['/unanswered'].promise, failed ]);
    assert.eq(events, [ 'load', 'loadend' ], 'no events of the unanswered request');
} finally {
    done();
    server.close();
}
