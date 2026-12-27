import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The answer to a HEAD request and the statuses that never have a body give a
// Response whose body is null, whatever the server says or sends. It can be read
// any number of times. An empty body is still a body.
// https://fetch.spec.whatwg.org/#concept-main-fetch

const answers = {
    'HEAD /length': 'HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n',
    'HEAD /chunked': 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n',
    'GET /204': 'HTTP/1.1 204 No Content\r\n\r\n',
    'GET /205': 'HTTP/1.1 205 Reset Content\r\nContent-Length: 0\r\n\r\n',
    'GET /205-with-body': 'HTTP/1.1 205 Reset Content\r\nContent-Length: 5\r\n\r\nhello',
    'GET /304': 'HTTP/1.1 304 Not Modified\r\nContent-Length: 5\r\n\r\n',
    'GET /empty': 'HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n',
};

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        conn.write(answers[head.split(' ', 2).join(' ')]);
    }
});

try {
    for (const name of Object.keys(answers)) {
        const [ method, path ] = name.split(' ');
        const response = await fetch(new URL(path, server.url), { method });

        if (path === '/empty') {
            assert.ok(response.body instanceof ReadableStream, `${name}: a stream`);
            assert.eq(await response.text(), '', name);
            assert.ok(response.bodyUsed, `${name}: used`);

            continue;
        }

        assert.eq(response.body, null, `${name}: body`);
        assert.eq(await response.text(), '', `${name}: text()`);
        assert.eq((await response.bytes()).length, 0, `${name}: bytes()`);
        assert.eq(response.bodyUsed, false, `${name}: bodyUsed`);
    }
} finally {
    server.close();
}
