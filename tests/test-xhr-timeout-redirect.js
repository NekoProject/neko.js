// The timeout of an XMLHttpRequest counts from send(), not from each request that it takes
// to get to the response. https://xhr.spec.whatwg.org/#the-timeout-attribute

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Every answer takes this long.
const kDelay = 300;

// Enough for one answer, but not for two.
const kTimeout = 450;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let onsecond;

async function script(conn) {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        if (path === '/end' || /^authorization:/im.test(head)) {
            onsecond?.();
            await sleep(kDelay);
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
        } else if (path === '/secret') {
            await sleep(kDelay);
            conn.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n');
        } else {
            const location = path === '/other' ? `${other.url}end` : '/end';

            await sleep(kDelay);
            conn.write(`HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`);
        }
    }
}

const server = await createScriptedH1Server(script);
const other = await createScriptedH1Server(script);

// Resolves to the event that ends the request.
function send(xhr, url, timeout) {
    const { promise, resolve } = Promise.withResolvers();

    xhr.onload = xhr.onerror = xhr.ontimeout = e => resolve(e.type);
    xhr.open('GET', url);
    xhr.timeout = timeout;
    xhr.send();

    return withWatchdog(promise, url);
}

// With a user name, which only /secret asks for.
function run(path, timeout) {
    const url = new URL(path, server.url);

    url.username = 'user';

    return send(new XMLHttpRequest(), url.href, timeout);
}

try {
    const paths = [ '/same', '/other', '/secret' ];

    assert.eq(await Promise.all(paths.map(path => run(path, kTimeout))), [ 'timeout', 'timeout', 'timeout' ]);
    assert.eq(await Promise.all(paths.map(path => run(path, 60000))), [ 'load', 'load', 'load' ]);

    const xhr = new XMLHttpRequest();

    onsecond = () => {
        xhr.timeout = kDelay + 20;
    };

    assert.eq(await send(xhr, `${server.url}same`, 0), 'timeout', 'set after the redirect');
} finally {
    server.close();
    other.close();
}
