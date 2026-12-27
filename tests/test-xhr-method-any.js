import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// open() takes any method that is a token and sends it as it was given.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const body = await conn.body(Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0));

        const answer = `${head.split('\r\n')[0]}, ${body}`;

        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${answer.length}\r\n\r\n${answer}`);
    }
});

function send(method, body) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.open(method, server.url);
    xhr.timeout = 5000;
    xhr.onload = () => resolve(xhr.responseText);
    xhr.onerror = () => resolve('error');
    xhr.ontimeout = () => resolve('timeout');
    xhr.send(body);

    return promise;
}

try {
    for (const method of [ 'PROPFIND', 'patch', 'RAW', 'QUIC' ]) {
        assert.eq(await send(method), `${method} / HTTP/1.1, 0`, `${method}: no body`);
        assert.eq(await send(method, 'data'), `${method} / HTTP/1.1, 4`, `${method}: body`);
    }
} finally {
    server.close();
}
