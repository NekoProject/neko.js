import assert from 'neko:assert';
import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The headers of a redirect say where to go. Its body may come later, never end or
// be cut off, and nobody wants it.

const starts = {
    '/headers-only': '\r\n',
    '/body-missing': 'Content-Length: 5\r\n\r\n',
    '/body-unfinished': 'Transfer-Encoding: chunked\r\n\r\n5\r\nmoved\r\n',
    '/body-cut-off': 'Content-Length: 5\r\n\r\nmo',
};
const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        if (path === '/end') {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
        } else {
            await conn.write(`HTTP/1.1 302 Found\r\nLocation: /end\r\n${starts[path]}`);
        }

        if (path === '/body-cut-off') {
            conn.close();
        }
    }
});
const { signal, done } = deadline(5000);

try {
    for (const path of Object.keys(starts)) {
        const url = new URL(path, server.url);
        const followed = await fetch(url, { signal });

        assert.eq(followed.status, 200, `${path}: followed`);
        assert.eq(await followed.text(), 'ok', `${path}: the target's body`);

        const refused = await fetch(url, { redirect: 'error', signal }).catch(e => e);

        assert.ok(refused instanceof TypeError, `${path}: refused with ${refused}`);

        const manual = await fetch(url, { redirect: 'manual', signal });

        assert.eq(manual.status, 302, `${path}: manual`);
        await manual.body.cancel().catch(() => {});
    }
} finally {
    done();
    server.close();
}
