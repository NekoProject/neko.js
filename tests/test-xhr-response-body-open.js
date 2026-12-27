import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// XMLHttpRequest does not wait for the body of a response it does not deliver: a
// redirect, and a 401 that it answers with the user name and password of the URL.

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        if (path === '/redirect') {
            conn.write('HTTP/1.1 302 Found\r\nLocation: /end\r\n\r\n');
        } else if (path === '/401' && !/^authorization: /im.test(head)) {
            conn.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="a"\r\n\r\n');
        } else {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
        }
    }
});

try {
    for (const path of [ '/redirect', '/401' ]) {
        const url = new URL(path, server.url);
        const xhr = new XMLHttpRequest();
        const { promise, resolve } = Promise.withResolvers();

        if (path === '/401') {
            url.username = 'user';
            url.password = 'pass';
        }

        xhr.onloadend = resolve;
        xhr.open('GET', url);
        xhr.timeout = 5000;
        xhr.send();
        await promise;

        assert.eq(xhr.status, 200, `${path}: status`);
        assert.eq(xhr.responseText, 'ok', `${path}: body`);
    }
} finally {
    server.close();
}
