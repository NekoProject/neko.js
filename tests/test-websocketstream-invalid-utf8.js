import assert from 'neko:assert';

import { createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A text that isn't UTF-8 is an error of the streams and of `closed`, and what came before it can be read.

const server = await createWsPeerServer(async peer => {
    await peer.write(new Uint8Array([ 0x81, 1, 0x61 ]));
    await peer.next();
    await peer.write(new Uint8Array([ 0x81, 1, 0xff ]));
});

try {
    const wss = new WebSocketStream(server.url);
    const { readable, writable } = await wss.opened;
    const reader = readable.getReader();
    const writer = writable.getWriter();

    assert.eq(await reader.read(), { value: 'a', done: false });
    await writer.write('ready');

    for (const promise of [ reader.read(), writer.closed, wss.closed ]) {
        const error = await promise.then(value => assert.fail(`no error, but ${JSON.stringify(value)}`), error => error);

        assert.ok(error instanceof WebSocketError, `${error}`);
    }
} finally {
    server.close();
}
