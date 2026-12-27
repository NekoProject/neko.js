import assert from 'neko:assert';

import { createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A connection that ends without a Close frame from the peer is an error of the streams and of
// `closed`, also when it was us who wanted to close it.

const server = await createWsPeerServer(async peer => {
    await peer.next();
    peer.close();
});

async function connect(act) {
    const wss = new WebSocketStream(server.url);
    const { readable, writable } = await wss.opened;
    const writer = writable.getWriter();
    const read = readable.getReader().read();

    await act(wss, writer);

    return { wss, writer, read };
}

async function errorOf(promise) {
    return promise.then(value => assert.fail(`no error, but ${JSON.stringify(value)}`), error => error);
}

try {
    for (const act of [
        (_wss, writer) => writer.write('drop'),
        wss => wss.close({ closeCode: 4001 }),
    ]) {
        const { wss, writer, read } = await connect(act);

        for (const promise of [ wss.closed, read, writer.closed ]) {
            const error = await errorOf(promise);

            assert.ok(error instanceof WebSocketError, `${act}: ${error}`);
            assert.eq(error.closeCode, null, 'there is no code');
        }
    }

    // Who does not look at `closed` has the error of the streams: it is not an unhandled rejection.
    const { read } = await connect((_wss, writer) => writer.write('drop'));

    await errorOf(read);
    await new Promise(resolve => setTimeout(resolve, 50));
} finally {
    server.close();
}
