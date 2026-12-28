import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A request that failed has no Blob, also if a part of the body had arrived.

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${path === '/whole' ? 4 : 100}\r\n\r\npart`);

        if (path === '/cut') {
            conn.close();
        }
    }
});

async function load(xhr, path, timeout) {
    const { promise, resolve } = Promise.withResolvers();
    const seen = [];
    const see = ({ type }) => {
        if (xhr.readyState === xhr.DONE) {
            seen.push([ type, xhr.response === null ]);
        }
    };

    for (const type of [ 'readystatechange', 'load', 'error', 'timeout' ]) {
        xhr[`on${type}`] = see;
    }

    xhr.onloadend = event => {
        see(event);
        resolve();
    };

    xhr.open('GET', new URL(path, server.url));
    xhr.responseType = 'blob';
    xhr.timeout = timeout;
    xhr.send();
    await promise;

    return seen;
}

const events = (outcome, isNull) => [ 'readystatechange', outcome, 'loadend' ].map(type => [ type, isNull ]);
const xhr = new XMLHttpRequest();

try {
    assert.deepEqual(await load(xhr, '/whole', 10000), events('load', false), 'whole body');
    assert.deepEqual(await load(xhr, '/cut', 10000), events('error', true), 'connection closed within the body');
    assert.deepEqual(await load(xhr, '/stuck', 200), events('timeout', true), 'timeout within the body');
    assert.deepEqual(await load(xhr, '/whole', 10000), events('load', false), 'the next request');
    assert.eq(await xhr.response.text(), 'part', 'content of the next request');
} finally {
    server.close();
}

// Nothing listens on the port any more.
assert.deepEqual(await load(xhr, '/whole', 10000), events('error', true), 'refused connection');
