import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A WebSocket goes to the host behind the '@', not to what is before it.

const heads = [];
const server = await createScriptedH1Server(async conn => {
    heads.push(await conn.head());
    conn.close();
});
const { host } = new URL(server.url);

// Nothing listens there.
const unused = await createScriptedH1Server(() => {});
const { host: unusedHost } = new URL(unused.url);

unused.close();

function connect(url) {
    const { promise, resolve } = Promise.withResolvers();
    const ws = new WebSocket(url);

    heads.length = 0;
    ws.onclose = resolve;

    return promise;
}

try {
    await connect(`ws://${host}@${unusedHost}/a`);
    assert.eq(heads.length, 0, 'no request to what is before the @');

    await connect(`ws://user:password@${host}/a?b`);
    assert.eq(heads.length, 1, 'one to the host');

    const lines = heads[0].split('\r\n');

    assert.eq(lines[0], 'GET /a?b HTTP/1.1');
    assert.ok(lines.includes(`Host: ${host}`), heads[0]);
} finally {
    server.close();
}
