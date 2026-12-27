import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Over HTTP/1.1 the name of a header is sent as the caller wrote it, like in Node:
// some servers wrongly care. Reading them back gives lower case.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const lines = head.split('\r\n').filter(line => /^x-/i.test(line)).join('; ');

        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${lines.length}\r\n\r\n${lines}`);
    }
});

const send = async (...args) => (await fetch(...args)).text();

try {
    const object = { 'X-One': '1', 'x-TWO': '2' };
    const expected = 'X-One: 1; x-TWO: 2';

    assert.eq(await send(server.url, { headers: object }), expected, 'an object');
    assert.eq(await send(server.url, { headers: Object.entries(object) }), expected, 'an array');
    assert.eq(await send(server.url, { headers: new Headers(object) }), expected, 'Headers');
    assert.eq(await send(new Request(server.url, { headers: object })), expected, 'a Request');
    assert.eq(await send(new Request(server.url, { headers: object }).clone()), expected, 'its clone');
    assert.deepEqual([ ...new Headers(object) ], [ [ 'x-one', '1' ], [ 'x-two', '2' ] ], 'read back');

    assert.eq(await send(server.url, { headers: { 'X-One': '1', 'x-one': '2' } }), 'X-One: 1, 2', 'given twice');

    const headers = new Headers(object);

    headers.append('X-ONE', 'more');
    headers.set('X-Two', 'new');
    assert.eq(await send(server.url, { headers }), 'X-One: 1, more; X-Two: new', 'append() and set()');

    class Counted extends Headers {
        *[Symbol.iterator]() {
            yield [ 'X-Own', 'iterator' ];
        }
    }

    assert.eq(await send(server.url, { headers: new Counted(object) }), 'X-Own: iterator', 'a subclass');
    assert.eq(new Headers([ [ 'constructor', '1' ] ]).get('constructor'), '1', 'a name that objects have too');
} finally {
    server.close();
}
