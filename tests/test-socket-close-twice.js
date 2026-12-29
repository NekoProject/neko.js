// close() does nothing more to streams that have ended.
import assert from 'neko:assert';

import { openSocketPair, outcome, transports } from './helpers/socket-pair.js';

await Promise.all(transports.map(async transport => {
    const { close, readable, socket, writable } = await openSocketPair(transport);
    const reader = readable.getReader();
    const writer = writable.getWriter();
    const ended = [ writer.close(), writer.closed ];

    await reader.cancel();
    socket.close();
    socket.close();
    assert.eq(await outcome(socket.closed), undefined, `${transport}: closed resolves`);
    assert.eq(await outcome(ended[0]), undefined, `${transport}: writer.close() resolves`);
    assert.eq(await outcome(ended[1]), undefined, `${transport}: writer.closed resolves`);
    close();
}));
