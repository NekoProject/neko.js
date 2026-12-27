import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The fragment of a URL is not for the server.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const line = head.split('\r\n')[0];

        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${line.length}\r\n\r\n${line}`);
    }
});

try {
    for (const [ path, sent ] of [ [ 'a#b', '/a' ], [ 'a?b#c?d', '/a?b' ], [ '#a', '/' ] ]) {
        assert.eq(await (await fetch(server.url + path)).text(), `GET ${sent} HTTP/1.1`, path);
    }
} finally {
    server.close();
}
