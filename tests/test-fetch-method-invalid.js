import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A method that is not a token, or that the standard forbids, is a TypeError
// before anything is sent. One with a line break could otherwise end the
// request line and write headers of its own.
// https://fetch.spec.whatwg.org/#dom-request

const heads = [];
const server = await createScriptedH1Server(async conn => {
    heads.push(await conn.head());
    conn.close();
});

async function rejects(promise, message) {
    let error;

    try {
        await promise;
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof TypeError && error.message.includes('HTTP method'), `${message} (${error})`);
}

const invalid = [
    '',
    ' ',
    'a b',
    ' GET',
    'GET ',
    'GET\n',
    'GET / HTTP/1.1\r\nInjected: yes\r\nX:',
    'G\0T',
    'a/b',
    'é',
    '\u0147ET', // its low byte is a 'G'
    'CONNECT',
    'connect',
    'TRACE',
    'Trace',
    'TRACK',
];

try {
    for (const method of invalid) {
        const name = JSON.stringify(method);

        assert.throws(() => new Request(server.url, { method }), TypeError, `${name}: Request`);
        await rejects(fetch(server.url, { method }), `${name}: fetch`);

        // method can be assigned to here, unlike in the standard.
        const request = new Request(server.url);

        request.method = method;
        await rejects(fetch(request), `${name}: fetch with a Request`);
    }

    assert.eq(heads, [], 'nothing was sent');
} finally {
    server.close();
}
