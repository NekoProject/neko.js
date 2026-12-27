import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A redirect whose body is there at once does not cost the connection: the next
// request goes out on the same one.

const redirects = {
    '/empty': 'Content-Length: 0\r\n\r\n',
    '/length': 'Content-Length: 5\r\n\r\nmoved',
    '/chunked': 'Transfer-Encoding: chunked\r\n\r\n5\r\nmoved\r\n0\r\n\r\n',
};
const connections = [];
const server = await createScriptedH1Server(async (conn, n) => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        connections.push(n);
        conn.write(path === '/end' ? 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok' :
            `HTTP/1.1 302 Found\r\nLocation: /end\r\n${redirects[path]}`);
    }
});

try {
    for (const path of Object.keys(redirects)) {
        assert.eq(await (await fetch(new URL(path, server.url))).text(), 'ok', path);
    }

    assert.eq(connections, [ 1, 1, 1, 1, 1, 1 ], 'the connection of each request');
} finally {
    server.close();
}
