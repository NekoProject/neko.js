import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// A chunk that is not binary data is written as a string.

const { server, wsUrl } = createEchoServer();
const wss = new WebSocketStream(wsUrl);
const { readable, writable } = await wss.opened;
const reader = readable.getReader();
const writer = writable.getWriter();

try {
    for (const [ chunk, expected ] of [ [ 5, '5' ], [ null, 'null' ], [ [ 1, 2 ], '1,2' ], [ '', '' ] ]) {
        await writer.write(chunk);
        assert.eq((await reader.read()).value, expected);
    }

    const error = await writer.write(Symbol('s')).catch(error => error);

    assert.ok(error instanceof TypeError, 'a symbol can not be written');
} finally {
    wss.close();
    await server.close();
}
