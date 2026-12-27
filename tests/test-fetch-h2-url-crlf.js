import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// Over HTTP/2 a line break in :path makes no header, but a proxy that passes the
// request on over HTTP/1.1 could make one of it.

const server = await createScriptedH2Server({
    onRequest({ conn, sid, block }) {
        // lws writes each field as a literal, its name too, with one byte for a short length.
        const text = new TextDecoder().decode(block);
        const at = text.indexOf(':path') + 5;

        conn.send(status(sid, 200), data(sid, text.slice(at + 1, at + 1 + block[at])));
    },
});
const { signal, done } = deadline(15000);

try {
    const response = await fetch(`${server.url}a b\r\nInjected: yes`, { signal, allowInsecure: true });

    assert.eq(await response.text(), '/a%20bInjected:%20yes', ':path');
} finally {
    done();
    server.close();
}
