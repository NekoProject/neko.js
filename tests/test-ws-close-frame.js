import assert from 'neko:assert';

import { CLOSE, TEXT, createWsPeerServer, parseClose } from './helpers/scripted-ws-peer.js';

// close() sends a Close frame with what it was given, after the messages, and waits for the answer.

let received;
const server = await createWsPeerServer(async peer => {
    const frames = [];
    let frame;

    do {
        frame = await peer.next();
        frames.push(frame);
    } while (frame && frame.opcode !== CLOSE);

    const more = peer.next();

    // Long enough to see whether the client waits.
    const early = await Promise.race([ more, new Promise(resolve => setTimeout(resolve, 300, 'waits')) ]);

    received.resolve([ ...frames.map(frame => frame?.opcode === TEXT ?
        new TextDecoder().decode(frame.payload) :
        parseClose(frame)), early ]);
    await peer.send(CLOSE, frame.payload);
    await peer.end();
});

async function run(act) {
    received = Promise.withResolvers();

    const ws = new WebSocket(server.url);
    const closed = new Promise(resolve => ws.addEventListener('close', resolve));

    ws.onopen = () => act(ws);
    await closed;

    return received.promise;
}

try {
    const results = [];

    for (const act of [
        ws => ws.close(),
        ws => ws.close(1000),
        ws => ws.close(4001, 'bye é'),
        ws => ws.close(undefined, 'why'),
        ws => ws.close(4999, 'x'.repeat(123)),
        ws => {
            ws.close(4001, 'first');
            ws.close(4002, 'second');
            ws.send('too late');
        },
        ws => {
            ws.send('a');
            ws.send(new Blob([ 'b' ]));
            ws.send('c');
            ws.close(4001, 'last');
        },
    ]) {
        results.push(await run(act));
    }

    assert.eq(results.slice(0, 6), [
        [ {}, 'waits' ],
        [ { code: 1000, reason: '' }, 'waits' ],
        [ { code: 4001, reason: 'bye é' }, 'waits' ],
        [ { code: 1000, reason: 'why' }, 'waits' ],
        [ { code: 4999, reason: 'x'.repeat(123) }, 'waits' ],
        [ { code: 4001, reason: 'first' }, 'waits' ],
    ]);
    // The Blob arrives as binary.
    assert.eq(results[6].map(item => item.payload ? [ ...item.payload ] : item),
        [ 'a', [ 98 ], 'c', { code: 4001, reason: 'last' }, 'waits' ]);
} finally {
    server.close();
}
