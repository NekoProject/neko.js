import assert from 'neko:assert';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// Over HTTP/2 too, the answer to a HEAD request and a 204, 205 or 304 give a
// Response whose body is null, even if the server sends DATA after a 204.

const answers = [
    { method: 'HEAD', send: sid => [ status(sid, 200, true) ], code: 200 },
    { method: 'GET', send: sid => [ status(sid, 204, true) ], code: 204 },
    { method: 'GET', send: sid => [ status(sid, 204), data(sid, 'hello') ], code: 204 },
    { method: 'GET', send: sid => [ status(sid, 205, true) ], code: 205 },
    { method: 'GET', send: sid => [ status(sid, 304, true) ], code: 304 },
];
const server = await createScriptedH2Server({
    onRequest: ({ n, conn, sid }) => conn.send(...answers[n - 1].send(sid)),
});

try {
    for (const [ i, { method, code } ] of answers.entries()) {
        const response = await fetch(server.url, { method, allowInsecure: true });

        assert.eq(response.status, code, `${i}: status`);
        assert.eq(response.body, null, `${i}: body`);
        assert.eq(await response.text(), '', `${i}: text()`);
        assert.eq(response.bodyUsed, false, `${i}: bodyUsed`);
    }
} finally {
    server.close();
}
