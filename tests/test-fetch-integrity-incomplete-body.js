import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// With the integrity option, whatever keeps the body from arriving makes fetch() itself
// fail, with the error that reading the body would have had.

const server = await createScriptedH1Server(async conn => {
    const head = await conn.head();

    await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc');

    if (head?.startsWith('GET /cut')) {
        conn.close();
    }
});
const integrity = 'sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=';

try {
    assert.ok(await fetch(`${server.url}cut`, { integrity }).catch(e => e) instanceof TypeError, 'the connection is closed');

    const controller = new AbortController();
    const reason = new Error('why');

    setTimeout(() => controller.abort(reason), 100);

    const error = await fetch(`${server.url}wait`, { integrity, signal: controller.signal }).catch(e => e);

    assert.eq(error, reason, 'aborted while the body arrives');
} finally {
    server.close();
}
