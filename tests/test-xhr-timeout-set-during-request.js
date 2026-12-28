// The timeout of an XMLHttpRequest can be set while the request is under way, and still counts
// from send(). https://xhr.spec.whatwg.org/#the-timeout-attribute

import assert from 'neko:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// How long the answer to /late takes to start.
const kLate = 1000;

const server = await createScriptedH1Server(async conn => {
    const path = (await conn.head()).split(' ')[1];

    if (path === '/silent') {
        return;
    }

    if (path === '/late') {
        await sleep(kLate);
    }

    conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\na');

    if (path === '/finished') {
        await sleep(200);
        conn.write('b');
    }
});

// Resolves to the event that ends the request.
function request(path, timeout, onsent) {
    const xhr = new XMLHttpRequest();
    const { promise, resolve } = Promise.withResolvers();

    xhr.onload = xhr.onerror = xhr.ontimeout = e => resolve(e.type);
    xhr.open('GET', new URL(path, server.url));
    xhr.timeout = timeout;
    xhr.send();
    onsent(xhr);

    return withWatchdog(promise, `${path}, timeout ${timeout}`);
}

function onFirstProgress(xhr, listener) {
    xhr.addEventListener('progress', listener, { once: true });
}

async function setInProgress(initial) {
    const end = await request('/unfinished', initial, xhr => onFirstProgress(xhr, () => {
        xhr.timeout = 80;
    }));

    assert.eq(end, 'timeout', `set in progress, ${initial} before`);
}

async function setBeforeResponse() {
    const end = await request('/silent', 0, xhr => setTimeout(() => {
        xhr.timeout = 200;
    }, 100));

    assert.eq(end, 'timeout', 'set while waiting for the response');
}

async function setWhenOverdue() {
    const { promise: counted, resolve } = Promise.withResolvers();
    const end = request('/late', 0, xhr => onFirstProgress(xhr, () => {
        xhr.timeout = kLate;
        setTimeout(resolve, kLate, 'counted from the change');
    }));

    assert.eq(await Promise.race([ end, counted ]), 'timeout', 'set to less than the request has taken');
}

async function postpone(timeout) {
    const end = await request('/finished', 0, xhr => onFirstProgress(xhr, () => {
        xhr.timeout = 1;
        xhr.timeout = timeout;
    }));

    assert.eq(end, 'load', `set to 1, then to ${timeout}`);
}

try {
    await Promise.all([
        setInProgress(0),
        setInProgress(60000),
        setBeforeResponse(),
        setWhenOverdue(),
        postpone(0),
        postpone(60000),
    ]);
} finally {
    server.close();
}
