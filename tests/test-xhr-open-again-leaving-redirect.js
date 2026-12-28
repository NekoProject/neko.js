// A redirect is followed a moment after its headers, in case the rest of the response is
// about to come. If open() is called in between, it is not followed any more.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const paths = [];
const redirected = Promise.withResolvers();

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head());) {
        const path = head.split(' ')[1];

        paths.push(path);

        if (path === '/old') {
            // The body never comes.
            await conn.write('HTTP/1.1 302 Found\r\nLocation: /target\r\nContent-Length: 5\r\n\r\n');
            redirected.resolve();
        } else {
            conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${path.length}\r\n\r\n${path}`);
        }
    }
});

const { signal, done } = deadline(10000);
const failed = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
    const xhr = new XMLHttpRequest();
    const loaded = new Promise(resolve => {
        xhr.onload = resolve;
    });

    xhr.open('GET', `${server.url}old`);
    xhr.send();
    await Promise.race([ redirected.promise, failed ]);

    // The client waits 10 ms from when it gets the headers. This timer started before
    // that, so it ends first however busy the machine is.
    await sleep(5);
    xhr.open('GET', `${server.url}new`);
    xhr.send();
    await Promise.race([ loaded, failed ]);
    await sleep(50);

    assert.eq(paths, [ '/old', '/new' ], 'requests');
    assert.eq(xhr.responseText, '/new', 'responseText');
} finally {
    done();
    server.close();
}
