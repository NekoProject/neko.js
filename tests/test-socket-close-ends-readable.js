// close() ends the readable stream, also while its reader waits for data.
import assert from 'neko:assert';

import { openSocketPair, outcome, transports } from './helpers/socket-pair.js';

await Promise.all(transports.map(async transport => {
    const read = await openSocketPair(transport);
    const reader = read.readable.getReader();
    const waiting = [ reader.read(), reader.closed ];

    read.socket.close();
    assert.deepEqual(await outcome(waiting[0]), { value: undefined, done: true }, `${transport}: read() ends`);
    assert.eq(await outcome(waiting[1]), undefined, `${transport}: reader.closed resolves`);
    read.close();

    const loop = await openSocketPair(transport);
    let cleanedUp = false;
    const looping = (async () => {
        try {
            for await (const _ of loop.readable) {
                // Nothing is sent.
            }

            return 'ended';
        } finally {
            cleanedUp = true;
        }
    })();

    loop.socket.close();
    assert.eq(await outcome(looping), 'ended', `${transport}: for await ends`);
    assert.ok(cleanedUp, `${transport}: finally runs`);
    loop.close();

    // What arrived before is not lost.
    const unread = await openSocketPair(transport);
    const late = unread.readable.getReader();

    await unread.send(3);
    await new Promise(resolve => setTimeout(resolve, 200));
    unread.socket.close();

    const { value } = await outcome(late.read());

    assert.eq((value.data ?? value).length, 3, `${transport}: data that arrived can still be read`);
    assert.deepEqual(await outcome(late.read()), { value: undefined, done: true }, `${transport}: then it ends`);
    unread.close();
}));
