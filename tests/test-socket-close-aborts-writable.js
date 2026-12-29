// close() fails the writable stream, also while a write is under way.
import assert from 'neko:assert';

import { openSocketPair, outcome, transports } from './helpers/socket-pair.js';

await Promise.all(transports.map(async transport => {
    const chunk = size => transport === 'udp' ? { data: new Uint8Array(size) } : new Uint8Array(size);
    const idle = await openSocketPair(transport);
    const writer = idle.writable.getWriter();
    const { closed } = writer;

    idle.socket.close();
    assert.eq(await outcome(closed), 'AbortError', `${transport}: writer.closed rejects`);
    assert.eq(await outcome(writer.write(chunk(1))), 'AbortError', `${transport}: a later write() rejects`);
    idle.close();

    // A small write is done at once, but the stream only goes on to what follows it
    // after close(). Named pipes on Windows are the exception: there every write waits.
    const small = await openSocketPair(transport);
    const smallWriter = small.writable.getWriter();
    const first = smallWriter.write(chunk(5));
    const second = smallWriter.write(chunk(5));
    const closing = smallWriter.close();

    [ first, second, closing ].forEach(promise => promise.catch(() => {}));
    small.socket.close();

    if (transport !== 'pipe' || navigator.userAgentData.platform !== 'Windows') {
        assert.eq(await outcome(first), undefined, `${transport}: a write() that is done resolves`);
    }

    assert.eq(await outcome(second), 'AbortError', `${transport}: a write() that waits for it rejects`);
    assert.eq(await outcome(closing), 'AbortError', `${transport}: writer.close() that waits for them rejects`);
    small.close();

    // A send never waits on UDP.
    if (transport === 'udp') {
        return;
    }

    const busy = await openSocketPair(transport);
    const busyWriter = busy.writable.getWriter();
    const writes = [ busyWriter.write(chunk(32 * 1024 * 1024)), busyWriter.write(chunk(1)) ];

    writes.forEach(write => write.catch(() => {}));
    await new Promise(resolve => setTimeout(resolve, 100));
    busy.socket.close();

    // Windows can take all of the first write at once.
    assert.notEqual(await outcome(writes[0]), 'pending', `${transport}: the write under way settles`);
    assert.notEqual(await outcome(writes[1]), 'pending', `${transport}: the queued write settles`);
    assert.eq(await outcome(busyWriter.closed), 'AbortError', `${transport}: writer.closed rejects after a write`);
    busy.close();
}));
