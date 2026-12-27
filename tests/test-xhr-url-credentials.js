import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// XMLHttpRequest takes a URL with a user name and password. The server is what is
// behind the '@', and gets them once it asks for them with a 401.

const requests = [];
let challenge = 'WWW-Authenticate: Basic realm="x"\r\n';
let accepted;

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const authorization = /^authorization: (.*)$/im.exec(head)?.[1] ?? null;
        const length = Number(/^content-length: (\d+)$/im.exec(head)?.[1] ?? 0);

        requests.push([ head.split(' HTTP')[0], await conn.body(length), authorization ]);

        const ok = accepted === undefined || authorization === accepted;

        await conn.write(ok
            ? 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nin'
            : `HTTP/1.1 401 Unauthorized\r\n${challenge}Content-Length: 3\r\n\r\nout`);
    }
});
const { host } = new URL(server.url);

// Nothing listens there.
const unused = await createScriptedH1Server(() => {});
const { host: unusedHost } = new URL(unused.url);

unused.close();

async function send(url, { credentials = [], method = 'GET', body, authorization } = {}) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();
    const states = [];

    requests.length = 0;
    xhr.onreadystatechange = () => states.push(xhr.readyState);
    xhr.open(method, url, true, ...credentials);
    xhr.timeout = 5000;
    xhr.onloadend = resolve;

    if (authorization) {
        xhr.setRequestHeader('authorization', authorization);
    }

    xhr.send(body);
    await promise;
    assert.deepEqual(states, xhr.status ? [ 1, 2, 3, 4 ] : [ 1, 4 ], 'one response for the caller');

    return `${xhr.status} ${xhr.responseText}`;
}

const basic = text => `Basic ${btoa(text)}`;

try {
    assert.eq(await send(`http://${host}@${unusedHost}/`), '0 null', 'the host is behind the @');
    assert.deepEqual(requests, [], 'no request to what is before it');

    assert.eq(await send(`http://user:password@${host}/a`), '200 in');
    assert.deepEqual(requests, [ [ 'GET /a', 0, null ] ], 'not sent unless asked for');

    accepted = basic('user:password');
    assert.eq(await send(`http://user:password@${host}/a`), '200 in');
    assert.deepEqual(requests, [ [ 'GET /a', 0, null ], [ 'GET /a', 0, accepted ] ]);

    assert.eq(await send(`http://user:password@${host}/a`, { method: 'POST', body: 'data' }), '200 in');
    assert.deepEqual(requests, [ [ 'POST /a', 4, null ], [ 'POST /a', 4, accepted ] ], 'the body goes again');

    assert.eq(await send(`http://${host}/a`, { credentials: [ 'user', 'password' ] }), '200 in', 'given to open()');
    assert.eq(await send(`http://a:b@${host}/a`, { credentials: [ 'user', 'password' ] }), '200 in', 'open() wins');
    assert.eq(await send(`http://user:password@${host}/a`, { credentials: [ undefined, null ] }), '200 in', 'none');

    accepted = basic('us@er:p%:\xc3\xa9');
    assert.eq(await send(`http://us%40er:p%25%3A%C3%A9@${host}/a`), '200 in', 'percent-encoded in the URL');
    assert.eq(await send(`http://${host}/a`, { credentials: [ 'us@er', 'p%25:é' ] }), '200 in', 'given to open()');

    assert.eq(await send(`http://user:wrong@${host}/a`), '401 out', 'wrong password');
    assert.eq(requests.length, 2, 'tried once');

    assert.eq(await send(`http://${host}/a`), '401 out', 'none given');
    assert.eq(requests.length, 1);

    assert.eq(await send(`http://user:password@${host}/a`, { authorization: 'own' }), '401 out', 'own header');
    assert.deepEqual(requests, [ [ 'GET /a', 0, 'own' ] ]);

    accepted = basic('user:password');
    challenge = 'WWW-Authenticate: Digest realm="x", basic realm="y"\r\n';
    assert.eq(await send(`http://user:password@${host}/a`), '200 in', 'one of several schemes');

    challenge = 'WWW-Authenticate: Digest realm="basic"\r\n';
    assert.eq(await send(`http://user:password@${host}/a`), '401 out', 'another scheme');
    assert.eq(requests.length, 1, 'the password stays here');
} finally {
    server.close();
}
