// close() ends a pipeTo() from the socket, and fails one into it.
import assert from 'neko:assert';

import { openSocketPair, outcome, transports } from './helpers/socket-pair.js';

await Promise.all(transports.map(async transport => {
    const from = await openSocketPair(transport);
    let sink = 'open';
    const piped = from.readable.pipeTo(new WritableStream({
        close() {
            sink = 'closed';
        },
        abort() {
            sink = 'aborted';
        },
    }));

    from.socket.close();
    assert.eq(await outcome(piped), undefined, `${transport}: pipeTo() from the socket resolves`);
    assert.eq(sink, 'closed', `${transport}: its destination is closed`);
    from.close();

    const into = await openSocketPair(transport);
    let cancelled;
    const piping = new ReadableStream({
        cancel(reason) {
            cancelled = reason;
        },
    }).pipeTo(into.writable);

    into.socket.close();
    assert.eq(await outcome(piping), 'AbortError', `${transport}: pipeTo() into the socket rejects`);
    assert.eq(cancelled?.name, 'AbortError', `${transport}: its source is cancelled`);
    into.close();
}));
