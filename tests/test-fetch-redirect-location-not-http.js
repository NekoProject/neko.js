import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A redirect to a URL that is not an HTTP one is an error, as in Node. It must not
// be taken for one: the path of 'x:a b://host/a b' keeps its spaces.

const lines = [];
let location;

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        lines.push(head.split('\r\n')[0]);
        await conn.write(`HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`);
    }
});
const { host } = new URL(server.url);

try {
    for (location of [ `ftp://${host}/b`, `x:a b://${host}/a b HTTP/1.1`, 'data:,x', 'file:///etc/hosts' ]) {
        lines.length = 0;

        let error;

        try {
            await fetch(`${server.url}a`);
        } catch (e) {
            error = e;
        }

        assert.ok(error instanceof TypeError, `${location}: rejected with a TypeError (${error})`);
        assert.eq(lines, [ 'GET /a HTTP/1.1' ], `${location}: no second request`);
    }
} finally {
    server.close();
}
