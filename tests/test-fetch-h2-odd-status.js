import assert from 'neko:assert';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// A status above 599 over HTTP/2.

const server = await createScriptedH2Server({
    onRequest: ({ conn, sid }) => conn.send(status(sid, 999), data(sid, 'body')),
});

try {
    const response = await fetch(server.url, { allowInsecure: true });

    assert.eq(response.status, 999);
    assert.eq(await response.text(), 'body');
} finally {
    server.close();
}
