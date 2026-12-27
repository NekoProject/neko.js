import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// open() parses the URL and sends it the way the URL class writes it, so a line
// break in it can't add headers to the request.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${head.length}\r\n\r\n${head}`);
    }
});

try {
    const url = `${server.url}a HTTP/1.1\r\nInjected: yes\r\nX: `;
    const { promise, resolve, reject } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.open('GET', url);
    xhr.onload = resolve;
    xhr.onerror = reject;
    xhr.send();
    await promise;

    const head = xhr.responseText.split('\r\n');

    assert.eq(head[0], 'GET /a%20HTTP/1.1Injected:%20yesX: HTTP/1.1', 'request line');
    assert.ok(!head.some(line => line.startsWith('Injected')), 'no other header');
    assert.eq(xhr.responseURL, new URL(url).href, 'responseURL');
} finally {
    server.close();
}
