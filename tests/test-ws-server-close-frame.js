import assert from 'neko:assert';

import { CLOSE, TEXT, connectWsPeer, parseClose } from './helpers/scripted-ws-peer.js';

// ws.close() of neko.serve sends a Close frame with what it was given, after the messages.

let act;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            act(ws);
        },
    },
});

async function run(fn) {
    act = fn;

    const peer = await connectWsPeer(server.port);
    const frames = [];
    let frame;

    do {
        frame = await peer.next();
        frames.push(frame?.opcode === TEXT ? new TextDecoder().decode(frame.payload) : parseClose(frame));
    } while (frame && frame.opcode !== CLOSE);

    const more = peer.next();

    frames.push(await Promise.race([ more, new Promise(resolve => setTimeout(resolve, 300, 'waits')) ]));
    await peer.send(CLOSE, frame.payload);
    assert.eq(await more, null, 'it ends after the answer');
    peer.close();

    return frames;
}

try {
    const results = [];

    for (const act of [
        ws => ws.close(),
        ws => ws.close(4001, 'bye é'),
        ws => ws.close(1011),
        // The codes the close handler reports for a peer that sent none.
        ws => ws.close(1005),
        ws => ws.close(1006, 'dropped'),
        // Cut to 123 bytes, not in the middle of a character.
        ws => ws.close(4001, `${'x'.repeat(122)}é`),
        ws => {
            ws.sendText('a');
            ws.sendText('b');
            ws.close(4001, 'first');
            ws.close(4002, 'second');
            ws.sendText('too late');
        },
    ]) {
        results.push(await run(act));
    }

    assert.eq(results, [
        [ { code: 1000, reason: '' }, 'waits' ],
        [ { code: 4001, reason: 'bye é' }, 'waits' ],
        [ { code: 1011, reason: '' }, 'waits' ],
        [ {}, 'waits' ],
        [ {}, 'waits' ],
        [ { code: 4001, reason: 'x'.repeat(122) }, 'waits' ],
        [ 'a', 'b', { code: 4001, reason: 'first' }, 'waits' ],
    ]);

    await run(ws => {
        for (const code of [ 0, 999, 1004, 1015, 2000, 5000, 70000 ]) {
            assert.throws(() => ws.close(code), RangeError, `${code} is not a code to close with`);
        }

        ws.close();
    });
} finally {
    await server.close();
}
