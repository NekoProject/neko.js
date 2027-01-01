import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Large headers of a request are sent whole, as in Node: it is for the server to
// refuse them. libwebsockets composes them in 16 KB otherwise.

let head;
const server = await createScriptedH1Server(async conn => {
    let next;

    while ((next = await conn.head()) !== undefined) {
        head = next; // not at the end of a connection, which can come before it is looked at
        await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
    }
});

async function xhr(url, headers) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const request = new XMLHttpRequest();

    request.open('GET', url);
    Object.entries(headers).forEach(([ name, value ]) => request.setRequestHeader(name, value));
    request.onload = () => resolve(request.responseText);
    request.onerror = () => reject(new Error('XMLHttpRequest failed'));
    request.send();

    return await promise;
}

async function websocket(url, headers) {
    const { promise, resolve } = Promise.withResolvers();

    // the server does not accept it
    new WebSocket(url.replace('http:', 'ws:'), { headers }).onclose = () => resolve('ok');

    return await promise;
}

const cases = {
    'one of 16000': { 'x-large': 'a'.repeat(16000) },
    'one of 17000': { 'x-large': 'b'.repeat(17000) },
    'one of 300000': { 'x-large': 'c'.repeat(300000) },
    // what each of them takes besides its name and value counts too
    '5000 small ones': Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [ `x${i}`, `${i}` ])),
};

try {
    for (const [ what, headers ] of Object.entries(cases)) {
        for (const [ name, get ] of Object.entries({
            fetch: async (url, headers) => (await fetch(url, { headers })).text(),
            XMLHttpRequest: xhr,
            WebSocket: websocket,
        })) {
            head = undefined;
            assert.eq(await get(server.url, headers), 'ok', `${name}, ${what}`);

            const sent = new Map(head.split('\r\n').slice(1).map(line => line.split(': ')));

            for (const [ key, value ] of Object.entries(headers)) {
                assert.ok(sent.get(key) === value, `${name}, ${what}: ${key}`);
            }
        }
    }
} finally {
    server.close();
}
